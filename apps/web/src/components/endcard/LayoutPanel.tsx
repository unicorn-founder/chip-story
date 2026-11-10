'use client';

// src/components/endcard/LayoutPanel.tsx
//
// The Layout tool (Figma 272:5058, Panel · Layout): Layouts, Background and
// Length. The nine layouts are starting points, each drawn small from the
// card as it is — picking one changes the brand's layout and keeps the music
// and animations. Background is what's behind the card (the reel's last
// frame, a background drawn from a description through Ask, or the style
// kit's art), how it moves on its own, effects over it and how dark the layer
// between it and the card is. Length is how long the card plays, 2–6 s.
// BackgroundControls is also the inspector's when the background is selected.

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import type { Kit } from '@/lib/data/profile';
import { BG_FX, BG_FX_NAME, BG_MOVES, BG_MOVE_NAME, ELEMENT_NAME, MAX_LENGTH, MIN_LENGTH, OVERLAY, overlayOf, type EndCardDesign } from '@/lib/reel/end-card';
import type { RenderProfile } from '@/lib/reel/render';
import { CardThumb, Head, SliderRow } from './controls';
import { LAYOUTS, pct, pickKit, secs, setLength, type CardState } from './model';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

export type LayoutTab = 'layouts' | 'background' | 'length';

type Edit = (fn: (s: CardState) => CardState) => void;

export function LayoutPanel({ tab, onTab, state, profile, kits, video, hasClip, onEdit, onBegin, onEnd, onDescribe, onStyleTool }: {
    tab: LayoutTab;
    onTab: (t: LayoutTab) => void;
    state: CardState;
    /** The renderer's profile for the card as it is. */
    profile: RenderProfile;
    kits: Kit[];
    video: () => HTMLVideoElement | null;
    hasClip: boolean;
    onEdit: Edit;
    onBegin: () => void;
    onEnd: () => void;
    /** "Describe a background": sent to Ask, which draws it. */
    onDescribe: (text: string) => void;
    onStyleTool: () => void;
}) {
    const d = state.design;
    return (
        <div className={editor.panel}>
            <Head overline="Layout" title="Start from a layout" sub="It loads as layers you can change. Music and animations stay." />
            <div className="seg" role="group" aria-label="Layout">
                <button type="button" aria-pressed={tab === 'layouts'} onClick={() => onTab('layouts')}>Layouts</button>
                <button type="button" aria-pressed={tab === 'background'} onClick={() => onTab('background')}>Background</button>
                <button type="button" aria-pressed={tab === 'length'} onClick={() => onTab('length')}>Length</button>
            </div>

            {tab === 'layouts' ? (
                <>
                    <div className={styles.layoutGrid}>
                        {LAYOUTS.map((l) => {
                            const on = state.look.endCard === l.id;
                            return (
                                <button
                                    key={l.id} type="button" className={styles.layoutThumb} aria-pressed={on}
                                    onClick={() => onEdit((s) => ({ ...s, look: { ...s.look, endCard: l.id } }))}
                                >
                                    <span className={styles.layoutCard}>
                                        <CardThumb profile={{ ...profile, endCard: l.id }} design={d} video={video} width={64} label={`${l.name} layout`} />
                                    </span>
                                    <span>{l.name}</span>
                                </button>
                            );
                        })}
                    </div>
                    {d.hidden.length ? (
                        <section className={editor.section}>
                            <h3 className={editor.sectionTitle}>Deleted · click to put back</h3>
                            <div className={editor.chips}>
                                {d.hidden.map((el) => (
                                    <button key={el} type="button" className={styles.chip} onClick={() => onEdit((s) => ({ ...s, design: { ...s.design, hidden: s.design.hidden.filter((k) => k !== el) } }))}>
                                        <Icon name="plus" />{ELEMENT_NAME[el]}
                                    </button>
                                ))}
                            </div>
                        </section>
                    ) : null}
                </>
            ) : tab === 'background' ? (
                <BackgroundControls state={state} kits={kits} hasClip={hasClip} onEdit={onEdit} onBegin={onBegin} onEnd={onEnd} onDescribe={onDescribe} onStyleTool={onStyleTool} />
            ) : (
                <section className={editor.section}>
                    <SliderRow
                        label="Length" value={d.duration} min={MIN_LENGTH} max={MAX_LENGTH} step={0.5} format={secs}
                        onChange={(v) => onEdit((s) => ({ ...s, design: setLength(v)(s.design) }))} onBegin={onBegin} onEnd={onEnd}
                    />
                    <span className={styles.panelSub}>How long the card plays after the clip, from 2 to 6 seconds. Anything that starts later than the new end moves in with it.</span>
                </section>
            )}
        </div>
    );
}

/** What's behind the card and how it moves. */
export function BackgroundControls({ state, kits, hasClip, onEdit, onBegin, onEnd, onDescribe, onStyleTool }: {
    state: CardState;
    kits: Kit[];
    hasClip: boolean;
    onEdit: Edit;
    onBegin: () => void;
    onEnd: () => void;
    onDescribe: (text: string) => void;
    onStyleTool: () => void;
}) {
    const [describe, setDescribe] = useState('');
    const d = state.design;
    const kit = d.kitId ? kits.find((k) => k.id === d.kitId) : undefined;
    const source: 'clip' | 'art' | 'kit' = d.art ? 'art' : kit ? 'kit' : 'clip';
    const darkness = overlayOf(state.look.endCard, d);
    const design = (fn: (x: EndCardDesign) => EndCardDesign) => onEdit((s) => ({ ...s, design: fn(s.design) }));
    const send = () => { if (describe.trim()) { onDescribe(describe.trim()); setDescribe(''); } };

    return (
        <>
            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>Behind the card</h3>
                <div className={editor.list}>
                    <button type="button" className={styles.sourceRow} aria-pressed={source === 'clip'} onClick={() => design((x) => pickKit(null)({ ...x, art: null }))}>
                        <span className={styles.sourceIcon}><Icon name="film" /></span>
                        <span className="grow stack">
                            <b>{hasClip ? 'The clip' : 'The layout’s own'}</b>
                            <span>{hasClip ? 'Its last frame, as the layout shows it' : 'Opened from a reel, its last frame shows here'}</span>
                        </span>
                        {source === 'clip' ? <Icon name="check" className={styles.sourceCheck} /> : null}
                    </button>
                    <div className={styles.sourceRow} data-on={source === 'art' || undefined} data-static>
                        {d.art
                            // eslint-disable-next-line @next/next/no-img-element -- our own drawn background, shown small
                            ? <img src={d.art} alt="" className={styles.sourceArt} />
                            : <span className={styles.sourceIcon}><Icon name="sparkles" /></span>}
                        <span className="grow stack">
                            <b>A drawn background</b>
                            <span>{d.art ? 'Drawn from a description' : 'Describe one below and Ask draws it'}</span>
                        </span>
                        {d.art ? <button type="button" className="link" onClick={() => design((x) => ({ ...x, art: null }))}>Remove</button> : null}
                    </div>
                    <button type="button" className={styles.sourceRow} aria-pressed={source === 'kit'} onClick={() => (kit ? design((x) => ({ ...x, art: null })) : onStyleTool())}>
                        <span className={styles.sourceIcon}><Icon name="palette" /></span>
                        <span className="grow stack">
                            <b>The style kit’s art</b>
                            <span>{kit ? kit.name : 'Pick a kit under Style'}</span>
                        </span>
                        {source === 'kit' ? <Icon name="check" className={styles.sourceCheck} /> : null}
                    </button>
                </div>
                <form className={styles.describe} onSubmit={(e) => { e.preventDefault(); send(); }}>
                    <Icon name="sparkles" />
                    <input value={describe} onChange={(e) => setDescribe(e.target.value)} maxLength={300} placeholder="Describe a background — “a Vegas night, gold and black”" aria-label="Describe a background" />
                    <button type="submit" className="icon-btn filled round" aria-label="Draw it" disabled={!describe.trim()}><Icon name="arrow-up" /></button>
                </form>
            </section>

            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>Move</h3>
                <div className={editor.chips}>
                    {BG_MOVES.map((m) => (
                        <button key={m} type="button" className={styles.chip} aria-pressed={d.bg.move === m} onClick={() => design((x) => ({ ...x, bg: { ...x.bg, move: m } }))}>{BG_MOVE_NAME[m]}</button>
                    ))}
                </div>
            </section>
            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>Effects</h3>
                <div className={editor.chips}>
                    {BG_FX.map((f) => {
                        const on = d.bg.fx.includes(f);
                        return (
                            <button key={f} type="button" className={styles.chip} aria-pressed={on} onClick={() => design((x) => ({ ...x, bg: { ...x.bg, fx: on ? x.bg.fx.filter((y) => y !== f) : [...x.bg.fx, f] } }))}>
                                {BG_FX_NAME[f]}
                            </button>
                        );
                    })}
                </div>
                {d.bg.move !== 'none' || d.bg.fx.length ? (
                    <SliderRow label="Strength" value={d.bg.strength} min={0.1} max={1} step={0.05} format={pct} onBegin={onBegin} onEnd={onEnd}
                        onChange={(v) => design((x) => ({ ...x, bg: { ...x.bg, strength: v } }))} />
                ) : null}
            </section>
            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>Darkness</h3>
                {darkness === null ? (
                    <span className={styles.panelSub}>This layout keeps the background sharp, with no dark layer over it.</span>
                ) : (
                    <>
                        <SliderRow label="Darkness" value={darkness} min={0} max={1} step={0.05} format={pct} onBegin={onBegin} onEnd={onEnd}
                            onChange={(v) => design((x) => ({ ...x, overlay: v }))} />
                        <div className="row gap-8">
                            <span className={`${styles.panelSub} grow`}>The layer between the background and the card, so the words read.</span>
                            {d.overlay !== null && d.overlay !== OVERLAY[state.look.endCard] ? (
                                <button type="button" className="link" onClick={() => design((x) => ({ ...x, overlay: null }))}>Reset to the layout’s own</button>
                            ) : null}
                        </div>
                    </>
                )}
            </section>
        </>
    );
}
