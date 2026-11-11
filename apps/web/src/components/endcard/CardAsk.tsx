'use client';

// src/components/endcard/CardAsk.tsx
//
// Ask on the end card (Figma 276:5833): the right column becomes a chat that
// changes the card from a sentence — the look, the background, music, sounds,
// animations, the length. Each message goes to the backend's /api/brand/chat
// with the card as it is (chat.ts); the change that comes back is applied to
// the card as it is when it lands, listed as rows each with its own Undo, plus
// "Undo all". A background to draw is drawn after (about fifteen seconds), and
// one to bring to life is animated after that (a minute or two); each joins
// the rows when it's in. A message that fails offers Try again (the reel
// editor's ErrorRow); one the Free plan has no more of (Ask, or a drawing or
// animated background) offers Go Pro. Owned by the editor, so the top bar's Ask bar
// and the chat's own input send into one thread. Built like the reel editor's
// AskPanel (components/editor/AskPanel.tsx), and looks the same.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BackendCallError } from '@/lib/backend';
import { ErrorRow, errorItem } from '@/components/editor/AskPanel';
import { Icon } from '@/components/ui/Icon';
import { UpgradeNote } from '@/components/ui/Upgrade';
import type { Kit } from '@/lib/data/profile';
import { animateArt, applyChange, artSource, countWord, drawArt, sendCardChat, type ChangeRow, type ChatTurn } from './chat';
import type { CardState } from './model';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

type Row = ChangeRow & { undone: boolean };

export type ThreadItem =
    | { kind: 'user'; text: string }
    | { kind: 'reply'; text: string; rows: Row[]; notes: string[]; suggestions: string[]; drawing: boolean; animating: boolean; upgrade?: string }
    | { kind: 'error'; text: string; retry: boolean; upgrade?: boolean };

const MAX_TURNS = 30;
const STARTERS = ['Shorter card', 'More hype', 'Calmer music'];

function turnsOf(thread: ThreadItem[]): ChatTurn[] {
    let turns = thread.flatMap((it): ChatTurn[] => (it.kind === 'user' ? [{ role: 'user', text: it.text }] : it.kind === 'reply' ? [{ role: 'assistant', text: it.text || 'Done.' }] : []));
    turns = turns.slice(-(MAX_TURNS - 1));
    while (turns[0]?.role === 'assistant') turns = turns.slice(1);
    return turns;
}

export function useCardAsk({ state, handle, kits, aspects, onApply, onUndo }: {
    state: CardState;
    handle: string;
    kits: Kit[];
    aspects: Record<string, number>;
    /** A change landed: the card with it in, as one undo step. */
    onApply: (next: CardState) => void;
    onUndo: (fn: (s: CardState) => CardState) => void;
}) {
    const [thread, setThread] = useState<ThreadItem[]>([]);
    const [pending, setPending] = useState(false);
    const latest = useRef({ state, handle, kits, aspects, thread, onApply });
    useEffect(() => { latest.current = { state, handle, kits, aspects, thread, onApply }; });

    const patchReply = (index: number, fn: (it: Extract<ThreadItem, { kind: 'reply' }>) => ThreadItem) =>
        setThread((xs) => xs.map((x, i) => (i === index && x.kind === 'reply' ? fn(x) : x)));

    /** Asks with `t`; `again` resends the last message after a failure, in place of the failure. */
    const run = useCallback(async (t: string, again: boolean) => {
        const { state: s0, handle: h, kits: ks } = latest.current;
        const th = again ? latest.current.thread.slice(0, -1) : latest.current.thread;
        const turns = again ? turnsOf(th) : [...turnsOf(th), { role: 'user' as const, text: t }];
        const replyAt = again ? th.length : th.length + 1;
        setThread((xs) => (again ? xs.slice(0, -1) : [...xs, { kind: 'user', text: t }]));
        setPending(true);
        try {
            const res = await sendCardChat(s0, h || null, ks, turns);
            // Edits may have happened while it thought: apply the answer to the card as it is now.
            const now = latest.current;
            const { next, rows, skipped } = applyChange(now.state, res.change, now.kits, now.aspects, now.handle);
            if (rows.length) now.onApply(next);
            const art = !res.change.noArt && res.change.art?.trim() ? res.change.art.trim() : null;
            const motion = res.change.bgAnimate?.trim();
            const animate = motion && motion !== 'none' ? motion : null;
            setThread((xs) => [...xs, {
                kind: 'reply', text: res.reply, rows: rows.map((r) => ({ ...r, undone: false })), notes: skipped,
                suggestions: res.suggestions, drawing: !!art, animating: !!animate,
            }]);
            let drawn = true;
            if (art) {
                try {
                    const url = await drawArt(art);
                    const before = latest.current.state;
                    // A clip made from the old art goes with it.
                    latest.current.onApply({ ...before, design: { ...before.design, art: url, bg: { ...before.design.bg, video: null } } });
                    const row: Row = {
                        title: 'Background', detail: art, undone: false,
                        undo: (x) => ({ ...x, design: { ...x.design, art: before.design.art ?? null, bg: { ...x.design.bg, video: x.design.bg.video ?? before.design.bg.video } } }),
                    };
                    patchReply(replyAt, (it) => ({ ...it, drawing: false, rows: [row, ...it.rows] }));
                } catch (e) {
                    drawn = false;
                    const why = e instanceof BackendCallError || e instanceof Error ? e.message : 'Drawing the background failed.';
                    if (e instanceof BackendCallError && e.upgrade) patchReply(replyAt, (it) => ({ ...it, drawing: false, upgrade: why }));
                    else patchReply(replyAt, (it) => ({ ...it, drawing: false, notes: [...it.notes, `The background wasn’t drawn: ${why}`] }));
                }
            }
            if (animate) {
                const src = artSource(latest.current.state, latest.current.kits);
                const skip = !drawn ? 'The new background wasn’t drawn, so there was nothing new to bring to life.'
                    : !src ? 'There’s no background to bring to life yet. Ask for one first, then ask for it to move.' : null;
                if (skip) patchReply(replyAt, (it) => ({ ...it, animating: false, notes: [...it.notes, skip] }));
                else {
                    try {
                        const url = await animateArt(src!, animate);
                        const before = latest.current.state;
                        latest.current.onApply({ ...before, design: { ...before.design, bg: { ...before.design.bg, video: { uri: url, motion: animate, from: src! } } } });
                        const row: Row = {
                            title: 'Background comes alive', detail: animate, undone: false,
                            undo: (x) => ({ ...x, design: { ...x.design, bg: { ...x.design.bg, video: before.design.bg.video } } }),
                        };
                        patchReply(replyAt, (it) => ({ ...it, animating: false, rows: [...it.rows, row] }));
                    } catch (e) {
                        const why = e instanceof BackendCallError || e instanceof Error ? e.message : 'Bringing the background to life failed.';
                        if (e instanceof BackendCallError && e.upgrade) patchReply(replyAt, (it) => ({ ...it, animating: false, upgrade: why }));
                        else patchReply(replyAt, (it) => ({ ...it, animating: false, notes: [...it.notes, `The background didn’t come alive: ${why}`] }));
                    }
                }
            }
        } catch (e) {
            setThread((xs) => [...xs, errorItem(e)]);
        } finally {
            setPending(false);
        }
    }, []);

    const send = useCallback(async (text: string) => {
        const t = text.trim();
        if (t) await run(t, false);
    }, [run]);

    /** The last message sent once more, after it failed. */
    const retry = useCallback(() => {
        const th = latest.current.thread;
        const last = [...th].reverse().find((x) => x.kind === 'user');
        if (th[th.length - 1]?.kind === 'error' && last?.kind === 'user') void run(last.text, true);
    }, [run]);

    const undoChange = useCallback((item: number, change: number | 'all') => {
        const it = latest.current.thread[item];
        if (it?.kind !== 'reply') return;
        const which = it.rows.map((r, i) => ({ r, i })).filter(({ r, i }) => !r.undone && (change === 'all' || change === i));
        if (!which.length) return;
        onUndo((s) => [...which].reverse().reduce((acc, { r }) => r.undo(acc), s));
        setThread((xs) => xs.map((x, k) => (k === item && x.kind === 'reply' ? { ...x, rows: x.rows.map((r, i) => (which.some((w) => w.i === i) ? { ...r, undone: true } : r)) } : x)));
    }, [onUndo]);

    return { thread, pending, send, retry, undoChange };
}

export type CardAskState = ReturnType<typeof useCardAsk>;

// ── Dictation ─────────────────────────────────────────────────────────

interface Recognition {
    lang: string;
    interimResults: boolean;
    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
}
type RecognitionCtor = new () => Recognition;

const recognition = (): RecognitionCtor | null => {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
const noop = () => () => {};

/** Speaking instead of typing, where the browser can: the words arrive through `onText`. */
export function useDictation(onText: (text: string) => void) {
    const can = useSyncExternalStore(noop, () => !!recognition(), () => false);
    const rec = useRef<Recognition | null>(null);
    const [listening, setListening] = useState(false);
    const toggle = useCallback(() => {
        if (rec.current) { rec.current.stop(); return; }
        const Ctor = recognition();
        if (!Ctor) return;
        const r = new Ctor();
        r.lang = 'en-US';
        r.interimResults = false;
        r.onresult = (e) => onText(Array.from(e.results).map((x) => x[0]?.transcript ?? '').join(' ').trim());
        r.onend = () => { rec.current = null; setListening(false); };
        rec.current = r;
        setListening(true);
        r.start();
    }, [onText]);
    useEffect(() => () => rec.current?.stop(), []);
    return { can, listening, toggle };
}

// ── The panel ─────────────────────────────────────────────────────────

export function CardAskPanel({ ask, disabled }: { ask: CardAskState; disabled: string | null }) {
    const [input, setInput] = useState('');
    const end = useRef<HTMLDivElement>(null);
    const { thread, pending, send, retry, undoChange } = ask;
    const dictation = useDictation(useCallback((t: string) => setInput((v) => (v ? `${v} ${t}` : t)), []));
    useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [thread, pending]);
    const last = [...thread].reverse().find((x) => x.kind === 'reply');
    const suggestions = last?.kind === 'reply' && last.suggestions.length ? last.suggestions : STARTERS;
    const submit = (text: string) => { if (!disabled && !pending && text.trim()) { void send(text); setInput(''); } };

    return (
        <div className={`${editor.panel} ${editor.chatPanel}`}>
            <div className="row gap-10">
                <span className={editor.botMark}><Icon name="sparkles" /></span>
                <div className="grow stack">
                    <b style={{ fontSize: 16 }}>Ask</b>
                    <span className="body-s">Edits the end card · undo any of it</span>
                </div>
            </div>
            <div className={editor.thread}>
                {!thread.length ? <p className="body-s">Try “make it a Vegas night”, “a whoosh when the handle comes in” or “calmer music, and make it shorter”.</p> : null}
                {thread.map((it, i) => {
                    if (it.kind === 'user') return <div key={i} className={editor.msgUser}>{it.text}</div>;
                    if (it.kind === 'error') return <ErrorRow key={i} text={it.text} upgrade={it.upgrade} onRetry={it.retry && i === thread.length - 1 ? retry : null} busy={pending || !!disabled} />;
                    const open = it.rows.filter((r) => !r.undone).length;
                    return (
                        <div key={i} className="stack gap-8">
                            <div className={editor.msgBot}>
                                <span className={editor.botMark}><Icon name="sparkles" /></span>
                                <div className={editor.msgBotBody}>{it.text || (it.rows.length ? 'Done.' : 'Nothing to change there.')}</div>
                            </div>
                            {it.rows.map((r, k) => (
                                <div key={k} className={`${editor.change} ${styles.changeRow}`} data-undone={r.undone || undefined}>
                                    <span className={editor.changeTick}><Icon name={r.undone ? 'undo' : 'check'} /></span>
                                    <div className="grow stack" style={{ minWidth: 0 }}>
                                        <b>{r.title}</b>
                                        {r.detail ? <span className={styles.changeDetail}>{r.detail}</span> : null}
                                    </div>
                                    {r.undone ? <span className="body-s">Undone</span> : <button type="button" className="link" onClick={() => undoChange(i, k)}>Undo</button>}
                                </div>
                            ))}
                            {it.drawing ? <div className={`${editor.typing} ${styles.drawing}`}><span className="spinner" />Drawing the background… about fifteen seconds</div> : null}
                            {it.animating && !it.drawing ? <div className={`${editor.typing} ${styles.drawing}`}><span className="spinner" />Bringing the background to life… a minute or two</div> : null}
                            {open > 1 ? <button type="button" className={`link ${styles.undoAll}`} onClick={() => undoChange(i, 'all')}>Undo all {countWord(open)}</button> : null}
                            {it.notes.map((n) => <div key={n} className={editor.msgNote}><Icon name="info" />{n}</div>)}
                            {it.upgrade ? <UpgradeNote role="alert">{it.upgrade}</UpgradeNote> : null}
                        </div>
                    );
                })}
                {pending ? <div className={editor.typing}><span className="spinner" />Working on it…</div> : null}
                <div ref={end} />
            </div>
            <form className={`${editor.chatInput} ${styles.chatInput}`} onSubmit={(e) => { e.preventDefault(); submit(input); }}>
                <textarea
                    value={input} rows={2} onChange={(e) => setInput(e.target.value)} maxLength={2000}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(input); } }}
                    placeholder={disabled ?? 'Music, sounds, animations, the look…'} aria-label="Ask for a change" disabled={!!disabled}
                />
                {dictation.can ? (
                    <button type="button" className={`icon-btn ${styles.mic}`} data-on={dictation.listening || undefined} aria-label={dictation.listening ? 'Stop listening' : 'Speak instead'} onClick={dictation.toggle} disabled={!!disabled}>
                        <Icon name="mic" />
                    </button>
                ) : null}
                <button type="submit" className="icon-btn filled round" aria-label="Send" disabled={!!disabled || pending || !input.trim()}><Icon name="arrow-up" /></button>
            </form>
            <div className={editor.suggestions}>
                {suggestions.map((s) => <button key={s} type="button" onClick={() => submit(s)} disabled={!!disabled || pending}>{s}</button>)}
            </div>
        </div>
    );
}
