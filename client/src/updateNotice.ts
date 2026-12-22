import { type SystemInfo } from './types';

export type UpdateNotice =
    | { kind: 'available'; version: string; url: string; canInstall: boolean }
    | { kind: 'downloading'; version: string | null; percent: number }
    | { kind: 'installing'; version: string | null }
    | { kind: 'failed'; version: string | null; reason: string; url: string; canInstall: boolean }
    | { kind: 'updated'; version: string; url: string };

const RELEASES_URL = 'https://github.com/Istalry/TwitchWatcher/releases';

/** Picks the one update message worth showing, or null. `dismissed` is the version the user answered "Later" to. */
export function updateNotice(info: SystemInfo | null, dismissed: string | null): UpdateNotice | null {
    if (!info) return null;
    const { update, updateState: state, canInstallUpdate: canInstall } = info;
    if (state.phase === 'downloading') return { kind: 'downloading', version: state.version, percent: state.percent };
    if (state.phase === 'installing') return { kind: 'installing', version: state.version };

    // A failure stays until the user acts on it, unless a newer release than the failed one came out.
    const failed = state.phase === 'failed' && (!update || !state.version || update.latestVersion === state.version);
    if (failed) {
        if (state.version && state.version === dismissed) return null;
        return { kind: 'failed', version: state.version, reason: state.error ?? '', url: update?.url ?? RELEASES_URL, canInstall };
    }
    if (update && update.latestVersion !== dismissed) {
        return { kind: 'available', version: update.latestVersion, url: update.url, canInstall };
    }
    if (state.phase === 'updated' && state.version && state.version !== dismissed) {
        return { kind: 'updated', version: state.version, url: `${RELEASES_URL}/tag/v${state.version}` };
    }
    return null;
}
