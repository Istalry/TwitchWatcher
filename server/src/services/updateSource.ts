import axios from 'axios';
import crypto from 'crypto';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { Readable } from 'stream';
import { GITHUB_REPO } from '../version';
import { windowsPowerShellEnv } from './updateHelper';
import { UpdateError, UpdateManifest } from './updateManifest';

const REQUEST_TIMEOUT_MS = 15_000;
const STALL_TIMEOUT_MS = 30_000;

/** Uninstall entry written by installer/TwitchWatcher.iss: its AppId plus Inno Setup's `_is1`. */
const UNINSTALL_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{A3F71BDC-7A25-438A-A577-9126A39A886A}_is1';

/**
 * `--update-feed=http://127.0.0.1:8099` replaces GitHub in the end-to-end test. Only loopback
 * addresses are accepted, and a release from the feed must still carry the real signature.
 */
export function testFeed(argv: string[]): string | null {
    const arg = argv.find(a => a.startsWith('--update-feed='));
    if (!arg) return null;
    try {
        const url = new URL(arg.slice('--update-feed='.length));
        if (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
            return url.href.replace(/\/+$/, '');
        }
    } catch {
        // not a URL
    }
    console.warn('[Update] --update-feed ignored: it only accepts http:// loopback addresses');
    return null;
}

/** Folder holding the files of exactly this release, never "the latest". */
export const releaseFolder = (version: string, feed: string | null) =>
    feed ?? `https://github.com/${GITHUB_REPO}/releases/download/v${version}`;

/** Turns network and disk errors into a sentence the streamer can act on. */
function explain(err: any): UpdateError {
    if (err instanceof UpdateError) return err;
    console.error('[Update]', err?.message ?? err);
    if (err?.response?.status === 404) return new UpdateError('This release has no signed update file. Install it from the release page instead.');
    if (err?.code === 'ENOSPC') return new UpdateError('There is not enough free disk space to download the update.');
    if (['EACCES', 'EPERM', 'EBUSY'].includes(err?.code)) return new UpdateError('Windows refused to write the downloaded file. An antivirus may be blocking it.');
    return new UpdateError('The download from GitHub failed. Check your internet connection.');
}

export async function fetchSmallFile(url: string): Promise<Buffer> {
    try {
        const res = await axios.get(url, { responseType: 'arraybuffer', timeout: REQUEST_TIMEOUT_MS, maxContentLength: 64 * 1024 });
        return Buffer.from(res.data);
    } catch (err) {
        throw explain(err);
    }
}

/** Downloads to `dest` and never accepts more bytes than the signed manifest announces. */
export async function downloadFile(url: string, dest: string, size: number, onProgress: (percent: number) => void, stallMs = STALL_TIMEOUT_MS): Promise<void> {
    let out: fs.promises.FileHandle | undefined;
    let stall: NodeJS.Timeout | undefined;
    try {
        out = await fs.promises.open(dest, 'w');
        const res = await axios.get(url, { responseType: 'stream', timeout: REQUEST_TIMEOUT_MS });
        const body = res.data as Readable;
        const watch = () => {
            clearTimeout(stall);
            stall = setTimeout(() => body.destroy(new Error('Download stalled')), stallMs);
        };
        watch();
        let received = 0;
        for await (const chunk of body) {
            watch();
            received += chunk.length;
            if (received > size) throw new UpdateError('The download is larger than the signed release, so it was not installed.');
            await out.writeFile(chunk);
            onProgress(Math.floor((received / size) * 100));
        }
    } catch (err) {
        throw explain(err);
    } finally {
        clearTimeout(stall);
        await out?.close();
    }
}

/** Hashes the file as it is on disk, which is what will run. */
export async function verifySetupFile(file: string, manifest: UpdateManifest): Promise<void> {
    const hash = crypto.createHash('sha256');
    try {
        for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    } catch (err) {
        throw explain(err);
    }
    if (hash.digest('hex') !== manifest.sha256) {
        throw new UpdateError('The downloaded file does not match the signed release, so it was not installed.');
    }
}

function isWritable(dir: string): boolean {
    const probe = path.join(dir, `.update-write-probe-${process.pid}`);
    try {
        fs.writeFileSync(probe, '');
    } catch {
        return false;
    }
    try {
        fs.unlinkSync(probe);
    } catch {
        // harmless leftover
    }
    return true;
}

/**
 * True when the setup installed this very exe: the uninstall entry of our installer names its folder.
 * An extracted zip, a copy of the installed folder or a development run has no such entry.
 * PowerShell compares the two paths itself, so accents never cross a console code page.
 */
export async function isInstalledBySetup(exePath: string, uninstallKey = UNINSTALL_KEY): Promise<boolean> {
    if (process.platform !== 'win32') return false;
    const dir = path.dirname(exePath);
    if (fs.existsSync(path.join(dir, 'portable.txt')) || !isWritable(dir)) return false;
    const script = [
        "$ErrorActionPreference = 'Stop'",
        `$entry = Get-ItemProperty -LiteralPath '${uninstallKey}'`,
        "$paths = $entry.InstallLocation, $env:TW_EXE_DIR | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd('\\') }",
        "if ($paths[0] -ieq $paths[1]) { 'installed' }",
    ].join('; ');
    return new Promise(resolve => {
        execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
            { env: windowsPowerShellEnv({ TW_EXE_DIR: dir }), timeout: 30_000, windowsHide: true },
            (err, stdout) => resolve(!err && stdout.trim() === 'installed'));
    });
}
