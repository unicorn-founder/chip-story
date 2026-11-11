'use client';

// src/components/editor/StylePanel.tsx
//
// The rail's Style panel: how the reel looks, apart from what it shows. Five
// tabs, as the phone has them (apps/mobile/components/hand/style-panel.tsx):
//
//   Kit      draw the reel in one of the creator's style kits (lib/reel/
//            kit-layout.ts applyKit lays it out in the kit's art) or in no kit
//            (the style); add a kit's pieces at the playhead; How busy.
//   Presets  the five built-in styles, the creator's brand colours (no style
//            of its own), and styles saved in this browser ("mine:" ids).
//   Hook     font, capitals, text and box colour, the box's and the whole
//            hook's opacity.
//   Overlay  the plates' and runout's background, opacities, colours, corners.
//   Stamp    the stamp's colours and opacity.
//
// The reel keeps its own copy of the style (ReelDoc.style, lib/reel/style.ts):
// editing it never changes a preset or a saved style. Every change is one undo
// step; a slider is one however long it's dragged. The kit tiles follow the
// end card's Style panel (components/endcard/CardPanels.tsx).

import { useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react';
import Link from 'next/link';
import { track } from '@/lib/analytics';
import { CHECKOUT } from '@/components/ui/Upgrade';
import { Icon } from '@/components/ui/Icon';
import type { Kit } from '@/lib/data/profile';
import { DEFAULT_STYLE, HOOK_FONTS, PRESETS, SWATCHES, isHex, normalizeStyle, withAlpha, type HookFont, type ReelStyle } from '@/lib/reel/style';
import { DENSITY_STOPS, densityLabel, presentLayers } from '@/lib/reel/density';
import { kitPieceList, type KitPieceChoice } from '@/lib/reel/kit-layout';
import type { KitDef } from '@/lib/reel/kit';
import type { ReelDoc } from '@/lib/reel/types';
import { Slider } from './AudioPanel';
import styles from './editor.module.css';
import card from '@/components/endcard/endcard.module.css';

export type StyleTab = 'kit' | 'presets' | 'hook' | 'overlay' | 'stamp';
const TABS: { id: StyleTab; label: string }[] = [
    { id: 'kit', label: 'Kit' }, { id: 'presets', label: 'Presets' }, { id: 'hook', label: 'Hook' }, { id: 'overlay', label: 'Overlay' }, { id: 'stamp', label: 'Stamp' },
];

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** How each hook font looks in a chip. */
const FONT_LOOK: Record<HookFont, CSSProperties> = {
    grotesk: { fontWeight: 700 },
    bold: { fontWeight: 900, letterSpacing: '-0.02em' },
    serif: { fontFamily: "Georgia, 'Times New Roman', serif", fontStyle: 'italic' },
    mono: { fontFamily: 'var(--mono)', fontWeight: 600 },
    marker: { fontFamily: "'Marker Felt', 'Comic Sans MS', cursive", fontWeight: 700 },
};

/**
 * The look of a reel without a style of its own, as a style to start editing
 * from: the creator's primary on the hook and the accents, dark glass plates,
 * the secondary on the stamp (lib/reel/render.ts lookOf).
 */
export function brandStyle(p: { primary: string; secondary: string }): ReelStyle {
    return {
        ...DEFAULT_STYLE, id: 'brand', name: 'Your brand',
        hook: { ...DEFAULT_STYLE.hook, bg: p.primary },
        overlay: { ...DEFAULT_STYLE.overlay, bg: '#0C0C16', opacity: 0.86, text: '#FFFFFF', muted: '#9D9DA8', accent: p.primary },
        stamp: { ...DEFAULT_STYLE.stamp, bg: p.secondary },
    };
}

// ── Saved styles, in this browser ─────────────────────────────────────

const KEY = 'pc.reel.styles';
const listeners = new Set<() => void>();
let raw: string | null | undefined;

function snapshot(): string | null {
    if (raw === undefined) {
        try { raw = localStorage.getItem(KEY); } catch { raw = null; }
    }
    return raw;
}
function subscribe(fn: () => void) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
}
function writeMine(list: ReelStyle[]) {
    raw = JSON.stringify(list);
    try { localStorage.setItem(KEY, raw); } catch { /* private mode: this visit only */ }
    for (const fn of listeners) fn();
}
function parseMine(s: string | null): ReelStyle[] {
    if (!s) return [];
    try {
        const list = JSON.parse(s) as unknown;
        return Array.isArray(list) ? list.filter((x): x is ReelStyle => !!x && typeof x === 'object' && typeof (x as ReelStyle).id === 'string' && (x as ReelStyle).id.startsWith('mine:')).map(normalizeStyle) : [];
    } catch { return []; }
}

/** The styles saved in this browser, and the way to change them. */
export function useMyStyles() {
    const s = useSyncExternalStore(subscribe, snapshot, () => null);
    return useMemo(() => parseMine(s), [s]);
}

// ── The panel ─────────────────────────────────────────────────────────

export function StylePanel({ doc, kits, kit, density, profile, disabled, pro, onDoc, onBegin, onEnd, onPickKit, onAddPiece }: {
    doc: ReelDoc;
    /** The creator's style kits (lib/data/profile.ts listKits). */
    kits: Kit[];
    /** The kit the reel is drawn in, when it's one of `kits`. */
    kit: KitDef | null;
    /** How busy as the reel shows it (densityOf). */
    density: number;
    profile: { primary: string; secondary: string };
    disabled: boolean;
    /** Pro (paid): on Free, making a new kit is Pro's (the presets and existing kits stay). */
    pro: boolean;
    onDoc: (fn: (d: ReelDoc) => ReelDoc) => void;
    onBegin: () => void;
    onEnd: () => void;
    /** Lays the reel out in a kit, or back in its style with null. */
    onPickKit: (id: string | null) => void;
    onAddPiece: (choice: KitPieceChoice) => void;
}) {
    const [tab, setTab] = useState<StyleTab>('kit');
    const style = doc.style ? normalizeStyle(doc.style) : brandStyle(profile);

    /** One part of the reel's style changed; a reel without one starts from its brand look. */
    const set = <K extends 'hook' | 'overlay' | 'stamp'>(part: K, patch: Partial<ReelStyle[K]>) => onDoc((d) => {
        const base = d.style ? normalizeStyle(d.style) : brandStyle(profile);
        return { ...d, style: { ...base, [part]: { ...base[part], ...patch } } };
    });

    return (
        <div className={styles.panel}>
            <div className={styles.panelHead}>
                <span className="overline">Style</span>
                <h2 className={`h-3 ${styles.panelTitle}`}>How it looks</h2>
                <span className="body-s">A style kit, a preset, or your own colours for the hook, the overlay and the stamp. This reel keeps its own copy.</span>
            </div>
            <div className={`seg ${styles.tabs}`} role="group" aria-label="Style">
                {TABS.map((t) => <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}
            </div>

            {tab === 'kit' ? (
                <KitTab doc={doc} kits={kits} kit={kit} density={density} style={style} disabled={disabled} pro={pro} onDoc={onDoc} onBegin={onBegin} onEnd={onEnd} onPickKit={onPickKit} onAddPiece={onAddPiece} />
            ) : tab === 'presets' ? (
                <PresetsTab doc={doc} style={style} brand={brandStyle(profile)} disabled={disabled} onDoc={onDoc} />
            ) : tab === 'hook' ? (
                <>
                    {kit ? <span className="body-s">In {kit.name} the hook sits in the kit’s bubble: its font and capitals still apply.</span> : null}
                    <section className={styles.section}>
                        <h3 className={styles.sectionTitle}>Font</h3>
                        <div className={styles.chips}>
                            {HOOK_FONTS.map((f) => (
                                <button key={f.id} type="button" className={card.chip} aria-pressed={style.hook.font === f.id} disabled={disabled} onClick={() => set('hook', { font: f.id })} style={FONT_LOOK[f.id]}>{f.name}</button>
                            ))}
                            <button type="button" className={card.chip} aria-pressed={style.hook.caps} disabled={disabled} onClick={() => set('hook', { caps: !style.hook.caps })} title="Capitals">AA</button>
                        </div>
                    </section>
                    <ColorRow label="Text" value={style.hook.color} disabled={disabled} onChange={(v) => set('hook', { color: v ?? '#FFFFFF' })} />
                    <ColorRow label="Box" value={style.hook.bg} allowNone noneLabel="No box, a shadow" disabled={disabled} onChange={(v) => set('hook', { bg: v })} />
                    {style.hook.bg ? <Slider label="Box opacity" value={style.hook.bgOpacity} min={0} max={1} step={0.05} format={pct} disabled={disabled} onChange={(a) => set('hook', { bgOpacity: a })} onBegin={onBegin} onEnd={onEnd} /> : null}
                    <Slider label="Hook opacity" value={style.hook.alpha} min={0.1} max={1} step={0.05} format={pct} disabled={disabled} onChange={(a) => set('hook', { alpha: a })} onBegin={onBegin} onEnd={onEnd} />
                </>
            ) : tab === 'overlay' ? (
                <>
                    <span className="body-s">{kit ? `The player plates and the runout, where they aren’t in ${kit.name}’s art.` : 'The player plates and the runout.'}</span>
                    <ColorRow label="Background" value={style.overlay.bg} disabled={disabled} onChange={(v) => set('overlay', { bg: v ?? '#000000' })} />
                    <Slider label="Background opacity" value={style.overlay.opacity} min={0} max={1} step={0.05} format={pct} disabled={disabled} onChange={(a) => set('overlay', { opacity: a })} onBegin={onBegin} onEnd={onEnd} />
                    <Slider label="Overlay opacity" value={style.overlay.alpha} min={0.1} max={1} step={0.05} format={pct} disabled={disabled} onChange={(a) => set('overlay', { alpha: a })} onBegin={onBegin} onEnd={onEnd} />
                    <ColorRow label="Text" value={style.overlay.text} disabled={disabled} onChange={(v) => set('overlay', { text: v ?? '#FFFFFF' })} />
                    <ColorRow label="Secondary text" value={style.overlay.muted} disabled={disabled} onChange={(v) => set('overlay', { muted: v ?? '#8B8EA8' })} />
                    <ColorRow label="Accent" value={style.overlay.accent} disabled={disabled} onChange={(v) => set('overlay', { accent: v ?? '#7C5CFF' })} />
                    <ColorRow label="Winning" value={style.overlay.win} disabled={disabled} onChange={(v) => set('overlay', { win: v ?? '#34D27B' })} />
                    <Slider label="Corners" value={style.overlay.radius} min={0} max={32} step={1} format={(r) => `${Math.round(r)}`} disabled={disabled} onChange={(r) => set('overlay', { radius: r })} onBegin={onBegin} onEnd={onEnd} />
                </>
            ) : (
                <>
                    <span className={styles.stampPreview} style={{ background: style.stamp.bg, color: style.stamp.color, opacity: style.stamp.alpha }}>WIN</span>
                    <ColorRow label="Background" value={style.stamp.bg} disabled={disabled} onChange={(v) => set('stamp', { bg: v ?? '#7C5CFF' })} />
                    <ColorRow label="Text" value={style.stamp.color} disabled={disabled} onChange={(v) => set('stamp', { color: v ?? '#FFFFFF' })} />
                    <Slider label="Opacity" value={style.stamp.alpha} min={0.1} max={1} step={0.05} format={pct} disabled={disabled} onChange={(a) => set('stamp', { alpha: a })} onBegin={onBegin} onEnd={onEnd} />
                    <span className="body-s">Pick the stamp’s word under Stamp.</span>
                </>
            )}
        </div>
    );
}

/** The art a kit's tile shows: its mascot, else the first piece it has. */
function kitArt(k: Kit): string | null {
    return k.pieces.mascot ?? k.pieces.nameplate ?? k.pieces.board ?? k.pieces.endcard ?? Object.values(k.pieces)[0] ?? null;
}

function KitTab({ doc, kits, kit, density, style, disabled, pro, onDoc, onBegin, onEnd, onPickKit, onAddPiece }: {
    doc: ReelDoc; kits: Kit[]; kit: KitDef | null; density: number; style: ReelStyle; disabled: boolean; pro: boolean;
    onDoc: (fn: (d: ReelDoc) => ReelDoc) => void; onBegin: () => void; onEnd: () => void;
    onPickKit: (id: string | null) => void; onAddPiece: (choice: KitPieceChoice) => void;
}) {
    const shown = kits.filter((k) => k.status !== 'failed');
    const pieces = useMemo(() => kitPieceList(kit), [kit]);
    const laid = doc.layers.filter((l) => l.priority !== undefined && l.kind !== 'audio');
    const showing = presentLayers(laid, density).length;
    const setDensity = (v: number) => onDoc((d) => ({ ...d, density: Math.round(v * 100) / 100 }));
    const missing = !!doc.kitId && !kit;

    return (
        <>
            <div className={card.kitGrid}>
                <button type="button" className={card.kitTile} aria-pressed={!doc.kitId} disabled={disabled} onClick={() => { if (doc.kitId) onPickKit(null); }} title="Draw the reel in its style">
                    <span className={card.kitArt}><span className={styles.kitNone}><StyleSwatch style={style} /></span></span>
                    <span className={card.kitName}><b>No kit</b></span>
                    <span className={card.kitSub}>{doc.style ? style.name : 'Your brand colours'}</span>
                </button>
                {shown.map((k) => {
                    const on = k.id === doc.kitId;
                    const drawing = k.status === 'drawing';
                    const art = kitArt(k);
                    return (
                        <button
                            key={k.id} type="button" className={`${card.kitTile} ${drawing ? styles.kitTileOff : ''}`} aria-pressed={on} disabled={disabled}
                            aria-disabled={drawing || undefined} title={drawing ? `${k.name} is still being drawn` : on ? `Drawn in ${k.name}` : `Draw the reel in ${k.name}`}
                            onClick={() => { if (!drawing && !on) onPickKit(k.id); }}
                        >
                            <span className={card.kitArt}>
                                {drawing ? (
                                    <span className={styles.kitDrawing}><span className="spinner" />{k.progress ? `${k.progress.done} of ${k.progress.total}` : 'Drawing'}</span>
                                    // eslint-disable-next-line @next/next/no-img-element -- a style kit piece from our storage, at tile size
                                ) : art ? <img src={art} alt="" className={styles.kitThumb} /> : <Icon name="palette" />}
                            </span>
                            <span className={card.kitName}><b>{k.name}</b>{drawing ? <span className="badge">Drawing</span> : null}</span>
                            <span className={card.kitSub}>{k.prompt}</span>
                        </button>
                    );
                })}
            </div>
            {pro
                ? <Link href="/brand" className={`link ${card.createStyle}`}><Icon name="plus" />Make a new kit in Brand kit</Link>
                : <Link href={CHECKOUT} onClick={() => track('Go Pro Click', { from: 'style panel' })} className={`link ${card.createStyle}`}><Icon name="lock" />New style kits come with Pro</Link>}
            {missing ? <p className={styles.warnLine}><Icon name="alert" />This reel’s kit isn’t in your kits any more. Pick another, or No kit.</p> : null}

            {kit ? (
                <>
                    <section className={styles.section}>
                        <h3 className={styles.sectionTitle}>From {kit.name} · click to add at the playhead</h3>
                        {pieces.length ? (
                            <div className={card.pieceGrid}>
                                {pieces.map((p) => (
                                    <button key={p.id} type="button" className={card.piece} onClick={() => onAddPiece(p)} disabled={disabled} aria-label={`Add the ${p.name}`}>
                                        {/* eslint-disable-next-line @next/next/no-img-element -- a style kit piece from our storage, at tile size */}
                                        <span className={card.pieceArt}><img src={p.url} alt="" /></span>
                                        <span>{p.name}</span>
                                    </button>
                                ))}
                            </div>
                        ) : <span className="body-s">This kit has no pieces to add yet.</span>}
                    </section>
                    <section className={styles.section}>
                        <div className={styles.levelHead}>
                            <h3 className={styles.sectionTitle}>How busy</h3>
                            <span className={`num ${styles.levelCount}`}>{laid.length ? `${showing} of ${laid.length} pieces show` : 'Nothing laid out'}</span>
                        </div>
                        <Slider label="Busy" value={density} min={0} max={1} step={0.05} format={densityLabel} disabled={disabled} onChange={setDensity} onBegin={onBegin} onEnd={onEnd} />
                        <div className={styles.stops}>
                            {DENSITY_STOPS.map((st) => (
                                <button key={st.label} type="button" aria-pressed={densityLabel(density) === st.label} disabled={disabled} onClick={() => setDensity(st.value)}>{st.label}</button>
                            ))}
                        </div>
                        <span className="body-s">{busyHint(density)} What you add yourself always shows.</span>
                    </section>
                </>
            ) : (
                <span className="body-s">A kit draws the plates, the board, the hook and stickers in its own art, and lays the reel out for it. Picking one again keeps the pieces you added.</span>
            )}
        </>
    );
}

/** What each How busy level keeps, by the nearest stop (the phone's busyHint). */
function busyHint(v: number): string {
    const label = densityLabel(v);
    if (label === 'Clean') return 'Clean keeps the plates, the board and the hook, a little smaller.';
    if (label === 'Balanced') return 'Balanced adds the key moment and the winner’s sticker.';
    return 'Loud shows every piece the kit laid out, full size.';
}

function PresetsTab({ doc, style, brand, disabled, onDoc }: {
    doc: ReelDoc; style: ReelStyle; brand: ReelStyle; disabled: boolean; onDoc: (fn: (d: ReelDoc) => ReelDoc) => void;
}) {
    const mine = useMyStyles();
    const [name, setName] = useState('');
    const save = () => {
        const n = name.trim();
        if (!n) return;
        const saved: ReelStyle = { ...style, id: `mine:${Date.now().toString(36)}`, name: n.slice(0, 24) };
        writeMine([...mine, saved]);
        onDoc((d) => ({ ...d, style: saved }));
        setName('');
    };
    const tile = (s: ReelStyle, on: boolean, pick: () => void, remove?: () => void) => (
        <div key={s.id} className={styles.presetTile}>
            <button type="button" className={styles.presetPick} aria-pressed={on} disabled={disabled} onClick={pick} title={`Use ${s.name}`}>
                <StyleSwatch style={s} />
                <span className={styles.presetName}>{s.name}</span>
            </button>
            {remove ? <button type="button" className={styles.presetDelete} aria-label={`Delete ${s.name}`} title="Delete this style" onClick={remove}><Icon name="x" /></button> : null}
        </div>
    );
    return (
        <>
            <div className={styles.presetGrid}>
                {tile(brand, !doc.style, () => onDoc((d) => ({ ...d, style: undefined })))}
                {PRESETS.map((p) => tile(p, doc.style?.id === p.id, () => onDoc((d) => ({ ...d, style: p }))))}
                {mine.map((p) => tile(p, doc.style?.id === p.id, () => onDoc((d) => ({ ...d, style: p })), () => writeMine(mine.filter((x) => x.id !== p.id))))}
            </div>
            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Save this look</h3>
                <form className={styles.saveRow} onSubmit={(e) => { e.preventDefault(); save(); }}>
                    <input className="input" value={name} maxLength={24} placeholder="My stream look" onChange={(e) => setName(e.target.value)} aria-label="Style name" />
                    <button type="submit" className="btn btn-secondary btn-s" disabled={!name.trim()}>Save</button>
                </form>
                <span className="body-s">Saved styles live in this browser. Changing this reel’s look never changes a saved one.</span>
            </section>
        </>
    );
}

/** A style at a glance: the hook over a mini plate in its colours. */
function StyleSwatch({ style }: { style: ReelStyle }) {
    const o = style.overlay;
    return (
        <span className={styles.presetArt}>
            <span className={styles.presetHook} style={{ background: style.hook.bg ?? 'transparent', color: style.hook.color, textShadow: style.hook.bg ? undefined : '0 1px 3px rgba(0,0,0,0.6)', ...FONT_LOOK[style.hook.font] }}>
                {style.hook.caps ? 'HOOK' : 'Hook'}
            </span>
            <span className={styles.presetCard} style={{ background: withAlpha(o.bg, o.opacity), borderColor: o.accent, borderRadius: Math.min(10, o.radius / 3) }}>
                <b style={{ color: o.win }}>68%</b>
                <span className={styles.presetBar} style={{ background: o.accent }} />
            </span>
        </span>
    );
}

/** "#abc" or "abc123" → "#AABBCC". */
function hex(s: string): string {
    const h = s.trim().replace('#', '');
    return `#${(h.length === 3 ? h.split('').map((x) => x + x).join('') : h).toUpperCase()}`;
}

/** A colour: the swatches, None where it's allowed, and any hex typed in. */
function ColorRow({ label, value, allowNone, noneLabel, disabled, onChange }: {
    label: string;
    value: string | null;
    allowNone?: boolean;
    noneLabel?: string;
    disabled?: boolean;
    onChange: (v: string | null) => void;
}) {
    const [text, setText] = useState<string | null>(null);
    const current = value ? value.toUpperCase() : null;
    const commit = () => {
        if (text === null) return;
        if (isHex(text) && hex(text) !== current) onChange(hex(text));
        setText(null);
    };
    return (
        <div className={styles.colorRow}>
            <span className={styles.sectionTitle}>{label}</span>
            <div className={styles.swatches}>
                {allowNone ? (
                    <button type="button" className={styles.swatchNone} aria-pressed={current === null} aria-label={noneLabel ?? 'None'} title={noneLabel ?? 'None'} disabled={disabled} onClick={() => { if (current !== null) onChange(null); }}>
                        <Icon name="x" />
                    </button>
                ) : null}
                {SWATCHES.map((c) => (
                    <button
                        key={c} type="button" className={styles.swatchBtn} aria-pressed={current === c} aria-label={`${label} ${c}`} title={c} disabled={disabled}
                        style={{ background: c }} onClick={() => { if (current !== c) onChange(c); }}
                    />
                ))}
                <input
                    className={`num ${styles.hexInput}`} value={text ?? current ?? ''} placeholder="#RRGGBB" maxLength={7} disabled={disabled}
                    aria-label={`${label} colour, hex`} aria-invalid={text !== null && !isHex(text) ? true : undefined}
                    onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} onBlur={commit}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setText(null); }}
                />
            </div>
        </div>
    );
}
