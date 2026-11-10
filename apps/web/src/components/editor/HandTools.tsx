'use client';

// src/components/editor/HandTools.tsx
//
// The rail's Action and Players panels. Action puts who did what on the reel
// — "You bet 1,600", "Opponent calls" — as pills that pop up at the playhead
// (lib/reel/render.ts drawAction), the phone's betting step made into layers.
// Players names the seats; the names go on the plates, in the Hand panel and
// in every action (ReelDoc.players).

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { PlayingCard } from '@/components/ui/primitives';
import { actionLabel, clockTenths, layerId, seats, streetAt, streetLabel } from '@/lib/reel/hand';
import type { ActionMove, ReadResult, ReelDoc, ReelLayer } from '@/lib/reel/types';
import type { Player } from './player';
import styles from './editor.module.css';

export const MOVES: { id: ActionMove; label: string }[] = [
    { id: 'check', label: 'Check' }, { id: 'bet', label: 'Bet' }, { id: 'call', label: 'Call' },
    { id: 'raise', label: 'Raise' }, { id: 'all-in', label: 'All in' }, { id: 'fold', label: 'Fold' },
];

/** Moves that say how much. */
export const takesAmount = (m: ActionMove) => m !== 'check' && m !== 'fold';

const round1 = (v: number) => Math.round(v * 10) / 10;

function Head({ overline, title, sub }: { overline: string; title: string; sub: string }) {
    return (
        <div className={styles.panelHead}>
            <span className="overline">{overline}</span>
            <h2 className={`h-3 ${styles.panelTitle}`}>{title}</h2>
            <span className="body-s">{sub}</span>
        </div>
    );
}

function NeedsHand({ what }: { what: string }) {
    return (
        <div className={`card ${styles.infoCard}`}>
            <span className="tile accent"><Icon name="spade" /></span>
            <b>{what} once the hand is in</b>
            <p>They’re worked out from the players the read finds. Finish the Hand step first.</p>
        </div>
    );
}

export function ActionPanel({ read, doc, player, clip, selected, disabled, onDoc, onSelect }: {
    read: ReadResult | null;
    doc: ReelDoc;
    player: Player;
    clip: number;
    selected: string | null;
    disabled: boolean;
    onDoc: (fn: (d: ReelDoc) => ReelDoc) => void;
    onSelect: (id: string | null) => void;
}) {
    const [seat, setSeat] = useState(0);
    const [move, setMove] = useState<ActionMove>('bet');
    const [amount, setAmount] = useState('');
    if (!read) {
        return (
            <div className={styles.panel}>
                <Head overline="Action" title="Who did what" sub="Bets, calls and folds pop up on the reel as they happen." />
                <NeedsHand what="Actions come" />
            </div>
        );
    }
    const names = seats(read, doc.players).map((s) => s.label);
    const actions = doc.layers.filter((l) => l.kind === 'action').sort((a, b) => a.from - b.from);
    const chosen = Math.min(seat, names.length - 1);

    const add = () => {
        const t = Math.min(round1(player.t), Math.max(0, clip - 0.5));
        const layer: ReelLayer = {
            id: layerId(), kind: 'action', seat: chosen, move,
            amount: takesAmount(move) && amount.trim() ? amount.trim().slice(0, 12) : undefined,
            from: t, until: round1(Math.min(clip, t + 1.8)), animation: 'pop',
        };
        onDoc((d) => ({ ...d, layers: [...d.layers, layer] }));
        onSelect(layer.id);
        // The next to act is usually the other player.
        setSeat((chosen + 1) % names.length);
        setAmount('');
    };

    return (
        <div className={styles.panel}>
            <Head overline="Action" title="Who did what" sub="Bets, calls and folds pop up under the plates as they happen. Each one starts at the playhead; drag it on the reel to move it." />
            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Player</h3>
                <div className={styles.chips}>
                    {names.map((n, i) => <button key={i} type="button" className="pill" aria-pressed={chosen === i} onClick={() => setSeat(i)} disabled={disabled}>{n}</button>)}
                </div>
            </section>
            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Action</h3>
                <div className={styles.chips}>
                    {MOVES.map((m) => <button key={m.id} type="button" className="pill" aria-pressed={move === m.id} onClick={() => setMove(m.id)} disabled={disabled}>{m.label}</button>)}
                </div>
                {takesAmount(move) ? (
                    <label className="field">
                        <span className="label">Amount <span className="text-3">· optional</span></span>
                        <input className="input" value={amount} maxLength={12} placeholder="1,600" inputMode="decimal" onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} disabled={disabled} />
                    </label>
                ) : null}
            </section>
            <div className={styles.addRow}>
                <span className="body-s grow">“{actionLabel({ seat: chosen, move, amount }, names)}”</span>
                <button type="button" className="btn btn-primary btn-s" onClick={add} disabled={disabled}><Icon name="plus" />Add at playhead</button>
            </div>
            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>On the reel</h3>
                <div className={styles.list}>
                    {actions.length ? actions.map((l) => (
                        <button key={l.id} type="button" className={styles.listRow} aria-pressed={selected === l.id} onClick={() => { onSelect(l.id); player.seek(l.from); }}>
                            <Icon name="zap" />
                            <span className="grow">{actionLabel(l, names)}</span>
                            <span className="badge">{streetLabel(streetAt(read, l.from))}</span>
                            <span className="num text-3">{clockTenths(l.from)}</span>
                        </button>
                    )) : <p className="body-s">No actions yet. Play to where someone bets, pick who and what, and add it.</p>}
                </div>
            </section>
        </div>
    );
}

export function PlayersPanel({ read, doc, disabled, onDoc, onBegin, onEnd }: {
    read: ReadResult | null;
    doc: ReelDoc;
    disabled: boolean;
    onDoc: (fn: (d: ReelDoc) => ReelDoc) => void;
    onBegin: () => void;
    onEnd: () => void;
}) {
    if (!read) {
        return (
            <div className={styles.panel}>
                <Head overline="Players" title="Who’s in the hand" sub="Name the players for the plates and the actions." />
                <NeedsHand what="Players show up" />
            </div>
        );
    }
    const list = seats(read, doc.players);
    const setName = (i: number, name: string) => onDoc((d) => {
        const names = list.map((_, k) => d.players?.[k] ?? '');
        names[i] = name.slice(0, 24);
        return { ...d, players: names.some((n) => n.trim()) ? names : undefined };
    });

    return (
        <div className={styles.panel}>
            <Head overline="Players" title="Who’s in the hand" sub="The names go on the plates, in the Hand panel and in every action. Leave one blank to keep the default." />
            <div className={styles.list}>
                {list.map((s, i) => (
                    <div key={i} className={styles.seat}>
                        <div className="row gap-4">
                            {s.cards.slice(0, 2).map((c, k) => <PlayingCard key={k} card={c} />)}
                        </div>
                        <input
                            className={`input ${styles.nameInput}`}
                            value={doc.players?.[i] ?? ''}
                            placeholder={s.fallback}
                            maxLength={24}
                            aria-label={`Name for ${s.fallback}`}
                            onFocus={onBegin}
                            onBlur={onEnd}
                            onChange={(e) => setName(i, e.target.value)}
                            disabled={disabled}
                        />
                    </div>
                ))}
            </div>
            <p className="body-s">{read.hero ? 'The first hand is yours, so it shows as “You” until you name it.' : 'The read couldn’t tell which hand is yours. Name it “You” if it is.'}</p>
        </div>
    );
}
