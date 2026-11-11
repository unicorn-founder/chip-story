'use client';

// src/components/editor/TellHand.tsx
//
// "Tell us the hand" (Figma 247:1981): when the read failed, the player says
// what happened and the hand chat (backend hand/chat, no reel in the summary)
// fills in the seats, the cards and the board. Once both hands and the board
// are known, "Make the reel" builds a read from it (lib/reel/chat.ts
// readFromSketch: every card sure, equity worked out here, the streets spread
// over the clip) and the editor carries on as if the read had worked.
// A read the Free plan had no more of says so with Go Pro, and the chat still
// works (within Free's Ask messages).

import { useEffect, useRef, useState } from 'react';
import { BackendCallError, isUpgradeMessage } from '@/lib/backend';
import { Icon } from '@/components/ui/Icon';
import { UpgradeNote } from '@/components/ui/Upgrade';
import { PlayingCard } from '@/components/ui/primitives';
import { face } from '@/lib/reel/hand';
import { EMPTY_SKETCH, askHand, readFromSketch, sketchReady, type ChatTurn, type HandSketch } from '@/lib/reel/chat';
import type { ReadResult } from '@/lib/reel/types';
import styles from './editor.module.css';

type Item =
    | { kind: 'user'; text: string }
    | { kind: 'reply'; text: string; headline?: string; choices: string[]; sketch: HandSketch | null; problems: string[] }
    | { kind: 'error'; text: string; upgrade?: boolean };

export function TellHand({ duration, readError, note, onDone }: { duration: number; readError: string | null; note: string; onDone: (r: ReadResult) => void }) {
    const [sketch, setSketch] = useState<HandSketch>(EMPTY_SKETCH);
    const [turns, setTurns] = useState<ChatTurn[]>([]);
    const [items, setItems] = useState<Item[]>([]);
    const [input, setInput] = useState(note);
    const [pending, setPending] = useState(false);
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const end = useRef<HTMLDivElement>(null);

    useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [items, pending]);

    const send = async (text: string) => {
        const t = text.trim();
        if (!t || pending) return;
        const next = [...turns, { role: 'user' as const, text: t }];
        setTurns(next);
        setItems((xs) => [...xs, { kind: 'user', text: t }]);
        setInput('');
        setSuggestions([]);
        setPending(true);
        try {
            const res = await askHand(sketch, next, duration);
            if (res.next) setSketch(res.next);
            setTurns((ts) => [...ts, { role: 'assistant', text: res.reply }]);
            setItems((xs) => [...xs, { kind: 'reply', text: res.reply, headline: res.headline, choices: res.choices, sketch: res.next, problems: res.next ? [] : res.problems }]);
            setSuggestions(res.suggestions);
        } catch (e) {
            setItems((xs) => [...xs, { kind: 'error', text: e instanceof BackendCallError ? e.message : 'Couldn’t reach the chat. Try again.', upgrade: e instanceof BackendCallError && e.upgrade }]);
        } finally {
            setPending(false);
        }
    };

    const ready = sketchReady(sketch);

    return (
        <div className={`${styles.panel} ${styles.chatPanel}`}>
            <div className={styles.panelHead}>
                <span className="overline">Hand</span>
                <h2 className={`h-3 ${styles.panelTitle}`}>Tell us the hand</h2>
            </div>
            {isUpgradeMessage(readError) ? (
                <UpgradeNote role="status"><b>The cards weren’t read.</b> {readError} Or tell us the hand below.</UpgradeNote>
            ) : (
                <div className={styles.failBox} role="status">
                    <Icon name="alert-circle" />
                    <div className="stack">
                        <b>We couldn’t read the cards</b>
                        <span>{readError || 'Tell us who had what and the board, and we’ll build the reel from that.'}</span>
                    </div>
                </div>
            )}
            <div className={styles.thread}>
                {!items.length ? (
                    <p className="body-s">For example: “I had A♥ K♥ on the button, the big blind had queens. Board 9♥ 4♥ 2♣ J♠ K♣.”</p>
                ) : null}
                {items.map((it, i) => {
                    if (it.kind === 'user') return <div key={i} className={styles.msgUser}>{it.text}</div>;
                    if (it.kind === 'error') return it.upgrade ? <UpgradeNote key={i} role="alert">{it.text}</UpgradeNote> : <div key={i} className={styles.msgError}><Icon name="alert-circle" />{it.text}</div>;
                    return (
                        <div key={i} className="stack gap-8">
                            {it.sketch ? <SketchCard sketch={it.sketch} /> : null}
                            <div className={styles.msgBot}>
                                <span className={styles.botMark}><Icon name="sparkles" /></span>
                                <div className={styles.msgBotBody}>
                                    {it.headline ? <b>{it.headline}. </b> : null}{it.text}
                                    {it.problems.length ? <span className={styles.msgNote}>Nothing changed: {it.problems.join(' ')}</span> : null}
                                </div>
                            </div>
                            {it.choices.length && i === items.length - 1 ? (
                                <div className={styles.choices}>
                                    {it.choices.map((c) => <button key={c} type="button" className={styles.choice} onClick={() => void send(c)} disabled={pending}>{c}</button>)}
                                </div>
                            ) : null}
                        </div>
                    );
                })}
                {pending ? <div className={styles.typing}><span className="spinner" />Reading what you wrote…</div> : null}
                <div ref={end} />
            </div>
            {ready ? (
                <div className={styles.readyBox}>
                    <span className="grow">Both hands and the board are in.</span>
                    <button type="button" className="btn btn-primary btn-s" onClick={() => onDone(readFromSketch(sketch, duration))}>Make the reel</button>
                </div>
            ) : null}
            <form className={styles.chatInput} onSubmit={(e) => { e.preventDefault(); void send(input); }}>
                <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={items.length ? 'Answer, or add more…' : 'Who had what, and the board'} aria-label="Tell us the hand" disabled={pending} />
                <button type="submit" className="icon-btn filled round" aria-label="Send" disabled={pending || !input.trim()}><Icon name="arrow-up" /></button>
            </form>
            {suggestions.length ? (
                <div className={styles.suggestions}>
                    {suggestions.map((s) => <button key={s} type="button" onClick={() => setInput(s)}>{s}</button>)}
                </div>
            ) : null}
        </div>
    );
}

function SketchCard({ sketch }: { sketch: HandSketch }) {
    if (!sketch.players.length && !sketch.board.some(Boolean)) return null;
    return (
        <div className={styles.sketch}>
            {sketch.players.map((p, i) => (
                <div key={i} className="row gap-8">
                    <div className="row gap-4">{p.cards.slice(0, 2).map((c, k) => <PlayingCard key={k} card={p.unknown ? null : face(c)} />)}</div>
                    <span className="grow" style={{ fontWeight: 600, fontSize: 13 }}>{p.me ? 'You' : p.name}</span>
                    <span className="num text-3" style={{ fontSize: 12 }}>{p.unknown ? 'mucked' : p.stack ? p.stack.toLocaleString('en-US') : ''}</span>
                </div>
            ))}
            {sketch.board.some(Boolean) ? (
                <div className="row gap-4">{sketch.board.slice(0, 5).map((c, k) => <PlayingCard key={k} card={face(c)} className={c ? '' : styles.emptyCard} />)}</div>
            ) : null}
        </div>
    );
}
