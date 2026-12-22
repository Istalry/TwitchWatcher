import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppUpdate } from '../hooks/useAppUpdate';
import { type SystemInfo } from '../types';
import { makeSystemInfo, makeUpdateState } from './fixtures';

const update = { latestVersion: '2.4.0', url: 'u' };
const installing = makeUpdateState({ phase: 'installing', version: '2.4.0', percent: 100 });

/** Serves `/api/system/info` from `server.info`; null means the server is down. */
function setup(first: SystemInfo) {
    const server: { info: SystemInfo | null; post: { ok: boolean; body: unknown } } = { info: first, post: { ok: true, body: { updateState: installing } } };
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
        if (!server.info) throw new TypeError('Failed to fetch');
        return init?.method === 'POST'
            ? { ok: server.post.ok, json: async () => server.post.body }
            : { ok: true, json: async () => server.info };
    }));
    const reload = vi.fn();
    return { server, reload, ...renderHook(() => useAppUpdate({ enabled: true, reload })) };
}

describe('useAppUpdate', () => {
    beforeEach(() => sessionStorage.clear());
    afterEach(() => vi.useRealTimers());

    it('waits for the server to come back after an install, then reloads the page', async () => {
        vi.useFakeTimers();
        const { server, reload, result } = setup(makeSystemInfo({ update }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        server.info = makeSystemInfo({ update, updateState: installing });
        await act(() => result.current.install());
        expect(result.current.installing).toBe(true);

        server.info = null;
        await act(() => vi.advanceTimersByTimeAsync(10_000));
        expect(reload).not.toHaveBeenCalled();
        expect(result.current.stalled).toBe(false);

        server.info = makeSystemInfo({ version: '2.4.0', bootId: 'second' });
        await act(() => vi.advanceTimersByTimeAsync(1000));
        expect(reload).toHaveBeenCalled();
    });

    it('says so when the server stays away, and still recovers', async () => {
        vi.useFakeTimers();
        const { server, reload, result } = setup(makeSystemInfo({ update, updateState: installing }));
        await act(() => vi.advanceTimersByTimeAsync(0));
        server.info = null;
        await act(() => vi.advanceTimersByTimeAsync(181_000));
        expect(result.current.stalled).toBe(true);
        server.info = makeSystemInfo({ bootId: 'second' });
        await act(() => vi.advanceTimersByTimeAsync(1000));
        expect(reload).toHaveBeenCalled();
    });

    it('reloads any open page when the version changed, but not after a plain restart', async () => {
        const { reload, result } = setup(makeSystemInfo());
        await waitFor(() => expect(result.current.info).not.toBeNull());
        act(() => result.current.receive(makeSystemInfo({ bootId: 'second' })));
        expect(reload).not.toHaveBeenCalled();
        act(() => result.current.receive(makeSystemInfo({ bootId: 'third', version: '2.4.0' })));
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('shows a refused request as a failure', async () => {
        const { server, result } = setup(makeSystemInfo({ update }));
        await waitFor(() => expect(result.current.info).not.toBeNull());
        server.post = { ok: false, body: { error: 'Refused.' } };
        await act(() => result.current.install());
        expect(result.current.notice).toMatchObject({ kind: 'failed', version: '2.4.0', reason: 'Refused.' });
    });

    it('remembers Later for this visit', async () => {
        const { result } = setup(makeSystemInfo({ update }));
        await waitFor(() => expect(result.current.notice?.kind).toBe('available'));
        act(() => result.current.dismiss());
        expect(result.current.notice).toBeNull();
        expect(sessionStorage.getItem('tw.updateLater')).toBe('2.4.0');
    });
});
