#!/usr/bin/env node
/**
 * The signed update manifest that installed copies check before they update themselves.
 *
 *   node scripts/update-manifest.mjs check-key                      the key matches the public key in the source
 *   node scripts/update-manifest.mjs sign <version> <setup.exe>     writes update.json + update.json.sig beside the setup
 *   node scripts/update-manifest.mjs verify <version> <folder>      checks signature, version, file name, size and hash
 *
 * `check-key` and `sign` read the private key (PEM) from the UPDATE_SIGNING_KEY environment variable.
 */
import crypto from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'server', 'src', 'services', 'updateManifest.ts');

const fail = (msg) => {
    console.error(`update-manifest: ${msg}`);
    process.exit(1);
};
const setupName = (version) => `TwitchWatcher-v${version}-setup.exe`;
const sha256 = (file) => crypto.createHash('sha256').update(readFileSync(file)).digest('hex');

/** The key installed copies trust, read from the source they are built from. */
function publicKey() {
    const encoded = readFileSync(SOURCE, 'utf8').match(/^export const UPDATE_PUBLIC_KEY = '([^']+)';/m)?.[1];
    if (!encoded) fail(`UPDATE_PUBLIC_KEY not found in ${SOURCE}`);
    return crypto.createPublicKey({ key: Buffer.from(encoded, 'base64'), format: 'der', type: 'spki' });
}

/** Never let an error quote the key: the messages below are all this prints about it. */
function privateKey() {
    const pem = process.env.UPDATE_SIGNING_KEY;
    if (!pem) fail('UPDATE_SIGNING_KEY is not set. Without it, installed copies would refuse this release.');
    let key;
    try {
        key = crypto.createPrivateKey(pem);
    } catch {
        fail('UPDATE_SIGNING_KEY is not a readable PEM private key.');
    }
    const spki = (k) => k.export({ type: 'spki', format: 'der' });
    if (!spki(crypto.createPublicKey(key)).equals(spki(publicKey()))) {
        fail('UPDATE_SIGNING_KEY does not match UPDATE_PUBLIC_KEY in the source.');
    }
    return key;
}

function verify(version, folder) {
    const bytes = readFileSync(join(folder, 'update.json'));
    const signature = Buffer.from(readFileSync(join(folder, 'update.json.sig'), 'utf8').trim(), 'base64');
    if (!crypto.verify(null, bytes, publicKey(), signature)) fail('update.json.sig does not match update.json and the public key.');
    const manifest = JSON.parse(bytes.toString('utf8'));
    if (manifest.version !== version) fail(`update.json says ${manifest.version}, expected ${version}.`);
    if (manifest.file !== setupName(version)) fail(`update.json names ${manifest.file}, expected ${setupName(version)}.`);
    const setup = join(folder, manifest.file);
    if (readFileSync(setup).length !== manifest.size || sha256(setup) !== manifest.sha256) fail(`${manifest.file} is not the signed file.`);
    console.log(`Verified update.json for ${version}: ${manifest.file}, ${manifest.size} bytes, sha256 ${manifest.sha256}`);
}

const [command, version, target] = process.argv.slice(2);
if (command === 'check-key') {
    privateKey();
    console.log('The signing key matches the public key in the source.');
} else if (command === 'sign' && version && target) {
    if (basename(target) !== setupName(version)) fail(`the setup must be named ${setupName(version)}, got ${basename(target)}.`);
    const key = privateKey();
    const bytes = Buffer.from(`${JSON.stringify({ version, file: basename(target), size: readFileSync(target).length, sha256: sha256(target) }, null, 2)}\n`);
    writeFileSync(join(dirname(target), 'update.json'), bytes);
    writeFileSync(join(dirname(target), 'update.json.sig'), `${crypto.sign(null, bytes, key).toString('base64')}\n`);
    verify(version, dirname(target));
} else if (command === 'verify' && version && target) {
    verify(version, target);
} else {
    fail('usage: update-manifest.mjs check-key | sign <version> <setup.exe> | verify <version> <folder>');
}
