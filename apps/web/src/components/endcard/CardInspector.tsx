'use client';

// src/components/endcard/CardInspector.tsx
//
// The end card editor's right column (Figma 272:5058 Inspector · Card element,
// 275:5215 button, 275:5620 music, 276:5437 the whole card): what's selected.
// A part of the card gets its animation (Comes in / Goes / Loops, as tiles
// with the Anim icons from 267:5056, its speed and start), its size and where
// it is; the handle, avatar and line say they come from Brand kit. An added
// text gets its words, colour and size; a picture its size. The music gets
// its volume and switches, a sound its volume and start, the background what
// it is and how it moves. With nothing selected it's the whole card: the call
// to action, the line under the handle and the colours, which are the brand's
// and save with it. Typing or dragging a slider is one undo step.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { Switch } from '@/components/ui/client';
import type { Kit } from '@/lib/data/profile';
import { ANIM_INS, ANIM_LOOPS, ANIM_NAME, staggered, type Anim, type CardElement, type EndCardDesign } from '@/lib/reel/end-card';
import { AnimIcon } from './AnimIcon';
import { BackgroundControls } from './LayoutPanel';
import { SliderRow } from './controls';
import {
    TEXT_COLOURS, animOf, extraLabel, extraOf, isExtra, isPart, isSound, pct, secs, setAnim, setExtra, setPlace, soundOf,
    type CardLook, type CardState, type Selection,
} from './model';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

type Edit = (fn: (s: CardState) => CardState) => void;
type AnimTab = 'in' | 'out' | 'loop';

/** The colours to start from (Figma 276:5437 → Colours), with the brand's own first. */
const SWATCHES = ['#5D3BE7', '#FFFFFF', '#11142A', '#F08C00', '#16A34A'];

export function CardInspector({ state, selected, names, kits, hasClip, focusText, onEdit, onBegin, onEnd, onSelect, onDuplicate, onDelete, onDescribe, onStyleTool }: {
    state: CardState;
    selected: Selection;
    names: Record<CardElement, string>;
    kits: Kit[];
    hasClip: boolean;
    /** Bumped by the stage toolbar's "Edit the words": the words' field takes the focus. */
    focusText: number;
    onEdit: Edit;
    onBegin: () => void;
    onEnd: () => void;
    onSelect: (s: Selection) => void;
    onDuplicate: () => void;
    onDelete: () => void;
    onDescribe: (text: string) => void;
    onStyleTool: () => void;
}) {
    const d = state.design;
    const design = (fn: (x: EndCardDesign) => EndCardDesign) => onEdit((s) => ({ ...s, design: fn(s.design) }));
    const look = (patch: Partial<CardLook>) => onEdit((s) => ({ ...s, look: { ...s.look, ...patch } }));
    const words = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
    useEffect(() => { if (focusText) words.current?.focus(); }, [focusText]);

    const extra = extraOf(d, selected);
    const sound = soundOf(d, selected);
    const head = (kind: string, title: string, actions: { duplicate?: boolean; remove?: boolean }) => (
        <div className={styles.inspectHead}>
            <div className="grow stack gap-4">
                <span className="overline">Selected · {kind}</span>
                <h2 className={`h-3 ${styles.inspectTitle}`}>{title}</h2>
            </div>
            {actions.duplicate ? <button type="button" className="icon-btn" aria-label="Duplicate" title="Duplicate" onClick={onDuplicate}><Icon name="copy" /></button> : null}
            {actions.remove ? <button type="button" className="icon-btn" aria-label="Delete" title="Delete" onClick={onDelete}><Icon name="trash" /></button> : null}
        </div>
    );

    // ── The whole card ───────────────────────────────────────────
    if (!selected) {
        return (
            <div className={editor.panel}>
                {head('Card', 'The whole card', {})}
                <p className={styles.brandNote}>These are your brand’s, so every reel ends on them.</p>
                <label className="field">
                    <span className="label">Call to action</span>
                    <input ref={words} className="input" value={state.look.cta} maxLength={60} placeholder="Follow for more poker" onFocus={onBegin} onBlur={onEnd} onChange={(e) => look({ cta: e.target.value })} />
                </label>
                <label className="field">
                    <span className="label">Line under the handle</span>
                    <input className="input" value={state.look.platforms} maxLength={60} placeholder="Twitch · YouTube" onFocus={onBegin} onBlur={onEnd} onChange={(e) => look({ platforms: e.target.value })} />
                </label>
                <section className={editor.section}>
                    <h3 className={editor.sectionTitle}>Colours</h3>
                    <Swatches label="Button" value={state.look.primary} onPick={(c) => look({ primary: c })} />
                    <Swatches label="Second" value={state.look.secondary} onPick={(c) => look({ secondary: c })} />
                </section>
            </div>
        );
    }

    // ── Background ───────────────────────────────────────────────
    if (selected === 'bg') {
        return (
            <div className={editor.panel}>
                {head('Background', 'Background', {})}
                <BackgroundControls state={state} kits={kits} hasClip={hasClip} onEdit={onEdit} onBegin={onBegin} onEnd={onEnd} onDescribe={onDescribe} onStyleTool={onStyleTool} />
            </div>
        );
    }

    // ── Music ────────────────────────────────────────────────────
    if (selected === 'music') {
        const m = d.music;
        if (!m) return <Gone onSelect={onSelect} />;
        const set = (patch: Partial<NonNullable<EndCardDesign['music']>>) => design((x) => (x.music ? { ...x, music: { ...x.music, ...patch } } : x));
        return (
            <div className={editor.panel}>
                {head('Music', m.name, { remove: true })}
                <SliderRow label="Volume" value={m.volume} min={0} max={1} step={0.05} format={pct} onBegin={onBegin} onEnd={onEnd} onChange={(v) => set({ volume: v })} />
                <div className={`${styles.switchList} divide`}>
                    <label className={styles.switchRow}>
                        <span className="grow stack"><b>Fade out</b><span>Over the last second of the card</span></span>
                        <Switch checked={m.fadeOut} onChange={(v) => set({ fadeOut: v })} label="Fade out" />
                    </label>
                    <label className={styles.switchRow}>
                        <span className="grow stack"><b>Starts on the beat</b><span>Lines the drop up with the avatar</span></span>
                        <Switch checked={!!m.onBeat} onChange={(v) => set({ onBeat: v })} label="Starts on the beat" />
                    </label>
                    <label className={styles.switchRow}>
                        <span className="grow stack"><b>Under the clip too</b><span>Starts 4 s before the card, quietly</span></span>
                        <Switch checked={!!m.underClip} onChange={(v) => set({ underClip: v })} label="Under the clip too" />
                    </label>
                </div>
                <span className={styles.panelSub}>The clip’s own sound fades under the music as the card comes in.</span>
            </div>
        );
    }

    // ── A sound ──────────────────────────────────────────────────
    if (isSound(selected)) {
        if (!sound) return <Gone onSelect={onSelect} />;
        const set = (patch: Partial<typeof sound>) => design((x) => ({ ...x, sounds: x.sounds.map((s) => (s.id === sound.id ? { ...s, ...patch } : s)) }));
        return (
            <div className={editor.panel}>
                {head('Sound', sound.name, { duplicate: true, remove: true })}
                <SliderRow label="Volume" value={sound.volume} min={0} max={1} step={0.05} format={pct} onBegin={onBegin} onEnd={onEnd} onChange={(v) => set({ volume: v })} />
                <SliderRow label="Starts" value={sound.at} min={0} max={Math.max(0.1, d.duration - 0.1)} step={0.05} format={secs} onBegin={onBegin} onEnd={onEnd} onChange={(v) => set({ at: v })} />
                <span className={styles.panelSub}>Or drag it on the timeline.</span>
            </div>
        );
    }

    // ── A part, or an added text or picture ──────────────────────
    const anim = animOf(d, selected);
    if (!anim || (isExtra(selected) && !extra)) return <Gone onSelect={onSelect} />;
    const part = isPart(selected) ? selected : null;
    const place = part ? d.places[part] : undefined;
    const moved = part ? !!place && (place.dx !== 0 || place.dy !== 0) : !!extra && (extra.x !== 0.5);
    const title = part ? names[part] : extraLabel(extra!);
    const kind = part ? 'Card element' : extra!.kind === 'text' ? 'Text' : extra!.kitPiece ? 'Sticker' : 'Picture';

    return (
        <div className={editor.panel}>
            {head(kind, title, { duplicate: !part, remove: true })}

            {part && part !== 'cta' ? (
                <p className={styles.brandNote}>
                    <span className="grow">Your handle, avatar and links come from Brand kit.</span>
                    <Link href="/brand" className="link">Edit</Link>
                </p>
            ) : null}
            {part === 'cta' ? (
                <label className="field">
                    <span className="label">Call to action</span>
                    <input ref={words} className="input" value={state.look.cta} maxLength={60} onFocus={onBegin} onBlur={onEnd} onChange={(e) => look({ cta: e.target.value })} />
                    <span className="hint">Your brand’s button, on every reel.</span>
                </label>
            ) : null}
            {extra?.kind === 'text' ? (
                <div className={editor.textBox}>
                    <textarea
                        ref={words} value={extra.text ?? ''} maxLength={80} rows={2} aria-label="Text"
                        onFocus={onBegin} onBlur={onEnd} onChange={(e) => design(setExtra(extra.id, { text: e.target.value.replace(/\n/g, ' ') }))}
                    />
                    <span className="num">{(extra.text ?? '').length} / 80</span>
                </div>
            ) : null}
            {/* eslint-disable-next-line @next/next/no-img-element -- the creator's own picture or a kit piece */}
            {extra?.kind === 'image' && extra.uri ? <img src={extra.uri} alt="" className={editor.inspectThumb} /> : null}

            <AnimationEditor key={selected} anim={anim} duration={d.duration} onBegin={onBegin} onEnd={onEnd}
                onChange={(patch) => design(setAnim(selected, patch))}
                onEverything={() => design((x) => staggered(x))} />

            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>Style</h3>
                {part ? (
                    <SliderRow label="Size" value={place?.scale ?? 1} min={0.4} max={3} step={0.05} format={pct} onBegin={onBegin} onEnd={onEnd}
                        onChange={(v) => design(setPlace(part, { scale: v }))} />
                ) : (
                    <SliderRow label="Size" value={extra!.scale} min={0.3} max={3} step={0.05} format={pct} onBegin={onBegin} onEnd={onEnd}
                        onChange={(v) => design(setExtra(extra!.id, { scale: Math.round(v * 100) / 100 }))} />
                )}
                {extra?.kind === 'text' ? (
                    <div className={styles.swatchRow}>
                        <span className={styles.sliderLabel}>Colour</span>
                        <div className={styles.swatches}>
                            {TEXT_COLOURS.map((c) => (
                                <button key={c} type="button" className={editor.swatchBtn} aria-pressed={(extra.color ?? '#FFFFFF').toUpperCase() === c} aria-label={`Colour ${c}`}
                                    style={{ background: c }} onClick={() => design(setExtra(extra.id, { color: c }))} />
                            ))}
                        </div>
                    </div>
                ) : null}
            </section>

            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>Position</h3>
                <div className="row gap-8">
                    <span className="body-s grow">{moved ? 'Moved on the card' : 'In its usual place · drag it on the card to move it'}</span>
                    {moved ? (
                        <button type="button" className="btn btn-secondary btn-s" onClick={() => design(part ? setPlace(part, { dx: 0, dy: 0 }) : setExtra(extra!.id, { x: 0.5 }))}>
                            {part ? 'Reset' : 'Centre'}
                        </button>
                    ) : null}
                </div>
            </section>
        </div>
    );
}

/** How a part comes in, goes and loops: tiles, then its speed and when it starts. */
function AnimationEditor({ anim, duration, onChange, onBegin, onEnd, onEverything }: {
    anim: Anim;
    duration: number;
    onChange: (patch: Partial<Anim>) => void;
    onBegin: () => void;
    onEnd: () => void;
    onEverything: () => void;
}) {
    const [tab, setTab] = useState<AnimTab>('in');
    const tiles = tab === 'in'
        ? ANIM_INS.map((a) => ({ id: a, on: anim.in === a, apply: () => onChange({ in: a }) }))
        : tab === 'out'
            ? (['none', 'fade'] as const).map((a) => ({ id: a, on: anim.out === a, apply: () => onChange({ out: a }) }))
            : ANIM_LOOPS.map((a) => ({ id: a, on: anim.loop === a, apply: () => onChange({ loop: a }) }));
    return (
        <section className={editor.section}>
            <h3 className={editor.sectionTitle}>Animation</h3>
            <div className="seg" role="group" aria-label="Animation">
                <button type="button" aria-pressed={tab === 'in'} onClick={() => setTab('in')}>Comes in</button>
                <button type="button" aria-pressed={tab === 'out'} onClick={() => setTab('out')}>Goes</button>
                <button type="button" aria-pressed={tab === 'loop'} onClick={() => setTab('loop')}>Loops</button>
            </div>
            <div className={styles.tiles}>
                {tiles.map((t) => (
                    <button key={t.id} type="button" className={styles.animTile} aria-pressed={t.on} onClick={t.apply}>
                        <AnimIcon name={t.id} />
                        {ANIM_NAME[t.id]}
                    </button>
                ))}
            </div>
            <SliderRow label="Speed" value={anim.speed} min={0.15} max={1.2} step={0.05} format={secs} onBegin={onBegin} onEnd={onEnd} onChange={(v) => onChange({ speed: v })} />
            <SliderRow label="Starts" value={anim.at} min={0} max={Math.max(0.1, duration - 0.3)} step={0.05} format={secs} onBegin={onBegin} onEnd={onEnd} onChange={(v) => onChange({ at: v })} />
            <button type="button" className={`link ${styles.everythingLink}`} onClick={onEverything}><Icon name="wand" />Animate everything in one go</button>
        </section>
    );
}

function Swatches({ label, value, onPick }: { label: string; value: string; onPick: (hex: string) => void }) {
    const v = value.toUpperCase();
    const list = [...new Set([v, ...SWATCHES])];
    return (
        <div className={styles.swatchRow}>
            <span className={styles.sliderLabel}>{label}</span>
            <div className={styles.swatches}>
                {list.map((c) => (
                    <button key={c} type="button" className={editor.swatchBtn} aria-pressed={v === c} aria-label={`${label} ${c}`} style={{ background: c }} onClick={() => onPick(c)} />
                ))}
                <label className={styles.customSwatch} title="Any colour">
                    <Icon name="plus" />
                    <input type="color" value={v} onChange={(e) => onPick(e.target.value.toUpperCase())} aria-label={`${label}: any colour`} />
                </label>
            </div>
        </div>
    );
}

function Gone({ onSelect }: { onSelect: (s: Selection) => void }) {
    return (
        <div className={editor.emptyRight}>
            <b>It’s gone</b>
            <p>Undo puts it back.</p>
            <button type="button" className="btn btn-secondary btn-s" onClick={() => onSelect(null)}>Show the whole card</button>
        </div>
    );
}
