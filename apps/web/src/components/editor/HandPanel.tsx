'use client';

// src/components/editor/HandPanel.tsx
//
// The Hand panel once the hand is in (Figma 231:360): the players with their
// cards, the board by street, the check callout while the read is unsure of a
// card ("Is the river the K♣?" → Yes, or the card picker), and the equity by
// street. Any card opens the picker, sure or not, so a wrong read is one click
// from right.

import { useSyncExternalStore } from 'react';
import { PlayingCard } from '@/components/ui/primitives';
import { Icon } from '@/components/ui/Icon';
import { STREETS, face, seats, streetAt, streetLabel } from '@/lib/reel/hand';
import type { CardCode, ReadResult, ReelStatus } from '@/lib/reel/types';
import type { Player } from './player';
import styles from './editor.module.css';

export interface CardTarget { where: 'near' | 'far' | 'board'; index: number }

const ORDINAL = ['first', 'second', 'third'];

/** "the river", "your second card", "Player 2’s first card". */
export function targetLabel(read: ReadResult, t: CardTarget): string {
    if (t.where === 'board') return t.index < 3 ? `the ${ORDINAL[t.index]} flop card` : t.index === 3 ? 'the turn' : 'the river';
    const ord = ORDINAL[t.index] ?? 'second';
    if (t.where === 'near') return read.hero ? `your ${ord} card` : `Player 1’s ${ord} card`;
    return read.hero ? `your opponent’s ${ord} card` : `Player 2’s ${ord} card`;
}

/** When the target shows in the clip: its street's reveal, or the moment the hand was shown. */
export function targetTime(read: ReadResult, t: CardTarget): number | null {
    if (t.where === 'board') return read.reveals[t.index < 3 ? 'flop' : t.index === 3 ? 'turn' : 'river']?.t ?? null;
    return read.shown[t.where]?.t ?? null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function HandPanel({ read, names, status, unsure, player, onPick, onConfirm }: {
    read: ReadResult;
    /** The seats' names from the Players tool (ReelDoc.players). */
    names?: string[];
    status: ReelStatus;
    unsure: { where: 'near' | 'far' | 'board'; index: number; guess: string | null }[];
    player: Player;
    onPick: (t: CardTarget) => void;
    onConfirm: (t: CardTarget, card: CardCode | null) => void;
}) {
    const list = seats(read, names);
    const told = read.flags.includes('told');
    const check = unsure[0] ?? null;
    const isUnsure = (where: CardTarget['where'], index: number) => unsure.some((u) => u.where === where && u.index === index);
    const pre = read.equity?.streets.find((s) => s.street === 'preflop');

    return (
        <div className={styles.panel}>
            <div className={styles.panelHead}>
                <span className="overline">Hand</span>
                <div className="row gap-8">
                    <h2 className={`h-3 grow ${styles.panelTitle}`}>{told ? 'From what you told us' : 'Read from your clip'}</h2>
                    {status === 'needs_check' && check
                        ? <span className="badge amber"><Icon name="alert" />Check {unsure.length === 1 ? '1 card' : `${unsure.length} cards`}</span>
                        : <span className="badge positive"><Icon name="check" />{told ? 'Told' : 'Read'}</span>}
                </div>
                <span className={`num ${styles.panelSub}`}>{list.length} players · {read.board.filter(Boolean).length} board cards</span>
            </div>

            <section className={styles.section} data-tour="cards">
                <h3 className={styles.sectionTitle}>Players</h3>
                {list.map((seat, i) => {
                    const where = i === 0 ? 'near' : i === 1 ? 'far' : null;
                    const pct = i === 0 ? pre?.near : i === 1 ? pre?.far : pre?.others[i - 2];
                    const hand = i === 0 ? read.equity?.nearHand : i === 1 ? read.equity?.farHand : undefined;
                    return (
                        <div key={i} className={styles.seat}>
                            <div className="row gap-4">
                                {seat.cards.slice(0, 2).map((c, k) => (
                                    <button
                                        key={k} type="button" className={styles.cardBtn} data-unsure={(where && isUnsure(where, k)) || undefined}
                                        disabled={!where} onClick={() => where && onPick({ where, index: k })}
                                        aria-label={where ? `Change ${targetLabel(read, { where, index: k })}` : undefined}
                                    >
                                        <PlayingCard card={c} />
                                    </button>
                                ))}
                            </div>
                            <div className="grow stack">
                                <span className={styles.seatName}>{seat.label}</span>
                                {hand ? <span className={`num ${styles.seatSub}`}>{hand}</span> : null}
                            </div>
                            {pct != null ? <span className={`num ${styles.seatPct}`} data-hero={i === 0 && read.hero ? true : undefined}>{pct}%</span> : null}
                        </div>
                    );
                })}
            </section>

            <section className={styles.section} data-tour="cards">
                <h3 className={styles.sectionTitle}>Board</h3>
                <div className={styles.board}>
                    {[{ label: 'Flop', idx: [0, 1, 2] }, { label: 'Turn', idx: [3] }, { label: 'River', idx: [4] }].map((g) => (
                        <div key={g.label} className="stack gap-6">
                            <span className="overline muted">{g.label}</span>
                            <div className="row gap-4">
                                {g.idx.map((i) => (
                                    <button
                                        key={i} type="button" className={styles.cardBtn} data-unsure={isUnsure('board', i) || undefined}
                                        onClick={() => onPick({ where: 'board', index: i })} aria-label={`Change ${targetLabel(read, { where: 'board', index: i })}`}
                                    >
                                        <PlayingCard card={face(read.board[i])} size="l" className={read.board[i] ? '' : styles.emptyCard} />
                                    </button>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            {check ? (
                <div className={styles.callout}>
                    <p>
                        {check.guess
                            ? <>Is {targetLabel(read, check)} the <b>{check.guess}</b>? The read wasn’t sure of it.</>
                            : <>{cap(targetLabel(read, check))} wasn’t clear in the clip. Which card is it?</>}
                    </p>
                    <div className="row gap-8">
                        {check.guess ? (
                            <button type="button" className="btn btn-primary btn-s" onClick={() => onConfirm(check, read[check.where][check.index])}>Yes, {check.guess}</button>
                        ) : null}
                        <button type="button" className="btn btn-secondary btn-s" onClick={() => onPick(check)}>Pick the card</button>
                    </div>
                </div>
            ) : null}

            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Equity by street</h3>
                {read.equity ? <EquityTable read={read} player={player} /> : <p className="body-s">Equity shows once both hands and the board are known.</p>}
            </section>
        </div>
    );
}

function EquityTable({ read, player }: { read: ReadResult; player: Player }) {
    const now = useStreet(read, player);
    return (
        <div className={styles.equity}>
            {STREETS.map((st) => {
                const e = read.equity?.streets.find((s) => s.street === st);
                if (!e) return null;
                return (
                    <button key={st} type="button" className={styles.equityRow} aria-current={now === st} onClick={() => player.seek(st === 'preflop' ? 0 : (read.reveals[st]?.t ?? 0) + 0.05)}>
                        <span className="grow">{streetLabel(st)}</span>
                        <span className={`num ${styles.eqNear}`}>{e.near}%</span>
                        <span className={`num ${styles.eqFar}`}>{e.far}%</span>
                    </button>
                );
            })}
        </div>
    );
}

/** The street at the playhead, re-rendering only when it changes. */
function useStreet(read: ReadResult, player: Player) {
    return useSyncExternalStore(player.subscribe, () => streetAt(read, player.t), () => read.startStreet);
}
