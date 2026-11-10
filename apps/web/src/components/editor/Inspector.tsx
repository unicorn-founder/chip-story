'use client';

// src/components/editor/Inspector.tsx
//
// The right column (Figma 231:360): the selected layer's settings. A text gets
// its words, hook ideas from the hand (lib/reel/hand.ts hookIdeas) with Use,
// size, colour, animation and its in and out times; an action who did what;
// a picture its size; a plate, runout or stamp its timing. Anything moved on
// the reel can be put back in its place. Typing in a text box or dragging a
// slider is one undo step, however long it takes.

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { clockTenths } from '@/lib/reel/hand';
import { DEFAULT_TEXT_SIZE } from '@/lib/reel/render';
import type { ReelLayer } from '@/lib/reel/types';
import type { EditorProfile } from './Editor';
import { MOVES, takesAmount } from './HandTools';
import styles from './editor.module.css';

const TEXT_LIMIT = 60;
const ANIMATIONS: { id: NonNullable<ReelLayer['animation']>; label: string }[] = [
    { id: 'pop', label: 'Pop' }, { id: 'fade', label: 'Fade' }, { id: 'type', label: 'Type on' }, { id: 'slide', label: 'Slide' },
];
const KIND_NAME: Record<ReelLayer['kind'], string> = { text: 'Text', players: 'Player plates', runout: 'Runout', stamp: 'Stamp', action: 'Action', image: 'Picture' };
const KIND_WORD: Record<ReelLayer['kind'], string> = { text: 'text', players: 'overlay', runout: 'overlay', stamp: 'stamp', action: 'action', image: 'picture' };
/** Each kind's animation when it has none of its own (lib/reel/render.ts). */
const DEFAULT_ANIMATION: Partial<Record<ReelLayer['kind'], ReelLayer['animation']>> = { text: 'pop', stamp: 'pop', action: 'pop', image: 'fade' };

export function Inspector({ layer, isHook, ideas, clip, mode, profile, names, onChange, onBegin, onEnd, onDuplicate, onDelete, onUseIdea }: {
    layer: ReelLayer | null;
    isHook: boolean;
    ideas: string[];
    clip: number;
    mode: 'reading' | 'failed' | 'edit';
    profile: EditorProfile;
    /** The seats' names, for an action. */
    names: string[];
    onChange: (patch: Partial<ReelLayer>) => void;
    onBegin: () => void;
    onEnd: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
    onUseIdea: (text: string) => void;
}) {
    if (mode !== 'edit') {
        return (
            <div className={styles.emptyRight}>
                <span className="tile"><Icon name="sparkles" /></span>
                <b>Hook ideas are on the way</b>
                <p>Once the cards are in we suggest hooks and lay out the reel. Select anything to edit it.</p>
            </div>
        );
    }

    const ideaList = (
        <section className={styles.section}>
            <div className="row gap-8">
                <h3 className={`${styles.sectionTitle} ${styles.ideasTitle} grow`}><Icon name="sparkles" />Ideas from your clip</h3>
            </div>
            {ideas.map((idea) => (
                <div key={idea} className={styles.idea}>
                    <span className="grow">{idea}</span>
                    <button type="button" className="link" onClick={() => onUseIdea(idea)}>Use</button>
                </div>
            ))}
        </section>
    );

    if (!layer) {
        return (
            <div className={styles.panel}>
                <div className={styles.panelHead}>
                    <span className="overline muted">Nothing selected</span>
                    <p className="body-s">Select anything on the reel or a bar on the timeline to edit it, or drag it on the reel to move it. A hook below goes on your opening text.</p>
                </div>
                {ideaList}
            </div>
        );
    }

    const isText = layer.kind === 'text';
    const hasWords = isText || layer.kind === 'stamp';
    const swatches = [...new Set([profile.primary, '#FFFFFF', '#11142A', profile.secondary, '#16A34A'].map((c) => c.toUpperCase()))];
    const color = (layer.color ?? profile.primary).toUpperCase();
    const size = layer.size ?? DEFAULT_TEXT_SIZE;
    const moved = layer.x != null || layer.y != null;
    const animations = DEFAULT_ANIMATION[layer.kind] ? ANIMATIONS.filter((a) => isText || a.id !== 'type') : [];

    return (
        <div className={styles.panel}>
            <div className={styles.panelHead}>
                <div className="row gap-8">
                    <span className="overline grow">Selected · {KIND_WORD[layer.kind]}</span>
                    <button type="button" className="icon-btn" aria-label="Duplicate" onClick={onDuplicate}><Icon name="copy" /></button>
                    <button type="button" className="icon-btn" aria-label="Delete" onClick={onDelete}><Icon name="trash" /></button>
                </div>
                <h2 className={`h-3 ${styles.panelTitle}`}>{isHook ? 'Hook' : KIND_NAME[layer.kind]}</h2>
            </div>

            {hasWords ? (
                <div className={styles.textBox}>
                    <textarea
                        value={layer.text ?? ''}
                        maxLength={layer.kind === 'stamp' ? 16 : TEXT_LIMIT}
                        rows={2}
                        aria-label="Text"
                        onFocus={onBegin}
                        onBlur={onEnd}
                        onChange={(e) => onChange({ text: e.target.value.replace(/\n/g, ' ') })}
                    />
                    <span className="num">{(layer.text ?? '').length} / {layer.kind === 'stamp' ? 16 : TEXT_LIMIT}</span>
                </div>
            ) : layer.kind === 'players' || layer.kind === 'runout' ? (
                <p className="body-s">{layer.kind === 'players' ? 'Both hands with their equity on each street; the winner lights up once the river is out. Name the players under Players.' : 'The board, each card turning over as its street is dealt.'}</p>
            ) : null}

            {isText ? ideaList : null}

            {layer.kind === 'action' ? (
                <section className={styles.section}>
                    <h3 className={styles.sectionTitle}>Who did what</h3>
                    <div className={styles.chips}>
                        {names.map((n, i) => <button key={i} type="button" className="pill" aria-pressed={(layer.seat ?? 0) === i} onClick={() => onChange({ seat: i })}>{n}</button>)}
                    </div>
                    <div className={styles.chips}>
                        {MOVES.map((m) => <button key={m.id} type="button" className="pill" aria-pressed={(layer.move ?? 'bet') === m.id} onClick={() => onChange({ move: m.id })}>{m.label}</button>)}
                    </div>
                    {takesAmount(layer.move ?? 'bet') ? (
                        <label className="field">
                            <span className="label">Amount</span>
                            <input
                                className="input" value={layer.amount ?? ''} maxLength={12} placeholder="1,600" inputMode="decimal"
                                onFocus={onBegin} onBlur={onEnd} onChange={(e) => onChange({ amount: e.target.value || undefined })}
                            />
                        </label>
                    ) : null}
                </section>
            ) : null}

            {layer.kind === 'image' ? (
                <section className={styles.section}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- the creator's own upload */}
                    {layer.src ? <img src={layer.src} alt="" className={styles.inspectThumb} /> : null}
                    <div className={styles.inspectRow}>
                        <span className={styles.inspectLabel}>Size</span>
                        <input
                            type="range" min={10} max={100} step={1} value={Math.round((layer.width ?? 0.4) * 100)} className={styles.range}
                            onPointerDown={onBegin} onPointerUp={onEnd} onKeyDown={onBegin} onKeyUp={onEnd}
                            onChange={(e) => onChange({ width: Number(e.target.value) / 100 })} aria-label="Picture size"
                        />
                        <span className={`num ${styles.inspectValue}`}>{Math.round((layer.width ?? 0.4) * 100)}%</span>
                    </div>
                </section>
            ) : null}

            {isText ? (
                <section className={styles.section}>
                    <h3 className={styles.sectionTitle}>Style</h3>
                    <div className={styles.fontField}>Schibsted Grotesk · Bold</div>
                    <div className={styles.inspectRow}>
                        <span className={styles.inspectLabel}>Size</span>
                        <input
                            type="range" min={36} max={96} step={2} value={size} className={styles.range}
                            onPointerDown={onBegin} onPointerUp={onEnd} onKeyDown={onBegin} onKeyUp={onEnd}
                            onChange={(e) => onChange({ size: Number(e.target.value) })} aria-label="Text size"
                        />
                        <span className={`num ${styles.inspectValue}`}>{size}</span>
                    </div>
                    <div className={styles.inspectRow}>
                        <span className={styles.inspectLabel}>Colour</span>
                        <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                            {swatches.map((c) => (
                                <button
                                    key={c} type="button" className={styles.swatchBtn} aria-pressed={color === c} aria-label={`Colour ${c}`}
                                    style={{ background: c }} onClick={() => onChange({ color: c === profile.primary.toUpperCase() ? undefined : c })}
                                />
                            ))}
                        </div>
                    </div>
                </section>
            ) : null}

            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Position</h3>
                <div className="row gap-8">
                    <span className="body-s grow">{moved ? 'Moved on the reel' : 'In its usual place · drag it on the reel to move it'}</span>
                    {moved ? <button type="button" className="btn btn-secondary btn-s" onClick={() => onChange({ x: undefined, y: undefined })}>Reset</button> : null}
                </div>
            </section>

            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Timing</h3>
                <div className="row gap-8">
                    <TimeField label="In" value={layer.from} onCommit={(v) => onChange({ from: Math.max(0, Math.min(v, layer.until - 0.3)) })} />
                    <TimeField label="Out" value={layer.until} onCommit={(v) => onChange({ until: Math.min(clip, Math.max(v, layer.from + 0.3)) })} />
                </div>
                {animations.length ? (
                    <div className={styles.chips}>
                        {animations.map((a) => (
                            <button key={a.id} type="button" className={styles.animPill} aria-pressed={(layer.animation ?? DEFAULT_ANIMATION[layer.kind]) === a.id} onClick={() => onChange({ animation: a.id })}>{a.label}</button>
                        ))}
                    </div>
                ) : null}
            </section>
        </div>
    );
}

/** "0:02.4", "2.4" or "1:05" → seconds; null when it isn't a time. */
function parseTime(s: string): number | null {
    const m = /^\s*(?:(\d+):)?(\d+(?:\.\d*)?)\s*$/.exec(s);
    if (!m) return null;
    return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
}

function TimeField({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
    const [text, setText] = useState<string | null>(null);
    const commit = () => {
        if (text == null) return;
        const v = parseTime(text);
        if (v != null) onCommit(Math.round(v * 10) / 10);
        setText(null);
    };
    return (
        <label className={styles.timeField}>
            <span>{label}</span>
            <input
                className="num"
                value={text ?? clockTenths(value)}
                onChange={(e) => setText(e.target.value)}
                onFocus={(e) => e.target.select()}
                onBlur={commit}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setText(null); }}
                aria-label={`${label} time`}
            />
        </label>
    );
}
