import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadFile, fetchSmallFile, isInstalledBySetup, releaseFolder, testFeed, verifySetupFile } from '../services/updateSource';
import { UpdateManifest, setupFileName } from '../services/updateManifest';

const BODY = crypto.randomBytes(200_000);
let server: http.Server;
let base: string;
let dir: string;

beforeAll(async () => {
    server = http.createServer((req, res) => {
        if (req.url === '/setup.exe') return res.end(BODY);
        if (req.url === '/cut.exe') { res.setHeader('Content-Length', BODY.length); res.write(BODY.subarray(0, 1000)); return void setTimeout(() => res.destroy(), 20); }
        if (req.url === '/stall.exe') { res.setHeader('Content-Length', BODY.length); return void res.write(BODY.subarray(0, 1000)); }
        if (req.url === '/huge.json') return res.end(Buffer.alloc(200_000));
        res.statusCode = 404;
        res.end();
    });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.closeAllConnections(); server.close(); });

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-update-'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const manifestFor = (body: Buffer): UpdateManifest => ({
    version: '2.4.0', file: setupFileName('2.4.0'), size: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex'),
});

describe('testFeed', () => {
    it('accepts loopback http only', () => {
        expect(testFeed(['--update-feed=http://127.0.0.1:8099/'])).toBe('http://127.0.0.1:8099');
        expect(testFeed(['--update-feed=http://localhost:8099/feed'])).toBe('http://localhost:8099/feed');
        for (const bad of ['http://evil.example', 'http://127.0.0.1.evil.example', 'http://127.0.0.1@evil.example', 'https://127.0.0.1', 'file:///c:/x', 'nope']) {
            expect(testFeed([`--update-feed=${bad}`])).toBeNull();
        }
        expect(testFeed(['--no-browser'])).toBeNull();
    });

    it('points at the folder of one release', () => {
        expect(releaseFolder('2.4.0', null)).toBe('https://github.com/Istalry/TwitchWatcher/releases/download/v2.4.0');
        expect(releaseFolder('2.4.0', 'http://localhost:1')).toBe('http://localhost:1');
    });
});

describe('downloads', () => {
    it('downloads with progress and passes the hash check', async () => {
        const file = path.join(dir, 'setup.exe');
        const seen: number[] = [];
        await downloadFile(`${base}/setup.exe`, file, BODY.length, p => seen.push(p));
        expect(seen.at(-1)).toBe(100);
        await expect(verifySetupFile(file, manifestFor(BODY))).resolves.toBeUndefined();
    });

    it('refuses a file that is not the signed one', async () => {
        const file = path.join(dir, 'setup.exe');
        await expect(downloadFile(`${base}/setup.exe`, file, 1000, () => {})).rejects.toThrow(/larger than the signed release/);
        fs.writeFileSync(file, 'something else');
        await expect(verifySetupFile(file, manifestFor(BODY))).rejects.toThrow(/does not match the signed release/);
    });

    it('explains a cut or stalled download and a release without update files', async () => {
        const file = path.join(dir, 'setup.exe');
        await expect(downloadFile(`${base}/cut.exe`, file, BODY.length, () => {})).rejects.toThrow(/internet connection/);
        await expect(downloadFile(`${base}/stall.exe`, file, BODY.length, () => {}, 100)).rejects.toThrow(/internet connection/);
        await expect(fetchSmallFile(`${base}/update.json`)).rejects.toThrow(/no signed update file/);
        await expect(fetchSmallFile(`${base}/huge.json`)).rejects.toThrow();
    });
});

describe('isInstalledBySetup', () => {
    it('says no for a folder our installer does not know, or one marked portable', async () => {
        expect(await isInstalledBySetup(path.join(dir, 'TwitchWatcher.exe'), 'HKCU:\\Software\\TwitchWatcherTestMissing')).toBe(false);
        fs.writeFileSync(path.join(dir, 'portable.txt'), '');
        expect(await isInstalledBySetup(path.join(dir, 'TwitchWatcher.exe'))).toBe(false);
    }, 40_000);
});
