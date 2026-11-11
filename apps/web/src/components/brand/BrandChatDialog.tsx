'use client';

// src/components/brand/BrandChatDialog.tsx
//
// Describe your brand: the end card designed by chat, as the phone's Profile →
// Your brand does (apps/mobile/lib/hand/end-card-chat.ts). Each message goes to
// the backend's /api/brand/chat with the card as it is now; the answer's change
// applies to the brand kit at once (layout, button, line, colours, handle) and
// can be undone from its message. Drawn backgrounds, motion and music are the
// phone's for now, so those parts of a change are left out, and said so.

import { useState } from 'react';
import type { EndCardLayout } from '@/lib/data/profile';
import { BackendCallError, callBackend } from '@/lib/backend';
import type { RenderProfile } from '@/lib/reel/render';
import { Dialog } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { UpgradeNote } from '@/components/ui/Upgrade';
import { END_CARD_NAME, END_CARD_ORDER, cleanHandle, normalizeHex, type ProfilePatch } from './brand';
import { Bubble, Chips, Composer, Thread } from './Chat';
import { RenderedPreview } from './RenderedPreview';
import s from './dialogs.module.css';

/** One change as the backend sends it; only the fields the web applies are typed. */
interface EndCardChange {
    template?: string;
    cta?: string;
    line?: string;
    primary?: string;
    secondary?: string;
    handle?: string;
    [other: string]: unknown;
}

interface Msg {
    id: number;
    from: 'user' | 'assistant';
    text: string;
    error?: boolean;
    /** The Free plan's Ask messages ran out: Go Pro under the message. */
    upgrade?: boolean;
    rows?: { title: string; detail: string }[];
    undo?: ProfilePatch;
    skipped?: boolean;
    suggestions?: string[];
}

const INTRO = 'Tell me the look you want — a mood, colours, a streamer you like — and I set up your end card: the layout, your colours, the button and the line under your handle.';
const STARTERS = ['Make it neon', 'Black and gold, classy', 'Bold and loud, for TikTok'];
const APPLIED = new Set(['template', 'cta', 'line', 'primary', 'secondary', 'handle']);
const MAX_TURNS = 30;

/** The change as a profile patch, what it did as rows, and the patch that undoes it. */
function apply(now: RenderProfile, ch: EndCardChange): { patch: ProfilePatch; rows: Msg['rows']; undo: ProfilePatch; skipped: boolean } {
    const patch: ProfilePatch = {};
    const undo: ProfilePatch = {};
    const rows: { title: string; detail: string }[] = [];
    const handle = typeof ch.handle === 'string' ? cleanHandle(ch.handle) : '';
    if (handle && handle !== now.handle) { patch.handle = handle; undo.handle = now.handle; rows.push({ title: 'Handle', detail: `@${handle}` }); }
    if (typeof ch.template === 'string' && END_CARD_ORDER.includes(ch.template as EndCardLayout) && ch.template !== now.endCard) {
        patch.endCard = ch.template as EndCardLayout; undo.endCard = now.endCard; rows.push({ title: 'End card', detail: END_CARD_NAME[ch.template as EndCardLayout] });
    }
    if (typeof ch.cta === 'string' && ch.cta !== now.cta) { patch.cta = ch.cta; undo.cta = now.cta; rows.push({ title: 'Button', detail: ch.cta ? `“${ch.cta}”` : 'off' }); }
    if (typeof ch.line === 'string' && ch.line !== now.platforms) { patch.platforms = ch.line; undo.platforms = now.platforms; rows.push({ title: 'Under the handle', detail: ch.line || 'off' }); }
    const primary = typeof ch.primary === 'string' ? normalizeHex(ch.primary) : null;
    const secondary = typeof ch.secondary === 'string' ? normalizeHex(ch.secondary) : null;
    if (primary && primary !== now.primary) { patch.primary = primary; undo.primary = now.primary; }
    if (secondary && secondary !== now.secondary) { patch.secondary = secondary; undo.secondary = now.secondary; }
    if (patch.primary || patch.secondary) rows.push({ title: 'Colours', detail: [patch.primary, patch.secondary].filter(Boolean).join(' · ') });
    const skipped = Object.entries(ch).some(([k, v]) => !APPLIED.has(k) && v !== undefined && v !== null && v !== false && !(Array.isArray(v) && !v.length));
    return { patch, rows, undo, skipped };
}

export function BrandChatDialog({ open, onClose, look, onChange }: {
    open: boolean;
    onClose: () => void;
    look: RenderProfile;
    /** Applies a patch to the brand kit (and saves it). */
    onChange: (patch: ProfilePatch) => void;
}) {
    return (
        <Dialog open={open} onClose={onClose} width={940} label="Describe your brand">
            <Body onClose={onClose} look={look} onChange={onChange} />
        </Dialog>
    );
}

function Body({ onClose, look, onChange }: { onClose: () => void; look: RenderProfile; onChange: (patch: ProfilePatch) => void }) {
    const [msgs, setMsgs] = useState<Msg[]>([]);
    const [played, setPlayed] = useState(0);
    const [busy, setBusy] = useState(false);
    const [undone, setUndone] = useState<Set<number>>(new Set());

    async function send(text: string) {
        const user: Msg = { id: msgs.length + 1, from: 'user', text };
        const thread = [...msgs, user];
        setMsgs(thread);
        setBusy(true);
        let turns = thread.filter((m) => !m.error).map((m) => ({ role: m.from, text: m.text })).slice(-MAX_TURNS);
        while (turns[0]?.role === 'assistant') turns = turns.slice(1);
        const card = { handle: look.handle || null, template: look.endCard, cta: look.cta, line: look.platforms, primary: look.primary, secondary: look.secondary, art: false };
        try {
            const res = await callBackend<{ change?: EndCardChange; reply?: string; suggestions?: string[] }>('brand/chat', { card, turns, lang: 'en' });
            const { patch, rows, undo, skipped } = apply(look, res.change ?? {});
            if (Object.keys(patch).length) {
                onChange(patch);
                setPlayed((n) => n + 1);
            }
            setMsgs((m) => [...m, { id: thread.length + 1, from: 'assistant', text: res.reply || 'Done.', rows, undo: Object.keys(undo).length ? undo : undefined, skipped, suggestions: res.suggestions ?? [] }]);
        } catch (e) {
            setMsgs((m) => [...m, { id: thread.length + 1, from: 'assistant', text: e instanceof Error ? e.message : 'That didn’t work. Try once more.', error: true, upgrade: e instanceof BackendCallError && e.upgrade }]);
        } finally {
            setBusy(false);
        }
    }

    const last = msgs.at(-1);
    return (
        <div className={s.split}>
            <section className={s.chat}>
                <header className="stack gap-4">
                    <span className="overline">Your brand</span>
                    <h2 className="h-2">Describe your brand</h2>
                </header>
                <Thread depKey={msgs.length + (busy ? 0.5 : 0)}>
                    <Bubble from="assistant">{INTRO}</Bubble>
                    {!msgs.length ? <Chips items={STARTERS} onPick={(t) => void send(t)} disabled={busy} /> : null}
                    {msgs.map((m) => (
                        <div key={m.id} className="stack gap-6">
                            <Bubble from={m.from} tone={m.error ? 'error' : undefined}>
                                {m.text}
                                {m.rows?.length ? (
                                    <span className={s.changes}>
                                        {m.rows.map((r) => <span key={r.title}><b>{r.title}</b> {r.detail}</span>)}
                                    </span>
                                ) : null}
                                {m.skipped ? <span className={s.skipped}>Backgrounds, music and animation aren’t on the web yet, so I left those out.</span> : null}
                                {m.undo ? (
                                    undone.has(m.id)
                                        ? <span className={s.skipped}>Undone</span>
                                        : <button type="button" className="link" style={{ display: 'block', marginTop: 6 }} onClick={() => { onChange(m.undo!); setUndone((u) => new Set(u).add(m.id)); setPlayed((n) => n + 1); }}>Undo</button>
                                ) : null}
                            </Bubble>
                            {m.upgrade ? <UpgradeNote role="alert">Pro has no daily limit.</UpgradeNote> : null}
                            {m === last && m.suggestions?.length ? <Chips items={m.suggestions} onPick={(t) => void send(t)} disabled={busy} /> : null}
                        </div>
                    ))}
                    {busy ? <Bubble from="assistant"><span className="row gap-8"><span className="spinner" /> Thinking…</span></Bubble> : null}
                </Thread>
                <Composer placeholder="Change anything — “warmer colours”" onSend={(t) => void send(t)} busy={busy} maxLength={2000} />
            </section>

            <section className={s.side}>
                <header className="row gap-12" style={{ alignItems: 'flex-start' }}>
                    <div className="grow stack gap-4">
                        <h2 className="h-2">{END_CARD_NAME[look.endCard]} end card</h2>
                        <span className="body-s">Every change applies at once and saves with your brand kit.</span>
                    </div>
                    <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
                </header>
                <div className={s.stage}>
                    <div className={s.stageCard}><RenderedPreview kind="end" profile={look} playKey={played} label={`${END_CARD_NAME[look.endCard]} end card`} /></div>
                </div>
            </section>
        </div>
    );
}
