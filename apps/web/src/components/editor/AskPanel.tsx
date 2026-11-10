'use client';

// src/components/editor/AskPanel.tsx
//
// Ask (Figma 247:2541): ask for a change in words, from the top bar or here.
// The question goes to the backend's hand/chat with the reel in the summary
// (lib/reel/chat.ts askReel); the answer's operations are applied again to the
// reel as it is when the answer lands, each change listed with its own Undo.
// Questions come back with choices to tap; suggestions sit under the input.
// What the web can't do yet is said in the thread, never pretended. Running
// out of asks (429) shows the allowance message from BackendCallError.

import { useCallback, useEffect, useRef, useState } from 'react';
import { BackendCallError } from '@/lib/backend';
import { Icon } from '@/components/ui/Icon';
import { applyReelOps, askReel, type Change, type ChatProfile, type ChatTurn, type ReelState } from '@/lib/reel/chat';
import styles from './editor.module.css';

export type ThreadItem =
    | { kind: 'user'; text: string }
    | { kind: 'reply'; text: string; headline?: string; choices: string[]; suggestions: string[]; changes: (Change & { undone: boolean })[]; skipped: string[]; problems: string[] }
    | { kind: 'error'; text: string };

export type Thread = ThreadItem[];

function turnsOf(thread: Thread): ChatTurn[] {
    return thread.flatMap((it): ChatTurn[] => (it.kind === 'user' ? [{ role: 'user', text: it.text }] : it.kind === 'reply' ? [{ role: 'assistant', text: it.text }] : [])).slice(-29);
}

/**
 * The conversation and the way to add to it, owned by the editor so the top
 * bar's Ask bar and the panel's own input send into the same thread.
 */
export function useAsk({ state, duration, profile, onApply, onUndo }: {
    state: ReelState;
    duration: number;
    profile: ChatProfile;
    onApply: (next: ReelState, readChanged: boolean) => void;
    onUndo: (fn: (s: ReelState) => ReelState) => void;
}) {
    const [thread, setThread] = useState<Thread>([]);
    const [pending, setPending] = useState(false);
    const latest = useRef({ state, duration, profile, thread, onApply });
    useEffect(() => { latest.current = { state, duration, profile, thread, onApply }; });

    const send = useCallback(async (text: string) => {
        const t = text.trim();
        if (!t) return;
        const { state: s0, duration: dur, profile: p, thread: th } = latest.current;
        const turns = [...turnsOf(th), { role: 'user' as const, text: t }];
        setThread((xs) => [...xs, { kind: 'user', text: t }]);
        setPending(true);
        try {
            const res = await askReel(s0, turns, dur, p);
            // Edits may have happened while it thought: apply the answer to the reel as it is now.
            const now = latest.current.state;
            const applied = res.ops ? applyReelOps(now, res.ops, latest.current.duration) : null;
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
            setThread((xs) => [...xs, { kind: 'error', text: e instanceof BackendCallError ? e.message : 'Couldn’t reach Ask. Try again in a moment.' }]);
        } finally {
            setPending(false);
        }
    }, []);

    const undoChange = useCallback((item: number, change: number | 'all') => {
        const it = latest.current.thread[item];
        if (it?.kind !== 'reply') return;
        const which = it.changes.map((c, i) => ({ c, i })).filter(({ c, i }) => !c.undone && (change === 'all' || change === i));
        if (!which.length) return;
        onUndo((s) => [...which].reverse().reduce((acc, { c }) => c.undo(acc), s));
        setThread((xs) => xs.map((x, k) => (k === item && x.kind === 'reply' ? { ...x, changes: x.changes.map((c, i) => (which.some((w) => w.i === i) ? { ...c, undone: true } : c)) } : x)));
    }, [onUndo]);

    return { thread, pending, send, undoChange };
}

export type Ask = ReturnType<typeof useAsk>;

export function AskPanel({ ask, disabled, onClose }: { ask: Ask; disabled: boolean; onClose: () => void }) {
    const [input, setInput] = useState('');
    const end = useRef<HTMLDivElement>(null);
    const { thread, pending, send, undoChange } = ask;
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
                <button type="button" className="icon-btn" aria-label="Close Ask" onClick={onClose}><Icon name="x" /></button>
            </div>
            <div className={styles.thread}>
                {!thread.length ? <p className="body-s">Try “make the hook shorter”, “the river was the K♣” or “add a WIN stamp on the river”.</p> : null}
                {thread.map((it, i) => {
                    if (it.kind === 'user') return <div key={i} className={styles.msgUser}>{it.text}</div>;
                    if (it.kind === 'error') return <div key={i} className={styles.msgError}><Icon name="alert-circle" />{it.text}</div>;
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
                                    {it.choices.map((c) => <button key={c} type="button" className={styles.choice} disabled={pending || disabled} onClick={() => void send(c)}>{c}</button>)}
                                </div>
                            ) : null}
                        </div>
                    );
                })}
                {pending ? <div className={styles.typing}><span className="spinner" />Working on it…</div> : null}
                <div ref={end} />
            </div>
            <form className={styles.chatInput} onSubmit={(e) => { e.preventDefault(); if (!disabled && !pending) { void send(input); setInput(''); } }}>
                <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={disabled ? 'Ask waits until you’re back online' : 'Ask for a change…'} aria-label="Ask for a change" disabled={disabled} />
                <button type="submit" className="icon-btn filled round" aria-label="Send" disabled={disabled || pending || !input.trim()}><Icon name="arrow-up" /></button>
            </form>
            {suggestions.length ? (
                <div className={styles.suggestions}>
                    {suggestions.map((s) => <button key={s} type="button" onClick={() => setInput(s)}>{s}</button>)}
                </div>
            ) : null}
        </div>
    );
}
