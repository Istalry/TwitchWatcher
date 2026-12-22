import { useEffect, useRef, type ReactNode } from 'react';
import { AlertTriangle, Power, Zap } from 'lucide-react';
import { PLATFORMS, type SystemStatus } from '../types';
import { PLATFORM_META } from '../platformMeta';

interface TopbarProps {
    onShutdown: () => void;
    status: SystemStatus;
    /** The server is being replaced: nothing here can work until it is back. */
    paused?: boolean;
    /** Banners under the bar, after the flood warning. */
    children?: ReactNode;
    /** Total height of the banners in pixels, so the page can make room for them. */
    onBannersResize?: (height: number) => void;
}

export function Topbar({ onShutdown, status, paused = false, children, onBannersResize }: TopbarProps) {
    const { ai, platforms } = status;
    const enabled = PLATFORMS.filter(p => platforms[p]?.enabled);

    const bannersRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = bannersRef.current;
        if (!el || !onBannersResize || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() => onBannersResize(el.offsetHeight));
        observer.observe(el);
        return () => observer.disconnect();
    }, [onBannersResize]);

    // Online but the last analysis failed → amber, with the error as tooltip.
    const aiState: 'ok' | 'warn' | 'off' = !ai.online ? 'off' : ai.lastError || ai.floodActive ? 'warn' : 'ok';
    const aiClasses = {
        ok: 'bg-blue-500/10 border-blue-500/20 text-blue-400',
        warn: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
        off: 'bg-red-500/10 border-red-500/20 text-red-500',
    }[aiState];
    const aiDot = { ok: 'bg-blue-500 animate-pulse', warn: 'bg-amber-500 animate-pulse', off: 'bg-red-500' }[aiState];
    const aiTitle = ai.lastError
        ? `Last analysis failed: ${ai.lastError.message}`
        : ai.floodActive
            ? 'Flood breaker active: the AI is flagging most messages, threshold raised by 1'
            : ai.flagRate !== null
                ? `Flag rate over the last ${ai.analyzed} messages: ${Math.round(ai.flagRate * 100)}%`
                : `${ai.model}`;
    const aiLabel = aiState === 'off' ? 'Offline' : ai.lastError ? 'Error' : ai.floodActive ? 'Flooding' : 'Online';

    return (
        <>
            <header inert={paused} className="h-16 fixed top-0 right-0 left-0 md:left-64 bg-[#09090b]/80 backdrop-blur-xl border-b border-[#27272a] z-20 flex items-center justify-between gap-2 px-4 md:px-8">
                <div className="flex items-center gap-4">
                    <h1 className="text-xl font-black italic tracking-tighter text-purple-500">
                        Twitch<span className="text-white">Watcher</span>
                    </h1>
                </div>

                <div className={`flex items-center gap-2 md:gap-3 min-w-0 transition-opacity ${paused ? 'opacity-40' : ''}`}>
                    {/* AI Status (text collapses to the dot on phones) */}
                    <div title={aiTitle} className={`flex items-center gap-2 px-2 md:px-3 py-1 rounded-full border ${aiClasses}`}>
                        <div className={`w-2 h-2 rounded-full ${aiDot}`} />
                        <div className="hidden sm:flex flex-col leading-none">
                            <span className="text-[10px] font-bold uppercase tracking-wider opacity-70">AI: {ai.provider}</span>
                            <span className="text-xs font-bold uppercase tracking-wider">
                                {aiLabel}
                                {ai.flagRate !== null && aiState !== 'off' && (
                                    <span className="ml-1 opacity-70 font-mono normal-case">{Math.round(ai.flagRate * 100)}%</span>
                                )}
                            </span>
                        </div>
                    </div>

                    {/* One pill per enabled platform */}
                    {enabled.map(p => {
                        const s = platforms[p];
                        // Enabled but the channel simply isn't streaming → amber "Not live", not a red failure.
                        const notLive = !s.connected && /not (live|online)|isn'?t online|offline/i.test(s.error || '');
                        const state: 'ok' | 'idle' | 'off' = s.connected ? 'ok' : notLive ? 'idle' : 'off';
                        const classes = {
                            ok: 'bg-green-500/10 border-green-500/20 text-green-500',
                            idle: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
                            off: 'bg-red-500/10 border-red-500/20 text-red-500',
                        }[state];
                        const dot = { ok: 'bg-green-500 animate-pulse', idle: 'bg-amber-500', off: 'bg-red-500' }[state];
                        const label = { ok: 'Connected', idle: 'Not live', off: 'Disconnected' }[state];
                        return (
                            <div
                                key={p}
                                title={s.error || s.target}
                                className={`flex items-center gap-2 px-2 md:px-3 py-1 rounded-full border ${classes}`}
                            >
                                <div className={`w-2 h-2 rounded-full ${dot}`} />
                                <div className="hidden sm:flex flex-col leading-none">
                                    <span className="text-[10px] font-bold uppercase tracking-wider opacity-70">{PLATFORM_META[p].label}</span>
                                    <span className="text-xs font-bold uppercase tracking-wider">{label}</span>
                                </div>
                            </div>
                        );
                    })}

                    {status.auto?.enabled && (
                        <div
                            title="Auto mode: rules and links marked automatic execute after the grace period"
                            className="flex items-center gap-1.5 px-2 md:px-3 py-1 rounded-full border bg-amber-500/10 border-amber-500/30 text-amber-300"
                            data-testid="auto-pill"
                        >
                            <Zap size={12} />
                            <span className="text-[10px] font-black uppercase tracking-wider">Auto{status.auto.scheduled ? ` · ${status.auto.scheduled}` : ''}</span>
                        </div>
                    )}

                    <div className="h-8 w-[1px] bg-white/10 mx-1 md:mx-2" />

                    <button
                        onClick={onShutdown}
                        className="group flex items-center gap-2 px-4 py-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-all text-red-500"
                        title="Stop Application"
                    >
                        <Power size={18} className="group-hover:scale-110 transition-transform" />
                        <span className="hidden sm:inline text-xs font-bold uppercase tracking-wider">Shutdown</span>
                    </button>
                </div>
            </header>

            <div ref={bannersRef} className="fixed top-16 right-0 left-0 md:left-64 z-20 flex flex-col bg-[#09090b]">
                {ai.floodActive && (
                    <div className="bg-amber-500/10 border-b border-amber-500/20 text-amber-300 text-xs font-bold px-8 py-2 flex items-center gap-2">
                        <AlertTriangle size={14} />
                        The AI is flagging {ai.flagRate !== null ? Math.round(ai.flagRate * 100) : '50+'}% of chat — the threshold was raised temporarily. Consider a lower sensitivity or a different model in Settings.
                    </div>
                )}
                {children}
            </div>
        </>
    );
}
