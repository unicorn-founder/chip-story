'use client';

// src/components/editor/AskPanel.tsx
//
// Ask (Figma 247:2541): ask for a change in words, from the top bar or here.
// The question goes to the backend's hand/chat with the reel in the summary
// (lib/reel/chat.ts askReel); the answer's operations are applied again to the
// reel as it is when the answer lands, each change listed with its own Undo.
// Questions come back with choices to tap; suggestions sit under the input.
// What the web can't do yet is said in the thread, never pretended.
// It also makes the brand's own pieces from here, as the phone's Ask does: a
// new style kit ("create-kit": started with the backend's kits, about a
// minute; the editor follows it and hands it back through kitDone, which puts
// it on this reel as a change with its Undo) and the end card's design
// ("end-card": applied with the end card editor's applyChange, its background
// drawn and brought to life after, and saved by the editor through onCard —
// to the brand, or to this reel's own card when it has one). Those rows undo
// on the card, the rest on the reel. Running
// out of asks (429) shows the allowance message from BackendCallError — on the
// Free plan with Go Pro instead of a dead end; any other failure offers Try
// again, which sends the same message once more.
// Always open in the editor's right-hand column: the whole of it, or its
// bottom half while something is selected (Editor.tsx).

import { useCallback, useEffect, useRef, useState } from 'react';
import { BackendCallError, callBackend } from '@/lib/backend';
import { Icon } from '@/components/ui/Icon';
import { UpgradeNote } from '@/components/ui/Upgrade';
import type { Kit } from '@/lib/data/profile';
import { applyReelOps, askReel, type ChatOp, type ChatProfile, type ChatTurn, type ReelLooks, type ReelState } from '@/lib/reel/chat';
import { animateArt, applyChange, artSource, drawArt, type EndCardChange } from '@/components/endcard/chat';
import type { CardState } from '@/components/endcard/model';
import styles from './editor.module.css';

/** A thing a message did, with how to take just that back: out of the reel (`undo`) or out of the end card (`undoCard`). */
export interface Row {
    title: string;
    detail: string;
    undone: boolean;
    undo?: (s: ReelState) => ReelState;
    undoCard?: (c: CardState) => CardState;
}

/** A new style kit Ask started: being started, being drawn, on the reel, or failed. */
export interface KitJob { id: string | null; prompt: string; state: 'starting' | 'drawing' | 'ready' | 'failed' }

export type ThreadItem =
    | { kind: 'user'; text: string }
    | {
        kind: 'reply'; text: string; headline?: string; choices: string[]; suggestions: string[]; changes: Row[]; skipped: string[]; problems: string[];
        /** The end card's background being drawn, or brought to life, after the reply. */
        drawing?: boolean; animating?: boolean;
        kit?: KitJob;
        /** A Free limit one of those ran into: Go Pro. */
        upgrade?: string;
    }
    | { kind: 'error'; text: string; retry: boolean; upgrade?: boolean };

type Reply = Extract<ThreadItem, { kind: 'reply' }>;

const NO_LOOKS: ReelLooks = { kits: [], styles: [] };

/** An "end-card" operation's fields as the end card editor's change (the backend sends them flat on the op). */
function cardChange(o: ChatOp): EndCardChange {
    const { op: _op, ...fields } = o as ChatOp & Record<string, unknown>;
    void _op;
    return fields as EndCardChange;
}

/** Each kit piece's width ÷ height, for pieces the end card puts on as layers. */
function aspectsOf(kits: Kit[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const k of kits) for (const p of Object.values(k.def?.pieces ?? {})) {
        for (const x of Array.isArray(p) ? p : [p]) if (x && typeof x === 'object' && 'url' in x && x.w > 0 && x.h > 0) out[x.url] = x.w / x.h;
    }
    return out;
}

const why = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const upgradeOf = (e: unknown) => e instanceof BackendCallError && e.upgrade;

export type Thread = ThreadItem[];

/** A failed message for the thread: the server's words, Try again when it could work, Go Pro when the Free plan ran out. */
export function errorItem(e: unknown, fallback = 'Couldn’t reach Ask. Check your connection.'): { kind: 'error'; text: string; retry: boolean; upgrade: boolean } {
    return { kind: 'error', text: e instanceof BackendCallError ? e.message : fallback, retry: canRetry(e), upgrade: e instanceof BackendCallError && e.upgrade };
}

/** Whether sending the same message again could work: not when out of asks, signed out or refused as malformed. */
export function canRetry(e: unknown): boolean {
    return !(e instanceof BackendCallError) || ![400, 401, 403, 429].includes(e.status);
}

function turnsOf(thread: Thread): ChatTurn[] {
    return thread.flatMap((it): ChatTurn[] => (it.kind === 'user' ? [{ role: 'user', text: it.text }] : it.kind === 'reply' ? [{ role: 'assistant', text: it.text }] : [])).slice(-29);
}

/**
 * The conversation and the way to add to it, owned by the editor so the top
 * bar's Ask bar and the panel's own input send into the same thread.
 */
export function useAsk({ state, duration, profile, looks, card, kits, onApply, onUndo, onCard, onKitStarted }: {
    state: ReelState;
    duration: number;
    profile: ChatProfile;
    /** The kits and styles a look change may pick from. */
    looks?: ReelLooks;
    /** The end card this reel ends on, with the brand's look: what an "end-card" operation changes. */
    card: CardState;
    /** Every style kit, drawn or not: the end card's kit and its pieces. */
    kits: Kit[];
    onApply: (next: ReelState, readChanged: boolean) => void;
    onUndo: (fn: (s: ReelState) => ReelState) => void;
    /** The end card changed (or a change to it was undone): show it and save it. */
    onCard: (next: CardState) => void;
    /** A new style kit is being drawn: the editor follows it and calls kitDone when it's ready or failed. */
    onKitStarted: (kitId: string, prompt: string) => void;
}) {
    const [thread, setThread] = useState<Thread>([]);
    const [pending, setPending] = useState(false);
    const latest = useRef({ state, duration, profile, looks, card, kits, thread, onApply, onCard, onKitStarted });
    useEffect(() => { latest.current = { state, duration, profile, looks, card, kits, thread, onApply, onCard, onKitStarted }; });

    const patchReply = (index: number, fn: (it: Reply) => Reply) => setThread((xs) => xs.map((x, i) => (i === index && x.kind === 'reply' ? fn(x) : x)));

    /** The end card's background drawn, then brought to life: each a row of its own when it's in. */
    const finishCard = useCallback(async (at: number, art: string | null, motion: string | null) => {
        let drawn = true;
        if (art) {
            try {
                const url = await drawArt(art);
                const before = latest.current.card;
                // A clip made from the old art goes with it.
                latest.current.onCard({ ...before, design: { ...before.design, art: url, bg: { ...before.design.bg, video: null } } });
                const row: Row = {
                    title: 'End card background', detail: art, undone: false,
                    undoCard: (x) => ({ ...x, design: { ...x.design, art: before.design.art ?? null, bg: { ...x.design.bg, video: x.design.bg.video ?? before.design.bg.video } } }),
                };
                patchReply(at, (it) => ({ ...it, drawing: false, changes: [...it.changes, row] }));
            } catch (e) {
                drawn = false;
                const text = why(e, 'Drawing the background failed.');
                if (upgradeOf(e)) patchReply(at, (it) => ({ ...it, drawing: false, upgrade: text }));
                else patchReply(at, (it) => ({ ...it, drawing: false, skipped: [...it.skipped, `The end card’s background wasn’t drawn: ${text}`] }));
            }
        }
        if (!motion) return;
        const src = artSource(latest.current.card, latest.current.kits);
        const skip = !drawn ? 'The new background wasn’t drawn, so there was nothing new to bring to life.'
            : !src ? 'The end card has no background to bring to life yet. Ask for one first, then ask for it to move.' : null;
        if (skip) { patchReply(at, (it) => ({ ...it, animating: false, skipped: [...it.skipped, skip] })); return; }
        try {
            const url = await animateArt(src!, motion);
            const before = latest.current.card;
            latest.current.onCard({ ...before, design: { ...before.design, bg: { ...before.design.bg, video: { uri: url, motion, from: src! } } } });
            const row: Row = { title: 'End card comes alive', detail: motion, undone: false, undoCard: (x) => ({ ...x, design: { ...x.design, bg: { ...x.design.bg, video: before.design.bg.video } } }) };
            patchReply(at, (it) => ({ ...it, animating: false, changes: [...it.changes, row] }));
        } catch (e) {
            const text = why(e, 'Bringing the background to life failed.');
            if (upgradeOf(e)) patchReply(at, (it) => ({ ...it, animating: false, upgrade: text }));
            else patchReply(at, (it) => ({ ...it, animating: false, skipped: [...it.skipped, `The end card’s background didn’t come alive: ${text}`] }));
        }
    }, []);

    /** A new style kit started with the backend; it goes on the reel in kitDone. */
    const startKit = useCallback(async (at: number, prompt: string) => {
        try {
            const { kitId } = await callBackend<{ kitId: string }>('kits', { prompt });
            latest.current.onKitStarted(kitId, prompt);
            patchReply(at, (it) => ({ ...it, kit: { id: kitId, prompt, state: 'drawing' } }));
        } catch (e) {
            const text = why(e, 'The new style couldn’t be started. Try once more.');
            if (upgradeOf(e)) patchReply(at, (it) => ({ ...it, kit: undefined, upgrade: text }));
            else patchReply(at, (it) => ({ ...it, kit: { id: null, prompt, state: 'failed' }, skipped: [...it.skipped, `The new style wasn’t started: ${text}`] }));
        }
    }, []);

    /** Asks with `t`; `again` resends the last message after a failure, in place of the failure. */
    const run = useCallback(async (t: string, again: boolean) => {
        const { state: s0, duration: dur, profile: p, looks: lk } = latest.current;
        const th = again ? latest.current.thread.slice(0, -1) : latest.current.thread;
        const turns = again ? turnsOf(th) : [...turnsOf(th), { role: 'user' as const, text: t }];
        const replyAt = again ? th.length : th.length + 1;
        setThread((xs) => (again ? xs.slice(0, -1) : [...xs, { kind: 'user', text: t }]));
        setPending(true);
        try {
            const res = await askReel(s0, turns, dur, p, lk);
            // Edits may have happened while it thought: apply the answer to the reel as it is now.
            const now = latest.current.state;
            const applied = res.ops ? applyReelOps(now, res.ops, latest.current.duration, latest.current.looks) : null;
            const good = applied && applied.problems.length === 0 && applied.changes.length > 0 ? applied : null;
            if (good) latest.current.onApply(good.next, good.changes.some((c) => c.title === 'Board' || c.title === 'Cards'));

            // The end card is the brand's, not the reel's: changed on the card as it is now, its background drawn after.
            const rows: Row[] = good ? good.changes.map((c) => ({ ...c, undone: false })) : [];
            const skipped = applied?.skipped.length ? [...applied.skipped] : [...res.skipped];
            let art: string | null = null;
            let motion: string | null = null;
            for (const o of res.ops?.filter((x) => x.op === 'end-card') ?? []) {
                const ch = cardChange(o);
                const { card: c0, kits: ks, profile: pr } = latest.current;
                const done = applyChange(c0, ch, ks, aspectsOf(ks), pr.handle || 'yourhandle');
                if (done.rows.length) {
                    latest.current.card = done.next;
                    latest.current.onCard(done.next);
                    rows.push(...done.rows.map((r) => ({ title: `End card · ${r.title}`, detail: r.detail, undone: false, undoCard: r.undo })));
                }
                skipped.push(...done.skipped);
                if (!ch.noArt && ch.art?.trim()) art = ch.art.trim();
                const m = ch.bgAnimate?.trim();
                if (m && m !== 'none') motion = m;
            }
            const kitPrompt = res.ops?.find((x) => x.op === 'create-kit' && x.prompt?.trim())?.prompt?.trim() ?? null;

            setThread((xs) => [...xs, {
                kind: 'reply',
                text: res.reply,
                headline: res.headline,
                choices: res.choices,
                suggestions: res.suggestions,
                changes: rows,
                skipped,
                problems: applied && !good ? applied.problems : res.problems,
                drawing: !!art,
                animating: !!motion,
                ...(kitPrompt ? { kit: { id: null, prompt: kitPrompt, state: 'starting' as const } } : {}),
            }]);
            // Both run on after the reply: a style takes about a minute, a background fifteen seconds or more.
            if (kitPrompt) void startKit(replyAt, kitPrompt);
            if (art || motion) void finishCard(replyAt, art, motion);
        } catch (e) {
            setThread((xs) => [...xs, errorItem(e)]);
        } finally {
            setPending(false);
        }
    }, [startKit, finishCard]);

    /**
     * A kit this thread started is drawn (or failed): on the reel as a change
     * with its Undo, listed under the message that asked for it. False when no
     * message here is waiting for it.
     */
    const kitDone = useCallback((kit: Kit): boolean => {
        const at = latest.current.thread.findIndex((it) => it.kind === 'reply' && it.kit?.id === kit.id && it.kit.state === 'drawing');
        if (at < 0) return false;
        const name = kit.name === 'New style' ? 'Your new style' : kit.name;
        if (kit.status !== 'ready' || !kit.def) {
            patchReply(at, (it) => ({ ...it, kit: it.kit && { ...it.kit, state: 'failed' }, skipped: [...it.skipped, `${name} couldn’t be drawn${kit.error ? `: ${kit.error}` : '. Try again in a moment.'}`] }));
            return true;
        }
        const { state: s, duration: dur, looks: lk = NO_LOOKS } = latest.current;
        const looks = { ...lk, kits: [...lk.kits.filter((k) => k.id !== kit.id), kit.def] };
        const applied = applyReelOps(s, [{ op: 'look', kitId: kit.id }], dur, looks);
        const ok = applied.problems.length === 0 && applied.changes.length > 0;
        if (ok) latest.current.onApply(applied.next, false);
        patchReply(at, (it) => ({
            ...it,
            kit: it.kit && { ...it.kit, state: 'ready' },
            changes: [...it.changes, ...(ok ? applied.changes.map((c) => ({ ...c, title: 'New style', detail: c.detail, undone: false })) : [])],
            skipped: ok ? it.skipped : [...it.skipped, `${name} is ready in your styles.`],
        }));
        return true;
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
        const which = it.changes.map((c, i) => ({ c, i })).filter(({ c, i }) => !c.undone && (change === 'all' || change === i));
        if (!which.length) return;
        const reel = which.filter(({ c }) => c.undo).reverse();
        const card = which.filter(({ c }) => c.undoCard).reverse();
        if (reel.length) onUndo((s) => reel.reduce((acc, { c }) => c.undo!(acc), s));
        if (card.length) latest.current.onCard(card.reduce((acc, { c }) => c.undoCard!(acc), latest.current.card));
        setThread((xs) => xs.map((x, k) => (k === item && x.kind === 'reply' ? { ...x, changes: x.changes.map((c, i) => (which.some((w) => w.i === i) ? { ...c, undone: true } : c)) } : x)));
    }, [onUndo]);

    return { thread, pending, send, retry, undoChange, kitDone };
}

export type Ask = ReturnType<typeof useAsk>;

/** `disabled` says why Ask can't be used now (offline, the hand still being read); null when it can. */
export function AskPanel({ ask, disabled }: { ask: Ask; disabled: string | null }) {
    const [input, setInput] = useState('');
    const end = useRef<HTMLDivElement>(null);
    const { thread, pending, send, retry, undoChange } = ask;
    useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [thread, pending]);
    const last = [...thread].reverse().find((x) => x.kind === 'reply');
    const suggestions = last?.kind === 'reply' && !last.choices.length ? last.suggestions : [];

    return (
        <div className={`${styles.panel} ${styles.chatPanel}`}>
            <div className="row gap-10">
                <span className={styles.botMark}><Icon name="sparkles" /></span>
                <div className="grow stack">
                    <b style={{ fontSize: 16 }}>Ask</b>
                    <span className="body-s">Edits this reel · undo any of it</span>
                </div>
            </div>
            <div className={styles.thread}>
                {!thread.length ? <p className="body-s">Try “make the hook shorter”, “the river was the K♣” or “add a WIN stamp on the river”.</p> : null}
                {thread.map((it, i) => {
                    if (it.kind === 'user') return <div key={i} className={styles.msgUser}>{it.text}</div>;
                    if (it.kind === 'error') return <ErrorRow key={i} text={it.text} upgrade={it.upgrade} onRetry={it.retry && i === thread.length - 1 ? retry : null} busy={pending || !!disabled} />;
                    const open = it.changes.filter((c) => !c.undone).length;
                    return (
                        <div key={i} className="stack gap-8">
                            <div className={styles.msgBot}>
                                <span className={styles.botMark}><Icon name="sparkles" /></span>
                                <div className={styles.msgBotBody}>{it.headline ? <b>{it.headline}. </b> : null}{it.text}</div>
                            </div>
                            {it.changes.map((c, k) => (
                                <div key={k} className={styles.change} data-undone={c.undone || undefined}>
                                    <span className={styles.changeTick}><Icon name={c.undone ? 'undo' : 'check'} /></span>
                                    <div className="grow stack">
                                        <b>{c.title}</b>
                                        {c.detail ? <span>{c.detail}</span> : null}
                                    </div>
                                    {c.undone ? <span className="body-s">Undone</span> : <button type="button" className="link" onClick={() => undoChange(i, k)}>Undo</button>}
                                </div>
                            ))}
                            {open > 1 ? <button type="button" className="link" style={{ alignSelf: 'flex-start', marginLeft: 36 }} onClick={() => undoChange(i, 'all')}>Undo all</button> : null}
                            {it.drawing ? <div className={styles.typing} style={{ marginLeft: 34 }}><span className="spinner" />Drawing the end card’s background…</div> : null}
                            {it.animating && !it.drawing ? <div className={styles.typing} style={{ marginLeft: 34 }}><span className="spinner" />Bringing the end card’s background to life — a minute or two…</div> : null}
                            {it.kit?.state === 'starting' ? <div className={styles.typing} style={{ marginLeft: 34 }}><span className="spinner" />Starting your new style…</div> : null}
                            {it.kit?.state === 'drawing' ? <div className={styles.typing} style={{ marginLeft: 34 }}><span className="spinner" />Drawing your new style — about a minute. It goes on this reel when it’s ready.</div> : null}
                            {it.upgrade ? <UpgradeNote role="alert">{it.upgrade}</UpgradeNote> : null}
                            {it.skipped.map((s) => <div key={s} className={styles.msgNote}><Icon name="info" />{s}</div>)}
                            {it.problems.length ? <div className={styles.msgNote}><Icon name="alert" />Nothing changed: {it.problems.join(' ')}</div> : null}
                            {it.choices.length && i === thread.length - 1 ? (
                                <div className={styles.choices}>
                                    {it.choices.map((c) => <button key={c} type="button" className={styles.choice} disabled={pending || !!disabled} onClick={() => void send(c)}>{c}</button>)}
                                </div>
                            ) : null}
                        </div>
                    );
                })}
                {pending ? <div className={styles.typing}><span className="spinner" />Working on it…</div> : null}
                <div ref={end} />
            </div>
            <form className={styles.chatInput} onSubmit={(e) => { e.preventDefault(); if (!disabled && !pending) { void send(input); setInput(''); } }}>
                <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={disabled ?? 'Ask for a change…'} aria-label="Ask for a change" disabled={!!disabled} />
                <button type="submit" className="icon-btn filled round" aria-label="Send" disabled={!!disabled || pending || !input.trim()}><Icon name="arrow-up" /></button>
            </form>
            {suggestions.length ? (
                <div className={styles.suggestions}>
                    {suggestions.map((s) => <button key={s} type="button" onClick={() => setInput(s)}>{s}</button>)}
                </div>
            ) : null}
        </div>
    );
}

/** A message that failed, with Try again while it's the last thing in the thread; a Free limit offers Go Pro instead. */
export function ErrorRow({ text, onRetry, busy, upgrade }: { text: string; onRetry: (() => void) | null; busy: boolean; upgrade?: boolean }) {
    if (upgrade) return <UpgradeNote role="alert">{text}</UpgradeNote>;
    return (
        <div className={styles.msgError} role="alert">
            <Icon name="alert-circle" />
            <span className="grow">{text}</span>
            {onRetry ? <button type="button" className={styles.msgRetry} onClick={onRetry} disabled={busy}><Icon name="refresh" />Try again</button> : null}
        </div>
    );
}
