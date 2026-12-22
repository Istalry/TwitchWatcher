import axios from 'axios';
import { EventEmitter } from 'events';
import { settingsStore } from '../store/settings';
import { APP_VERSION, GITHUB_REPO, RELEASES_URL, compareVersions } from '../version';
import type { UpdateInfo } from './updateInstaller';
import { MANIFEST_NAME, isReleaseVersion } from './updateManifest';
import { testFeed } from './updateSource';

const FIRST_CHECK_DELAY_MS = 10 * 1000;
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const UPDATE_FEED = testFeed(process.argv);

/** Finds newer releases; never downloads anything. Emits `change` when the answer changes. */
class UpdateChecker extends EventEmitter {
    private latest: UpdateInfo | null = null;
    private timer: NodeJS.Timeout | null = null;

    /** The newest release found so far, or null when up to date / unknown. */
    public available(): UpdateInfo | null {
        return this.latest;
    }

    public start() {
        if (process.env.NO_UPDATE_CHECK) return;
        if (this.timer) return;
        setTimeout(() => this.check(), FIRST_CHECK_DELAY_MS).unref();
        this.timer = setInterval(() => this.check(), CHECK_INTERVAL_MS);
        this.timer.unref();
    }

    public async check(): Promise<UpdateInfo | null> {
        if (!settingsStore.get().checkForUpdates) return this.latest;
        return this.ask();
    }

    /** What an update click installs: the release already found, or a fresh look when none is known yet. */
    public async find(): Promise<UpdateInfo | null> {
        return this.latest ?? this.ask();
    }

    private async ask(): Promise<UpdateInfo | null> {
        const before = this.latest?.latestVersion;
        try {
            const { version, url } = UPDATE_FEED ? await this.askFeed(UPDATE_FEED) : await this.askGitHub();
            if (isReleaseVersion(version) && compareVersions(version, APP_VERSION) > 0) {
                this.latest = { latestVersion: version, url };
                console.log(`[Update] A newer version is available: ${version} (running ${APP_VERSION})`);
            } else {
                this.latest = null;
            }
        } catch (err: any) {
            // Offline or rate limited: not worth surfacing to the user.
            if (process.env.DEBUG_AI) console.warn('[Update] Check failed:', err?.message ?? err);
        }
        if (this.latest?.latestVersion !== before) this.emit('change');
        return this.latest;
    }

    private async askGitHub() {
        const res = await axios.get(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
            timeout: 5000,
            headers: {
                Accept: 'application/vnd.github+json',
                'User-Agent': `TwitchWatcher/${APP_VERSION}`,
            },
        });
        return { version: String(res.data?.tag_name ?? '').replace(/^v/i, ''), url: String(res.data?.html_url ?? RELEASES_URL) };
    }

    private async askFeed(feed: string) {
        const res = await axios.get(`${feed}/${MANIFEST_NAME}`, { timeout: 5000 });
        return { version: String(res.data?.version ?? ''), url: RELEASES_URL };
    }
}

export const updateChecker = new UpdateChecker();
