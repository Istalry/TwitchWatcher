import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HelperJob, buildHelperScript, helperFiles, launchHelper, psQuote, winArg } from '../services/updateHelper';

let dir: string;
beforeEach(() => {
    // A folder name with every character that has broken an update script before.
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "tw d'été [1] & 100% "));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const job = (over: Partial<HelperJob> = {}): HelperJob => ({
    pid: 1234, version: '2.4.0', setupPath: path.join(dir, 'setup.exe'), exePath: path.join(dir, 'TwitchWatcher.exe'), args: [], files: helperFiles(dir), ...over,
});

describe('quoting', () => {
    it('doubles every kind of single quote for PowerShell', () => {
        expect(psQuote("C:\\d'été\\x\u2019y")).toBe("'C:\\d''été\\x\u2019\u2019y'");
    });

    it('quotes Windows arguments only when needed', () => {
        expect(winArg('--no-browser')).toBe('--no-browser');
        expect(winArg('a b\\')).toBe('"a b\\\\"');
        expect(winArg('say "hi"')).toBe('"say \\"hi\\""');
    });
});

describe('buildHelperScript', () => {
    it('keeps the launch switches and adds --updated exactly once', () => {
        const script = buildHelperScript(job({ args: ['--no-browser', '--updated', '--update-feed=http://127.0.0.1:1'] }));
        expect(script).toContain("'--no-browser --update-feed=http://127.0.0.1:1 --updated'");
    });

    it('installs silently and never chooses the shortcut for the user', () => {
        const script = buildHelperScript(job());
        expect(script).toContain('/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CURRENTUSER');
        expect(script).not.toContain('MERGETASKS');
    });
});

/** Compiles a tiny program that records how it was started and returns the exit code written next to it. */
function compileStub(name: string) {
    const source = path.join(dir, `${name}.cs`);
    fs.writeFileSync(source, `using System; using System.IO; class P { static int Main(string[] a) {
        var exe = System.Reflection.Assembly.GetExecutingAssembly().Location;
        File.WriteAllText(exe + ".env", "" + Environment.GetEnvironmentVariable("PKG_EXECPATH"));
        File.WriteAllText(exe + ".args", string.Join("|", a));
        return File.Exists(exe + ".code") ? int.Parse(File.ReadAllText(exe + ".code")) : 0; } }`);
    execFileSync('C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', ['/nologo', `/out:${path.join(dir, name)}.exe`, source]);
    return path.join(dir, `${name}.exe`);
}

const waitFor = async (file: string) => {
    for (let i = 0; i < 300 && !fs.existsSync(file); i++) await new Promise(r => setTimeout(r, 100));
    await new Promise(r => setTimeout(r, 200));
    return fs.readFileSync(file, 'utf8');
};

// Runs the real script through the real launcher, with stub programs in place of the setup and the app.
describe.runIf(process.platform === 'win32')('launchHelper', () => {
    it('waits for the app, installs, records the result and relaunches after a failure', async () => {
        const setupPath = compileStub('setup');
        const exePath = compileStub('TwitchWatcher');
        fs.writeFileSync(`${setupPath}.code`, '5');
        const app = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
        const files = helperFiles(dir);
        vi.stubEnv('PKG_EXECPATH', exePath); // what pkg does to every child of the packaged exe
        const giveGo = await launchHelper(job({ pid: app.pid!, setupPath, exePath, args: ['--name=a b'], files }));
        vi.unstubAllEnvs();

        await new Promise(r => setTimeout(r, 1000));
        expect(fs.existsSync(`${setupPath}.args`)).toBe(false); // the app still runs
        giveGo();
        app.kill();

        expect(await waitFor(`${exePath}.args`)).toBe('--name=a b|--updated');
        expect(fs.readFileSync(`${exePath}.env`, 'utf8')).toBe('');
        expect(fs.readFileSync(`${setupPath}.args`, 'utf8')).toBe(`/VERYSILENT|/SUPPRESSMSGBOXES|/NORESTART|/CURRENTUSER|/LOG=${files.setupLog}`);
        expect(JSON.parse(fs.readFileSync(files.result, 'utf8'))).toEqual({ version: '2.4.0', code: 5 });
    }, 60_000);

    it('does nothing when the app exits without giving the go', async () => {
        const setupPath = compileStub('setup');
        const app = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
        const files = helperFiles(dir);
        await launchHelper(job({ pid: app.pid!, setupPath, exePath: setupPath, files }));
        app.kill();
        for (let i = 0; i < 100 && !fs.readFileSync(files.log, 'utf8').includes('nothing installed'); i++) await new Promise(r => setTimeout(r, 100));
        expect(fs.readFileSync(files.log, 'utf8')).toContain('nothing installed');
        expect(fs.existsSync(`${setupPath}.args`)).toBe(false);
    }, 60_000);

    it('fails while the app is still up when the helper never reports itself', async () => {
        // The helper cannot write this file, which looks the same as a policy that blocks scripts.
        const files = { ...helperFiles(dir), started: path.join(dir, 'missing', 'started') };
        await expect(launchHelper(job({ files }), 3000)).rejects.toThrow(/did not let the update helper start/);
    }, 60_000);
});
