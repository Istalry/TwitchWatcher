import { useCallback, useEffect, useRef, useState } from 'react';
import { type SystemInfo } from '../types';
import { updateNotice } from '../updateNotice';

const LATER_KEY = 'tw.updateLater';
const REFRESH_MS = 5 * 60 * 1000;
const BUSY_REFRESH_MS = 1000;
const STALLED_MS = 3 * 60 * 1000;

const reloadPage = () => window.location.reload();

/**
 * Follows the server's version and its update, and survives the restart: once the server that
 * comes back is another run (`bootId`), the page reloads to get the new client.
 */
export function useAppUpdate({ enabled, reload = reloadPage }: { enabled: boolean; reload?: () => void }) {
    const [info, setInfo] = useState<SystemInfo | null>(null);
    const [stalled, setStalled] = useState(false);
    const [dismissed, setDismissed] = useState<string | null>(() => {
        try {
            return sessionStorage.getItem(LATER_KEY);
        } catch {
            return null;
        }
    });
    const lastRef = useRef<SystemInfo | null>(null);

    /** Takes a fresh `/api/system/info`, from a request or from the stream. */
    const receive = useCallback((next: SystemInfo) => {
        const last = lastRef.current;
        lastRef.current = next;
        const restarted = last !== null && last.bootId !== next.bootId;
        if (restarted && (last.updateState.phase === 'installing' || last.version !== next.version)) {
            reload();
            return;
        }
        setInfo(next);
    }, [reload]);

    const installing = info?.updateState.phase === 'installing';
    // The stream already pushes every step; asking as well covers a stream that is down, and the restart.
    const busy = installing || info?.updateState.phase === 'downloading';

    useEffect(() => {
        if (!enabled) return;
        const load = () => fetch('/api/system/info').then(res => res.json()).then(receive).catch(() => { /* server restarting or gone */ });
        load();
        const timer = setInterval(load, busy ? BUSY_REFRESH_MS : REFRESH_MS);
        const stall = installing ? setTimeout(() => setStalled(true), STALLED_MS) : undefined;
        return () => {
            clearInterval(timer);
            clearTimeout(stall);
            setStalled(false);
        };
    }, [enabled, busy, installing, receive]);

    const install = async () => {
        let error = 'TwitchWatcher did not answer. Check that it is still running.';
        try {
            const res = await fetch('/api/system/update', { method: 'POST' });
            const data = await res.json();
            if (res.ok) {
                if (lastRef.current) receive({ ...lastRef.current, updateState: data.updateState });
                return;
            }
            error = data.error || error;
        } catch {
            // keep the default message
        }
        setInfo(prev => prev && { ...prev, updateState: { phase: 'failed', version: prev.update?.latestVersion ?? null, percent: 0, error } });
    };

    const notice = updateNotice(info, dismissed);

    /** Hides the notice until the dashboard is opened again. */
    const dismiss = () => {
        const version = notice?.version ?? null;
        setDismissed(version);
        try {
            if (version) sessionStorage.setItem(LATER_KEY, version);
        } catch {
            // private mode: the notice comes back with the next load
        }
    };

    return { info, notice, installing, stalled, receive, install, dismiss };
}
