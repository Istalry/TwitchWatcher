import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdateInstaller, UpdateInstallerDeps, UpdateState } from '../services/updateInstaller';
import { UpdateError, UpdateManifest, setupFileName } from '../services/updateManifest';

const MANIFEST: UpdateManifest = { version: '2.4.0', file: setupFileName('2.4.0'), size: 10, sha256: 'a'.repeat(64) };

function setup(over: Partial<UpdateInstallerDeps> = {}) {
    const calls: string[] = [];
    const deps: UpdateInstallerDeps = {
        currentVersion: '2.3.0',
        findUpdate: vi.fn(async () => ({ latestVersion: '2.4.0', url: 'u' })),
        canInstall: () => true,
        readManifest: vi.fn(async () => { calls.push('manifest'); return MANIFEST; }),
        download: vi.fn(async (_m, onProgress) => { calls.push('download'); onProgress(40); onProgress(40); onProgress(100); return 'setup.exe'; }),
        startHelper: vi.fn(async () => { calls.push('helper'); return () => calls.push('go'); }),
        shutdown: vi.fn(async beforeExit => { calls.push('shutdown'); beforeExit(); }),
        ...over,
    };
    const installer = new UpdateInstaller(deps);
    const states: UpdateState[] = [];
    installer.on('change', () => states.push(installer.state()));
    return { installer, deps, calls, states };
}

describe('UpdateInstaller', () => {
    beforeEach(() => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('verifies, downloads, starts the helper, shuts down and gives the go last', async () => {
        const { installer, deps, calls, states } = setup();
        await installer.install();
        expect(calls).toEqual(['manifest', 'download', 'helper', 'shutdown', 'go']);
        expect(deps.readManifest).toHaveBeenCalledWith('2.4.0');
        expect(deps.startHelper).toHaveBeenCalledWith('2.4.0', 'setup.exe');
        expect(states.map(s => `${s.phase} ${s.percent}`)).toEqual([
            'downloading 0', 'downloading 0', 'downloading 40', 'downloading 100', 'installing 100',
        ]);
    });

    it('downloads nothing when the release is not signed by us', async () => {
        const { installer, deps } = setup({ readManifest: async () => { throw new UpdateError('Not signed'); } });
        await installer.install();
        expect(deps.download).not.toHaveBeenCalled();
        expect(deps.shutdown).not.toHaveBeenCalled();
        expect(installer.state()).toMatchObject({ phase: 'failed', version: '2.4.0', error: 'Not signed' });
    });

    it('keeps the app running when the helper cannot start, and allows another try', async () => {
        const startHelper = vi.fn().mockRejectedValueOnce(new UpdateError('Blocked')).mockResolvedValue(() => {});
        const { installer, deps } = setup({ startHelper });
        await installer.install();
        expect(installer.state()).toMatchObject({ phase: 'failed', error: 'Blocked' });
        expect(deps.shutdown).not.toHaveBeenCalled();
        await installer.install();
        expect(deps.shutdown).toHaveBeenCalledTimes(1);
    });

    it('ignores a second click while an attempt runs', async () => {
        let finish = (_: string) => {};
        const download = vi.fn(() => new Promise<string>(r => { finish = r; }));
        const { installer, deps } = setup({ download });
        const first = installer.install();
        await vi.waitFor(() => expect(download).toHaveBeenCalled());
        await installer.install();
        finish('setup.exe');
        await first;
        expect(download).toHaveBeenCalledTimes(1);
        expect(deps.shutdown).toHaveBeenCalledTimes(1);
    });

    it('refuses a copy the setup did not install, and a click with nothing to install', async () => {
        const portable = setup({ canInstall: () => false });
        await portable.installer.install();
        expect(portable.deps.readManifest).not.toHaveBeenCalled();
        expect(portable.installer.state().phase).toBe('failed');

        const upToDate = setup({ findUpdate: async () => null });
        await upToDate.installer.install();
        expect(upToDate.installer.state().error).toMatch(/No newer version/);
    });

    it('hides the details of an unexpected error from the banner', async () => {
        const { installer } = setup({ download: async () => { throw new TypeError('x is undefined'); } });
        await installer.install();
        expect(installer.state().error).not.toContain('undefined');
    });

    it('reports how the last update ended', () => {
        const { deps } = setup();
        expect(new UpdateInstaller(deps, { version: '2.3.0', code: 0 }).state()).toMatchObject({ phase: 'updated', version: '2.3.0' });
        expect(new UpdateInstaller(deps, { version: '2.4.0', code: 5 }).state()).toMatchObject({ phase: 'failed', version: '2.4.0', error: expect.stringContaining('code 5') });
    });
});
