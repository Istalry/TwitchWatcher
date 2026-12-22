import { type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2 } from 'lucide-react';
import { type UpdateNotice } from '../updateNotice';

interface UpdateBannerProps {
    notice: UpdateNotice | null;
    currentVersion?: string;
    /** The server has been gone for much longer than an install takes. */
    stalled?: boolean;
    onInstall: () => void;
    onDismiss: () => void;
}

const buttonBase = 'inline-flex items-center justify-center min-h-11 sm:min-h-8 px-4 rounded-full text-xs font-bold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
const ghost = `${buttonBase} text-zinc-300 hover:text-white hover:bg-white/10`;
const primary = `${buttonBase} bg-blue-600 text-white hover:bg-blue-700 hover:shadow-[0_0_15px_rgba(59,130,246,0.5)]`;

function ReleaseLink({ url, className, children }: { url: string; className: string; children: ReactNode }) {
    return <a href={url} target="_blank" rel="noreferrer" className={className}>{children}</a>;
}

/** One message about updates at a time, with its actions. The live region stays mounted so screen readers announce changes. */
export function UpdateBanner({ notice, currentVersion, stalled = false, onInstall, onDismiss }: UpdateBannerProps) {
    const view = notice && describe(notice, currentVersion, stalled);
    const busy = notice?.kind === 'downloading' || notice?.kind === 'installing';
    const failed = notice?.kind === 'failed';

    return (
        <div className={view ? `border-b px-4 md:px-8 py-2 ${failed || stalled ? 'bg-red-500/10 border-red-500/20' : 'bg-emerald-500/10 border-emerald-500/20'}` : ''}>
            <div className="flex flex-col lg:flex-row lg:items-center gap-x-4 gap-y-2">
                <div role="status" className="flex items-start gap-3 min-w-0 flex-1 text-xs leading-5">
                    {view && (
                        <>
                            <span className={`mt-0.5 shrink-0 ${failed || stalled ? 'text-red-400' : 'text-emerald-400'}`} aria-hidden="true">{view.icon}</span>
                            <p>
                                <strong className="font-bold text-white">{view.title}</strong>{' '}
                                <span className="text-zinc-300">{view.detail}</span>
                            </p>
                        </>
                    )}
                </div>

                {notice?.kind === 'available' && (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <button onClick={onDismiss} className={ghost}>Later</button>
                        <ReleaseLink url={notice.url} className={notice.canInstall ? ghost : primary}>View release</ReleaseLink>
                        {notice.canInstall && <button onClick={onInstall} className={primary}>Update and restart</button>}
                    </div>
                )}
                {notice?.kind === 'failed' && (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <button onClick={onDismiss} className={ghost}>Later</button>
                        <ReleaseLink url={notice.url} className={notice.canInstall ? ghost : primary}>View release</ReleaseLink>
                        {notice.canInstall && <button onClick={onInstall} className={primary}>Try again</button>}
                    </div>
                )}
                {notice?.kind === 'updated' && (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <ReleaseLink url={notice.url} className={ghost}>What's new</ReleaseLink>
                        <button onClick={onDismiss} className={ghost}>Close</button>
                    </div>
                )}
            </div>

            {busy && !stalled && (
                <div
                    role="progressbar"
                    aria-label="Update progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={notice.kind === 'downloading' ? notice.percent : undefined}
                    aria-valuetext={notice.kind === 'downloading' ? `Step 1 of 2: downloading, ${notice.percent}%` : 'Step 2 of 2: installing'}
                    className="mt-2 flex items-center gap-3"
                >
                    <div className="h-1.5 flex-1 rounded-full bg-white/10 overflow-hidden">
                        <div
                            className={`h-full rounded-full bg-emerald-400 transition-[width] ${notice.kind === 'installing' ? 'motion-safe:animate-pulse' : ''}`}
                            style={{ width: `${notice.kind === 'downloading' ? notice.percent : 100}%` }}
                        />
                    </div>
                    {notice.kind === 'downloading' && <span className="text-xs font-bold tabular-nums text-zinc-300 w-10 text-right">{notice.percent}%</span>}
                </div>
            )}
        </div>
    );
}

function describe(notice: UpdateNotice, currentVersion: string | undefined, stalled: boolean): { icon: ReactNode; title: string; detail: string } {
    const target = notice.version ? ` to ${notice.version}` : '';
    switch (notice.kind) {
        case 'available':
            return {
                icon: <Download size={16} />,
                title: `TwitchWatcher ${notice.version} is available.`,
                detail: `${currentVersion ? `You have ${currentVersion}. ` : ''}${notice.canInstall
                    ? 'Updating pauses moderation for up to a minute.'
                    : 'This copy cannot update itself: get the new version from the release page. Your settings and history are kept.'}`,
            };
        case 'downloading':
            return { icon: <Loader2 size={16} className="motion-safe:animate-spin" />, title: `Updating${target}.`, detail: 'Step 1 of 2: downloading. Moderation keeps running.' };
        case 'installing':
            return stalled
                ? { icon: <AlertTriangle size={16} />, title: 'TwitchWatcher has not come back.', detail: 'Start it from the Start menu. This page reconnects by itself.' }
                : { icon: <Loader2 size={16} className="motion-safe:animate-spin" />, title: `Updating${target}.`, detail: 'Step 2 of 2: installing. Moderation is paused for up to a minute. This page comes back by itself.' };
        case 'failed':
            return { icon: <AlertTriangle size={16} />, title: `Could not update${target}.`, detail: notice.reason };
        case 'updated':
            return { icon: <CheckCircle2 size={16} />, title: `TwitchWatcher was updated to ${notice.version}.`, detail: 'Your settings and history are unchanged.' };
    }
}
