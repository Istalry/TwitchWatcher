#!/usr/bin/env node
/**
 * Builds what an end-to-end update test needs, without touching a real install:
 *
 *   node scripts/build-test-update.mjs <old version> <new version> <empty folder outside the repo>
 *
 *   <folder>/<version>/   the exe and the setup of each version
 *   <folder>/feed/        the new setup + update.json, signed when UPDATE_SIGNING_KEY is set
 *
 * Both versions are built from copies of the working tree under a test identity: their own Inno Setup
 * AppId, name, install folder, data folder (%APPDATA%\TwitchWatcher Update Test) and port (3999).
 * Windows only; needs Inno Setup 6, `npm install` in server/ and client/, and one earlier `npm run icon`.
 * CLAUDE.md, "Testing an update", has the steps that follow.
 */
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP_ID = 'A3F71BDC-7A25-438A-A577-9126A39A886A';
const TEST_APP_ID = '7E57ED00-7A25-438A-A577-9126A39A886A';
const TEST_NAME = 'TwitchWatcher Update Test';
const TEST_PORT = '3999';

const [oldVersion, newVersion, target] = process.argv.slice(2);
if (!oldVersion || !newVersion || !target) {
    console.error('usage: build-test-update.mjs <old version> <new version> <empty folder outside the repo>');
    process.exit(1);
}
const out = resolve(target);
if (existsSync(out) && readdirSync(out).length > 0) {
    console.error(`${out} is not empty.`);
    process.exit(1);
}

const iscc = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, join(process.env.LOCALAPPDATA ?? '', 'Programs')]
    .map(dir => join(dir ?? '', 'Inno Setup 6', 'ISCC.exe')).find(existsSync);
if (!iscc) {
    console.error('Inno Setup 6 not found: winget install JRSoftware.InnoSetup');
    process.exit(1);
}

const run = (file, args, cwd) => new Promise((done, failed) => {
    spawn(file, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] })
        .on('error', failed)
        .on('exit', code => (code === 0 ? done() : failed(new Error(`${basename(file)} exited with ${code}`))));
});

/** Replaces text that must be there, so a renamed constant cannot silently leave the real identity in. */
function patch(file, replacements) {
    let text = readFileSync(file, 'utf8');
    for (const [from, to] of replacements) {
        if (!text.includes(from)) throw new Error(`"${from}" not found in ${file}`);
        text = text.replaceAll(from, to);
    }
    writeFileSync(file, text);
}

async function build(version) {
    const src = join(out, 'src', version);
    const server = join(src, 'server');
    mkdirSync(join(server, 'dist'), { recursive: true });
    for (const name of ['src', 'bundle.mjs', 'package.json', 'tsconfig.json']) cpSync(join(ROOT, 'server', name), join(server, name), { recursive: true });
    for (const name of ['installer', 'README.md', 'LICENSE', 'CHANGELOG.md']) cpSync(join(ROOT, name), join(src, name), { recursive: true });
    cpSync(join(ROOT, 'client', 'dist'), join(server, 'public'), { recursive: true });
    copyFileSync(join(ROOT, 'server', 'dist', 'TwitchWatcher.ico'), join(server, 'dist', 'TwitchWatcher.ico'));
    symlinkSync(join(ROOT, 'server', 'node_modules'), join(server, 'node_modules'), 'junction');

    const pkgFile = join(server, 'package.json');
    writeFileSync(pkgFile, JSON.stringify({ ...JSON.parse(readFileSync(pkgFile, 'utf8')), version }, null, 4));
    patch(join(server, 'src', 'services', 'updateSource.ts'), [[APP_ID, TEST_APP_ID]]);
    patch(join(server, 'src', 'paths.ts'), [["path.join(base, 'TwitchWatcher')", `path.join(base, '${TEST_NAME}')`]]);
    patch(join(src, 'installer', 'TwitchWatcher.iss'), [
        [APP_ID, TEST_APP_ID],
        ['#define AppName "TwitchWatcher"', `#define AppName "${TEST_NAME}"`],
        ['http://127.0.0.1:3000', `http://127.0.0.1:${TEST_PORT}`],
        ['{userappdata}\\TwitchWatcher', `{userappdata}\\${TEST_NAME}`],
    ]);
    // Shows in the browser tab which client build is loaded.
    patch(join(server, 'public', 'index.html'), [['<title>TwitchWatcher</title>', `<title>TwitchWatcher ${version}</title>`]]);

    await run(process.execPath, ['bundle.mjs'], server);
    await run(process.execPath, [join(ROOT, 'server', 'node_modules', '@yao-pkg', 'pkg', 'lib-es5', 'bin.js'), 'dist/server.cjs', '--config', 'package.json', '--output', 'dist/TwitchWatcher.exe'], server);
    await run(iscc, ['/Q', `/DAppVersion=${version}`, 'installer\\TwitchWatcher.iss'], src);

    const setup = `TwitchWatcher-v${version}-setup.exe`;
    mkdirSync(join(out, version));
    for (const name of ['TwitchWatcher.exe', setup]) copyFileSync(join(server, 'dist', name), join(out, version, name));
    console.log(`Built ${join(out, version, setup)}`);
    return join(out, version, setup);
}

const [, newSetup] = await Promise.all([build(oldVersion), build(newVersion)]);
mkdirSync(join(out, 'feed'));
const served = join(out, 'feed', basename(newSetup));
copyFileSync(newSetup, served);
if (process.env.UPDATE_SIGNING_KEY) {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'update-manifest.mjs'), 'sign', newVersion, served], { stdio: 'inherit' });
} else {
    console.log('UPDATE_SIGNING_KEY is not set: the feed has no signed manifest yet.');
}
