import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { UpdateBanner } from '../components/UpdateBanner';
import { updateNotice, type UpdateNotice } from '../updateNotice';
import { makeSystemInfo, makeUpdateState } from './fixtures';

const URL = 'https://github.com/Istalry/TwitchWatcher/releases/tag/v2.4.0';
const update = { latestVersion: '2.4.0', url: URL };

function show(notice: UpdateNotice | null, stalled = false) {
    const onInstall = vi.fn();
    const onDismiss = vi.fn();
    render(<UpdateBanner notice={notice} currentVersion="2.3.0" stalled={stalled} onInstall={onInstall} onDismiss={onDismiss} />);
    return { onInstall, onDismiss };
}

describe('UpdateBanner', () => {
    it('keeps an empty live region when there is nothing to say', () => {
        show(null);
        expect(screen.getByRole('status')).toBeEmptyDOMElement();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('offers the update to an installed copy', () => {
        const { onInstall, onDismiss } = show({ kind: 'available', version: '2.4.0', url: URL, canInstall: true });
        expect(screen.getByRole('status')).toHaveTextContent('TwitchWatcher 2.4.0 is available. You have 2.3.0.');
        fireEvent.click(screen.getByRole('button', { name: 'Update and restart' }));
        expect(onInstall).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('button', { name: 'Later' }));
        expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('offers only the release page to a portable copy', () => {
        show({ kind: 'available', version: '2.4.0', url: URL, canInstall: false });
        expect(screen.queryByRole('button', { name: 'Update and restart' })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'View release' })).toHaveAttribute('href', URL);
    });

    it('shows the download progress without announcing every percent', () => {
        show({ kind: 'downloading', version: '2.4.0', percent: 42 });
        const bar = screen.getByRole('progressbar', { name: 'Update progress' });
        expect(bar).toHaveAttribute('aria-valuenow', '42');
        expect(bar).toHaveAttribute('aria-valuetext', 'Step 1 of 2: downloading, 42%');
        expect(screen.getByRole('status')).not.toHaveTextContent('42%');
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
    });

    it('says what to do when the app does not come back', () => {
        show({ kind: 'installing', version: '2.4.0' }, true);
        expect(screen.getByRole('status')).toHaveTextContent('Start it from the Start menu');
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    });

    it('gives the reason of a failure and another try', () => {
        const { onInstall } = show({ kind: 'failed', version: '2.4.0', reason: 'Not signed.', url: URL, canInstall: true });
        expect(screen.getByRole('status')).toHaveTextContent('Could not update to 2.4.0. Not signed.');
        expect(screen.getByRole('link', { name: 'View release' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(onInstall).toHaveBeenCalledTimes(1);
    });
});

describe('updateNotice', () => {
    const failed = makeUpdateState({ phase: 'failed', version: '2.4.0', error: 'x' });

    it('hides a version answered with Later, failed or not, but not the next one', () => {
        expect(updateNotice(makeSystemInfo({ update }), '2.4.0')).toBeNull();
        expect(updateNotice(makeSystemInfo({ update, updateState: failed }), '2.4.0')).toBeNull();
        expect(updateNotice(makeSystemInfo({ update: { ...update, latestVersion: '2.5.0' } }), '2.4.0')).toMatchObject({ kind: 'available', version: '2.5.0' });
    });

    it('prefers a newer release over an older failure or success', () => {
        const newer = { ...update, latestVersion: '2.5.0' };
        expect(updateNotice(makeSystemInfo({ update: newer, updateState: failed }), null)?.kind).toBe('available');
        expect(updateNotice(makeSystemInfo({ update: newer, updateState: makeUpdateState({ phase: 'updated', version: '2.3.0' }) }), null)?.kind).toBe('available');
    });

    it('never hides an update in progress', () => {
        expect(updateNotice(makeSystemInfo({ update, updateState: makeUpdateState({ phase: 'installing', version: '2.4.0' }) }), '2.4.0')?.kind).toBe('installing');
    });
});
