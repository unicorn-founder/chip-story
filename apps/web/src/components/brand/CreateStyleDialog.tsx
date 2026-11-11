'use client';

// src/components/brand/CreateStyleDialog.tsx
//
// Create a style (Figma "Web · Brand kit — Create a style"): the creator
// describes a look, the backend draws a whole kit from it (POST /api/kits →
// 202 { kitId }, about a minute), and the nine pieces fill in on the right as
// the row gets them. The brand kit page polls the row (every 5 s) and hands the
// kit back in; this dialog only shows it. "Use it when it's ready" makes the
// kit the default the moment it is. Each new style counts against the monthly
// allowance; the backend's 429 says so in words. New styles are Pro's: on the
// Free plan the brand kit page links to /checkout instead of opening this, and
// a 429 that says so (upgrade) shows Go Pro here.

import { useState } from 'react';
import type { Kit } from '@/lib/data/profile';
import { BackendCallError, callBackend } from '@/lib/backend';
import { Dialog } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { GoProLink, UpgradeNote } from '@/components/ui/Upgrade';
import { KIT_PIECES, piecesDone } from './brand';
import { Bubble, Chips, Composer, Thread } from './Chat';
import s from './dialogs.module.css';

const EXAMPLES = ['Neon synthwave casino', 'Old western saloon, wood and brass', 'Comic book, bold ink and halftone', 'Luxury black and gold'];
const INTRO = 'A vibe, colours, a mascot, a stream you like — anything. I draw the whole set: board, plates, callouts, stickers, end card.';

export interface CreateStyleProps {
    open: boolean;
    onClose: () => void;
    /** The kit being drawn or shown; null to describe a new one. */
    kit: Kit | null;
    /** New styles a month (ALLOWANCE.style) and how many are used. */
    allowance: number;
    used: number;
    resetsOn: string;
    isDefault: boolean;
    useWhenReady: boolean;
    onStarted: (kitId: string, prompt: string) => void;
    onUse: (kitId: string) => void;
    /** Back to describing: Try again (with the old words) or Create another. */
    onCompose: (prompt?: string) => void;
    initialPrompt?: string;
    /** Pro (paid); on Free there are no new styles to make. */
    pro: boolean;
}

export function CreateStyleDialog(props: CreateStyleProps) {
    return (
        <Dialog open={props.open} onClose={props.onClose} width={940} label="Create a style">
            {/* Remounts per kit, so a new description starts clean. */}
            <Body key={props.kit?.id ?? `new-${props.initialPrompt ?? ''}`} {...props} />
        </Dialog>
    );
}

function Body({ onClose, kit, allowance, used, resetsOn, isDefault, useWhenReady, onStarted, onUse, onCompose, initialPrompt, pro }: CreateStyleProps) {
    const [sent, setSent] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** The backend said the Free plan can't make one. */
    const [upgrade, setUpgrade] = useState(false);
    const left = pro && !upgrade ? Math.max(0, allowance - used) : 0;

    async function start(prompt: string) {
        setSent(prompt);
        setBusy(true);
        setError(null);
        try {
            const { kitId } = await callBackend<{ kitId: string }>('kits', { prompt });
            onStarted(kitId, prompt);
        } catch (e) {
            if (e instanceof BackendCallError && e.upgrade) setUpgrade(true);
            setError(e instanceof Error ? e.message : 'The style couldn’t be started. Try once more.');
            setBusy(false);
        }
    }

    const done = kit ? piecesDone(kit) : 0;
    const status = !kit ? null : kit.status;
    const firstPending = kit?.status === 'drawing' ? KIT_PIECES.findIndex((p) => !kit.pieces[p.key]) : -1;

    return (
        <div className={s.split}>
            <section className={s.chat}>
                <header className="stack gap-4">
                    <span className="overline">New style</span>
                    <h2 className="h-2">Describe the look</h2>
                </header>
                <Thread depKey={`${sent}-${error}-${status}`}>
                    <Bubble from="assistant">{INTRO}</Bubble>
                    {!kit && !sent ? <Chips items={EXAMPLES} onPick={(t) => void start(t)} disabled={busy || left === 0} /> : null}
                    {kit || sent ? <Bubble from="user">{kit?.prompt || sent}</Bubble> : null}
                    {!kit && busy ? <Bubble from="assistant"><span className="row gap-8"><span className="spinner" /> Starting…</span></Bubble> : null}
                    {error && upgrade ? <UpgradeNote role="alert">{error}</UpgradeNote> : error ? <Bubble from="assistant" tone="error">{error}</Bubble> : null}
                    {status === 'drawing' ? <Bubble from="assistant">Love it. Drawing it now — 9 pieces, about a minute. Keep working; it lands in your styles when it’s done.</Bubble> : null}
                    {status === 'ready' ? <Bubble from="assistant">“{kit!.name}” is ready. Make it your default, or keep it for later.</Bubble> : null}
                    {status === 'failed' ? <Bubble from="assistant" tone="error">{kit!.error ?? 'Drawing the style failed. Try again in a moment.'}</Bubble> : null}
                </Thread>
                <Composer
                    placeholder={kit ? (status === 'drawing' ? 'Drawing your style…' : 'One style per description') : !pro || upgrade ? 'New styles come with Pro' : left === 0 ? 'No new styles left this month' : 'A theme, colours, a mood…'}
                    onSend={(t) => void start(t)}
                    disabled={!!kit || left === 0}
                    busy={busy}
                    initial={initialPrompt}
                />
            </section>

            <section className={s.side}>
                <header className="row gap-12" style={{ alignItems: 'flex-start' }}>
                    <div className="grow stack gap-4">
                        <h2 className="h-2">{kit?.name && kit.name !== 'New style' ? kit.name : 'Your new style'}</h2>
                        {!kit ? <span className="body-s">Describe it and the pieces fill in here</span>
                            : status === 'drawing' ? <span className={s.status}>Drawing · {done} of 9 pieces</span>
                            : status === 'ready' ? <span className={s.status} style={{ color: 'var(--positive)' }}>Ready · 9 pieces</span>
                            : <span className={s.status} style={{ color: 'var(--negative)' }}>Couldn’t be drawn</span>}
                    </div>
                    <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
                </header>
                {status === 'drawing' && kit?.progress ? (
                    <div className="progress" aria-hidden><div className="track"><div className="bar" style={{ width: `${(kit.progress.done / Math.max(1, kit.progress.total)) * 100}%` }} /></div></div>
                ) : null}

                <div className={s.pieces}>
                    {KIT_PIECES.map((p, i) => {
                        const url = kit?.pieces[p.key];
                        const isDone = !!url || status === 'ready';
                        const drawing = i === firstPending;
                        return (
                            <figure key={p.key} className={s.piece}>
                                <div
                                    className={`${s.pieceArt} ${isDone ? s.pieceDone : drawing ? s.pieceDrawing : s.pieceEmpty}`}
                                    style={url ? { backgroundImage: `url(${JSON.stringify(url)})` } : undefined}
                                    role={url ? 'img' : undefined}
                                    aria-label={url ? p.label : undefined}
                                >
                                    {drawing ? <><span className="spinner" style={{ width: 20, height: 20 }} /><span>Drawing…</span></> : null}
                                </div>
                                <figcaption className={isDone ? '' : 'text-3'}>
                                    {p.label}
                                    {isDone ? <Icon name="check" size={12} style={{ color: 'var(--positive)' }} /> : null}
                                </figcaption>
                            </figure>
                        );
                    })}
                </div>

                <footer className="row gap-8">
                    <span className="body-s grow">
                        {!pro || upgrade ? 'New styles come with Pro'
                            : left === 0 ? `All ${allowance} new styles used this month · more on ${resetsOn}` : `${used} of ${allowance} new styles this month`}
                    </span>
                    {!pro || upgrade ? <GoProLink className="btn btn-secondary" /> : null}
                    {!kit ? <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button> : null}
                    {status === 'drawing' ? (
                        <>
                            <button type="button" className="btn btn-secondary" onClick={onClose}>Keep working</button>
                            <button type="button" className="btn btn-primary" onClick={() => onUse(kit!.id)} disabled={useWhenReady}>
                                {useWhenReady ? <><Icon name="check" /> Goes on when ready</> : 'Use it when it’s ready'}
                            </button>
                        </>
                    ) : null}
                    {status === 'ready' ? (
                        <>
                            {left > 0 ? <button type="button" className="btn btn-secondary" onClick={() => onCompose()}>Create another</button> : null}
                            <button type="button" className="btn btn-primary" onClick={() => onUse(kit!.id)} disabled={isDefault}>
                                {isDefault ? <><Icon name="check" /> Your default</> : 'Use this style'}
                            </button>
                        </>
                    ) : null}
                    {status === 'failed' ? (
                        <>
                            <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
                            <button type="button" className="btn btn-primary" onClick={() => onCompose(kit!.prompt)} disabled={left === 0}>Try again</button>
                        </>
                    ) : null}
                </footer>
            </section>
        </div>
    );
}
