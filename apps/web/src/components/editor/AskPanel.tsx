'use client';

// src/components/editor/AskPanel.tsx
//
// Ask (Figma 247:2541): ask for a change in words, from the top bar or here.
// The question goes to the backend's hand/chat with the reel in the summary
// (lib/reel/chat.ts askReel); the answer's operations are applied again to the
// reel as it is when the answer lands, each change listed with its own Undo.
// Questions come back with choices to tap; suggestions sit under the input.
// What the web can't do yet is said in the thread, never pretended. Running
// out of asks (429) shows the allowance message from BackendCallError — on the
// Free plan with Go Pro instead of a dead end; any other failure offers Try
// again, which sends the same message once more.
// Always open in the editor's right-hand column: the whole of it, or its
// bottom half while something is selected (Editor.tsx).

import { useCallback, useEffect, useRef, useState } from 'react';
import { BackendCallError } from '@/lib/backend';
import { Icon } from '@/components/ui/Icon';
import { UpgradeNote } from '@/components/ui/Upgrade';
import { applyReelOps, askReel, type Change, type ChatProfile, type ChatTurn, type ReelLooks, type ReelState } from '@/lib/reel/chat';
import styles from './editor.module.css';

export type ThreadItem =
    | { kind: 'user'; text: string }
    | { kind: 'reply'; text: string; headline?: string; choices: string[]; suggestions: string[]; changes: (Change & { undone: boolean })[]; skipped: string[]; problems: string[] }
    | { kind: 'error'; text: string; retry: boolean; upgrade?: boolean };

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
export function useAsk({ state, duration, profile, looks, onApply, onUndo }: {
    state: ReelState;
    duration: number;
    profile: ChatProfile;
    /** The kits and styles a look change may pick from. */
    looks?: ReelLooks;
    onApply: (next: ReelState, readChanged: boolean) => void;
    onUndo: (fn: (s: ReelState) => ReelState) => void;
}) {
    const [thread, setThread] = useState<Thread>([]);
    const [pending, setPending] = useState(false);
    const latest = useRef({ state, duration, profile, looks, thread, onApply });
    useEffect(() => { latest.current = { state, duration, profile, looks, thread, onApply }; });

    /** Asks with `t`; `again` resends the last message after a failure, in place of the failure. */
    const run = useCallback(async (t: string, again: boolean) => {
        const { state: s0, duration: dur, profile: p, looks: lk } = latest.current;
        const th = again ? latest.current.thread.slice(0, -1) : latest.current.thread;
        const turns = again ? turnsOf(th) : [...turnsOf(th), { role: 'user' as const, text: t }];
        setThread((xs) => (again ? xs.slice(0, -1) : [...xs, { kind: 'user', text: t }]));
        setPending(true);
        try {
            const res = await askReel(s0, turns, dur, p, lk);
            // Edits may have happened while it thought: apply the answer to the reel as it is now.
            const now = latest.current.state;
            const applied = res.ops ? applyReelOps(now, res.ops, latest.current.duration, latest.current.looks) : null;
            const good = applied && applied.problems.length === 0 && applied.changes.length > 0 ? applied : null;
            if (good) latest.current.onApply(good.next, good.changes.some((c) => c.title === 'Board' || c.title === 'Cards'));
            setThread((xs) => [...xs, {
                kind: 'reply',
                text: res.reply,
                headline: res.headline,
                choices: res.choices,
                suggestions: res.suggestions,
                changes: good ? good.changes.map((c) => ({ ...c, undone: false })) : [],
                skipped: applied?.skipped.length ? applied.skipped : res.skipped,
                problems: applied && !good ? applied.problems : res.problems,
            }]);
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
        const which = it.changes.map((c, i) => ({ c, i })).filter(({ c, i }) => !c.undone && (change === 'all' || change === i));
        if (!which.length) return;
        onUndo((s) => [...which].reverse().reduce((acc, { c }) => c.undo(acc), s));
        setThread((xs) => xs.map((x, k) => (k === item && x.kind === 'reply' ? { ...x, changes: x.changes.map((c, i) => (which.some((w) => w.i === i) ? { ...c, undone: true } : c)) } : x)));
    }, [onUndo]);

    return { thread, pending, send, retry, undoChange };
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
