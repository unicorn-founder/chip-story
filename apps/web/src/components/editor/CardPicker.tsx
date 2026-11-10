'use client';

// src/components/editor/CardPicker.tsx
//
// "Which card is the river?" (Figma "Check a card", 246:2152): all 52 cards by
// suit, the ones already in the hand greyed out, the read's best guess picked
// to start with, next to the clip's frame where the card shows. Use sets the
// card and marks it sure; "Can't tell" leaves it face down. Either way the
// editor works the equity out again and saves.

import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { clock, clockTenths, face } from '@/lib/reel/hand';
import { canonical } from '@/lib/reel/equity';
import type { CardCode, ReadResult } from '@/lib/reel/types';
import { drawCover, drawPlaceholder, grabStills } from './frames';
import { targetLabel, targetTime, type CardTarget } from './HandPanel';
import styles from './editor.module.css';

const SUITS = ['s', 'h', 'd', 'c'] as const;
const RANKS = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];

export function CardPicker({ target, read, clipUrl, onClose, onUse }: {
    target: CardTarget | null;
    read: ReadResult | null;
    clipUrl: string | null;
    onClose: () => void;
    onUse: (card: CardCode | null) => void;
}) {
    return (
        <Dialog open={!!target && !!read} onClose={onClose} width={820} label="Pick the card">
            {target && read ? <Picker key={`${target.where}-${target.index}`} target={target} read={read} clipUrl={clipUrl} onClose={onClose} onUse={onUse} /> : null}
        </Dialog>
    );
}

function Picker({ target, read, clipUrl, onClose, onUse }: { target: CardTarget; read: ReadResult; clipUrl: string | null; onClose: () => void; onUse: (card: CardCode | null) => void }) {
    const guess = canonical(read[target.where][target.index]);
    const [pick, setPick] = useState<CardCode | null>(guess);
    const label = targetLabel(read, target);
    const at = targetTime(read, target);
    const used = new Set(
        [
            ...read.near.map((c, i) => (target.where === 'near' && i === target.index ? null : c)),
            ...read.far.map((c, i) => (target.where === 'far' && i === target.index ? null : c)),
            ...read.board.map((c, i) => (target.where === 'board' && i === target.index ? null : c)),
            ...read.others.flatMap((o) => o.cards),
        ].map(canonical).filter(Boolean),
    );
    const unsure = !read.sure[target.where][target.index];
    const short = target.where === 'board' ? label.replace(/^the /, '') : 'hole card';

    return (
        <>
            <div className="dialog-head">
                <div className="grow stack gap-4">
                    <span className={`overline ${styles.amberOverline}`}>{short}{at != null ? ` · ${clock(at)}` : ''}</span>
                    <h2 className="h-2">Which card is {label}?</h2>
                    <span className="body-s">{unsure ? 'The read wasn’t sure of it. ' : ''}Cards already in the hand are greyed out.</span>
                </div>
                <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
            </div>
            <div className={styles.pickerBody}>
                <ClipFrame src={clipUrl} t={at} />
                <div className="stack gap-12">
                    <div className={styles.deck} role="listbox" aria-label="Cards">
                        {SUITS.map((s) => RANKS.map((r) => {
                            const c = r + s;
                            const taken = used.has(c);
                            const f = face(c)!;
                            return (
                                <button
                                    key={c} type="button" role="option" aria-selected={pick === c} disabled={taken}
                                    className={styles.deckCard} data-red={s === 'h' || s === 'd' || undefined} data-guess={c === guess || undefined}
                                    onClick={() => setPick(c)} aria-label={`${r === 'T' ? '10' : r} of ${f.slice(-1)}`}
                                >
                                    <span>{r === 'T' ? '10' : r}</span>
                                    <span>{f.slice(-1)}{'︎'}</span>
                                </button>
                            );
                        }))}
                    </div>
                    {guess ? <span className={styles.guessLine}><Icon name="sparkles" />Our best guess is the {face(guess)}.</span> : <span className={styles.guessLine}><Icon name="info" />The read couldn’t make this one out.</span>}
                </div>
            </div>
            <div className="dialog-foot">
                <span className="body-s grow">Changing it updates the equity and the runout.</span>
                <button type="button" className="btn btn-secondary" onClick={() => onUse(null)}>Can’t tell — leave it face down</button>
                <button type="button" className="btn btn-primary" disabled={!pick} onClick={() => onUse(pick)}>Use {pick ? face(pick) : 'card'}</button>
            </div>
        </>
    );
}

/** The clip at `t`, where the card shows. */
function ClipFrame({ src, t }: { src: string | null; t: number | null }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const c = canvas.current;
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return;
        drawPlaceholder(ctx, 0, 0, c.width, c.height, 0.5);
        if (!src || t == null) return;
        let cancelled = false;
        grabStills(src, [t], 400, 600, (s) => { if (!cancelled) drawCover(ctx, s.canvas, s.canvas.width, s.canvas.height, 0, 0, c.width, c.height); }, () => cancelled).catch(() => {});
        return () => { cancelled = true; };
    }, [src, t]);
    return (
        <div className={styles.pickerFrame}>
            <canvas ref={canvas} width={400} height={600} aria-hidden />
            {t != null ? <span className="num">{clockTenths(t)} in the clip</span> : null}
        </div>
    );
}
