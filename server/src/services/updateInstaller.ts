import { EventEmitter } from 'events';
import { UpdateError, UpdateManifest } from './updateManifest';

export interface UpdateInfo {
    latestVersion: string;
    url: string;
}

export interface UpdateState {
    phase: 'idle' | 'downloading' | 'installing' | 'failed' | 'updated';
    version: string | null;
    percent: number;
    /** Why the last attempt failed, written for the streamer. */
    error: string | null;
}

/** What the helper left behind after the previous run, if it installed something. */
export interface HelperResult {
    version: string;
    code: number;
}

export interface UpdateInstallerDeps {
    currentVersion: string;
    /** The release the last check found; asks again only when there is none. */
    findUpdate(): Promise<UpdateInfo | null>;
    canInstall(): boolean;
    /** Fetches the manifest of exactly this version and checks its signature. */
    readManifest(version: string): Promise<UpdateManifest>;
    /** Downloads the setup, checks it against the manifest and returns its path. */
    download(manifest: UpdateManifest, onProgress: (percent: number) => void): Promise<string>;
    /** Starts the helper; resolves once it runs, with the function that gives it the final go. */
    startHelper(version: string, setupPath: string): Promise<() => void>;
    /** The app's normal shutdown; `beforeExit` runs right before the process ends. */
    shutdown(beforeExit: () => void): Promise<void>;
}

const IDLE: UpdateState = { phase: 'idle', version: null, percent: 0, error: null };

/** Installs the update the checker found, one attempt at a time. Emits `change` on every step. */
export class UpdateInstaller extends EventEmitter {
    private current: UpdateState = IDLE;

    constructor(private deps: UpdateInstallerDeps, lastResult: HelperResult | null = null) {
        super();
        if (!lastResult) return;
        const { version, code } = lastResult;
        this.current = version === deps.currentVersion
            ? { ...IDLE, phase: 'updated', version }
            : { ...IDLE, phase: 'failed', version, error: `The installer stopped with code ${code}. Version ${deps.currentVersion} is still installed.` };
    }

    public state(): UpdateState {
        return this.current;
    }

    public get busy(): boolean {
        return this.current.phase === 'downloading' || this.current.phase === 'installing';
    }

    /** Never rejects: a failure becomes the `failed` state. A second call during an attempt does nothing. */
    public async install(): Promise<void> {
        if (this.busy) return;
        this.set({ ...IDLE, phase: 'downloading' });
        try {
            if (!this.deps.canInstall()) throw new UpdateError('This copy was not installed by the setup, so it cannot update itself.');
            const found = await this.deps.findUpdate();
            if (!found) throw new UpdateError('No newer version was found on GitHub.');
            const version = found.latestVersion;
            this.set({ ...this.current, version });

            const manifest = await this.deps.readManifest(version);
            const setupPath = await this.deps.download(manifest, percent => {
                if (percent !== this.current.percent) this.set({ ...this.current, percent });
            });

            this.set({ ...this.current, phase: 'installing', percent: 100 });
            const giveGo = await this.deps.startHelper(version, setupPath);
            console.log(`[Update] Closing to install ${version}`);
            await this.deps.shutdown(giveGo);
        } catch (err) {
            if (!(err instanceof UpdateError)) console.error('[Update] Failed:', err);
            const error = err instanceof UpdateError ? err.message : 'Something went wrong. The console window has the details.';
            this.set({ ...IDLE, phase: 'failed', version: this.current.version, error });
        }
    }

    private set(state: UpdateState) {
        this.current = state;
        this.emit('change');
    }
}
