'use client';

// src/components/endcard/CardPanels.tsx
//
// The end card editor's smaller tools: Text (words on the card, put in at the
// top, middle or bottom), Media (pictures on the card, uploaded like the reel
// editor's Media panel), Style (Figma 276:5437: draw the card in one of the
// creator's style kits — its end card art behind it — and add the kit's other
// pieces as layers) and Safe area (the platforms' buttons and captions over
// the card). Everything added goes in at the playhead and is moved on the
// stage and timed on the timeline.

import { useRef, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import type { Kit } from '@/lib/data/profile';
import { PLATFORM_ZONES } from '@/lib/reel/platforms';
import type { EndCardDesign } from '@/lib/reel/end-card';
import type { RenderProfile } from '@/lib/reel/render';
import type { SafeArea } from '@/lib/reel/types';
import { KIT_PIECES } from '@/components/brand/brand';
import { kitPieces } from './chat';
import { CardThumb, Head } from './controls';
import { POSITIONS, extraLabel, newPicture, newText, pickKit, type CardState, type Position, type Selection } from './model';
import { MAX_PICTURE, PICTURE_TYPES, baseName, measure, uploadCardFile } from './upload';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

type Edit = (fn: (s: CardState) => CardState) => void;
const design = (fn: (d: EndCardDesign) => EndCardDesign) => (s: CardState): CardState => ({ ...s, design: fn(s.design) });

export function TextPanel({ state, at, selected, onEdit, onSelect }: {
    state: CardState;
    /** When something added now starts. */
    at: () => number;
    selected: Selection;
    onEdit: Edit;
    onSelect: (s: Selection) => void;
}) {
    const [text, setText] = useState('');
    const [where, setWhere] = useState<Position>('top');
    const texts = state.design.extras.filter((x) => x.kind === 'text');
    const add = () => {
        const words = text.trim();
        if (!words) return;
        const x = newText(words, where, at());
        onEdit(design((d) => ({ ...d, extras: [...d.extras, x] })));
        onSelect(`extra:${x.id}`);
        setText('');
    };
    return (
        <div className={editor.panel}>
            <Head overline="Text" title="Words on the card" sub="A line of your own over the card: a promo code, a schedule, a shout. It pops in at the playhead." />
            <form className={styles.addText} onSubmit={(e) => { e.preventDefault(); add(); }}>
                <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder="Live every Friday" aria-label="Words to add" />
                <button type="submit" className="btn btn-primary" disabled={!text.trim()}><Icon name="plus" />Add</button>
            </form>
            <div className="seg" aria-label="Where it goes">
                {(Object.keys(POSITIONS) as Position[]).map((p) => (
                    <button key={p} type="button" aria-pressed={where === p} onClick={() => setWhere(p)}>{p.charAt(0).toUpperCase() + p.slice(1)}</button>
                ))}
            </div>
            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>On the card</h3>
                <div className={editor.list}>
                    {texts.length ? texts.map((x) => (
                        <div key={x.id} className={styles.layerRow} data-on={selected === `extra:${x.id}` || undefined}>
                            <button type="button" className={styles.layerMain} onClick={() => onSelect(`extra:${x.id}`)}>
                                <Icon name="type" /><span>{extraLabel(x)}</span>
                                <span className="num text-3">{x.anim.at.toFixed(1)} s</span>
                            </button>
                            <button type="button" className="icon-btn" aria-label="Delete" onClick={() => onEdit(design((d) => ({ ...d, extras: d.extras.filter((y) => y.id !== x.id) })))}><Icon name="trash" /></button>
                        </div>
                    )) : <p className="body-s">No words of your own yet.</p>}
                </div>
            </section>
        </div>
    );
}

export function MediaPanel({ state, at, selected, viewerId, demo, onEdit, onSelect }: {
    state: CardState;
    at: () => number;
    selected: Selection;
    viewerId: string;
    demo: boolean;
    onEdit: Edit;
    onSelect: (s: Selection) => void;
}) {
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const pictures = state.design.extras.filter((x) => x.kind === 'image');

    async function add(file: File) {
        const ext = PICTURE_TYPES[file.type];
        if (!ext) return setError('Use a PNG, JPG, WebP or GIF.');
        if (file.size > MAX_PICTURE) return setError('That picture is over 10 MB. Try a smaller one.');
        setError(null);
        setBusy(true);
        try {
            const uri = await uploadCardFile(file, ext, { viewerId, demo });
            const x = newPicture(uri, await measure(uri), baseName(file.name), at());
            onEdit(design((d) => ({ ...d, extras: [...d.extras, x] })));
            onSelect(`extra:${x.id}`);
        } catch (e) {
            console.warn('[end card] picture upload failed', e);
            setError('Couldn’t upload that picture. Check your connection and try again.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className={editor.panel}>
            <Head overline="Media" title="Pictures on the card" sub="A logo, a sponsor, your face. It pops in at the playhead; drag it on the card and size it in the inspector." />
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void add(f); }} />
            <button type="button" className={editor.dropTile} onClick={() => input.current?.click()} disabled={busy}>
                {busy ? <span className="spinner" /> : <Icon name="upload" />}
                <b>{busy ? 'Uploading…' : 'Add a picture'}</b>
                <span>PNG, JPG, WebP or GIF, up to 10 MB</span>
            </button>
            {error ? <p className={editor.warnLine} role="alert"><Icon name="alert" />{error}</p> : null}
            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>On the card</h3>
                <div className={editor.list}>
                    {pictures.length ? pictures.map((x) => (
                        <div key={x.id} className={styles.layerRow} data-on={selected === `extra:${x.id}` || undefined}>
                            <button type="button" className={styles.layerMain} onClick={() => onSelect(`extra:${x.id}`)}>
                                {/* eslint-disable-next-line @next/next/no-img-element -- the creator's own picture, at thumbnail size */}
                                {x.uri ? <img src={x.uri} alt="" className={editor.mediaThumb} /> : <Icon name="image" />}
                                <span>{extraLabel(x)}</span>
                            </button>
                            <button type="button" className="icon-btn" aria-label="Delete" onClick={() => onEdit(design((d) => ({ ...d, extras: d.extras.filter((y) => y.id !== x.id) })))}><Icon name="trash" /></button>
                        </div>
                    )) : <p className="body-s">No pictures yet.</p>}
                </div>
            </section>
            {!demo ? <p className="body-s">Pictures are stored with an unlisted link, so the card can draw them.</p> : null}
        </div>
    );
}

const pieceName = (name: string) => (name === 'mascot' ? 'Mascot' : KIT_PIECES.find((p) => p.key === name)?.label ?? name.charAt(0).toUpperCase() + name.slice(1));

export function StylePanel({ state, profile, kits, brandKitId, aspects, at, onEdit, onSelect }: {
    state: CardState;
    profile: RenderProfile;
    kits: Kit[];
    /** The kit the brand's reels are drawn in, marked Default. */
    brandKitId: string | null;
    aspects: Record<string, number>;
    at: () => number;
    onEdit: Edit;
    onSelect: (s: Selection) => void;
}) {
    const d = state.design;
    const kit = d.kitId ? kits.find((k) => k.id === d.kitId) : undefined;
    const addPiece = async (k: Kit, name: string) => {
        const url = k.pieces[name];
        if (!url) return;
        const aspect = aspects[url] ?? await measure(url);
        const n = d.extras.filter((x) => x.kitPiece).length;
        const x = newPicture(url, aspect, pieceName(name), at(), { kitId: k.id, piece: name }, n);
        onEdit(design((y) => ({ ...y, extras: [...y.extras, x] })));
        onSelect(`extra:${x.id}`);
    };
    return (
        <div className={editor.panel}>
            <Head overline="Style" title="Draw it in a style kit" sub="The card takes the kit’s art and colours. Its mascot and stickers can go on as layers." />
            {kits.length ? (
                <div className={styles.kitGrid}>
                    {kits.map((k) => {
                        const on = k.id === d.kitId;
                        return (
                            <button key={k.id} type="button" className={styles.kitTile} aria-pressed={on} onClick={() => onEdit(design(pickKit(on ? null : k.id)))} title={on ? 'Draw it without a kit' : `Draw it in ${k.name}`}>
                                <span className={styles.kitArt}>
                                    <CardThumb profile={{ ...profile, kit: { id: k.id, pieces: k.pieces } }} design={{ ...d, kitId: k.id, extras: [] }} width={124} label={`${k.name} end card`} />
                                </span>
                                <span className={styles.kitName}><b>{k.name}</b>{k.id === brandKitId ? <span className="badge">Default</span> : null}</span>
                                <span className={styles.kitSub}>{k.prompt}</span>
                            </button>
                        );
                    })}
                </div>
            ) : (
                <p className="body-s">No style kits yet. Make one from a sentence and the card can be drawn in it.</p>
            )}
            <Link href="/brand" className={`link ${styles.createStyle}`}><Icon name="plus" />Create a style from a sentence</Link>
            {kit && !kitPieces(kit).length ? <span className={styles.panelSub}>This kit has no pieces to add as layers yet.</span> : null}
            {kit && kitPieces(kit).length ? (
                <section className={editor.section}>
                    <h3 className={editor.sectionTitle}>From the kit · click to add as a layer</h3>
                    <div className={styles.pieceGrid}>
                        {kitPieces(kit).map((name) => (
                            <button key={name} type="button" className={styles.piece} onClick={() => void addPiece(kit, name)} aria-label={`Add the ${pieceName(name)}`}>
                                {/* eslint-disable-next-line @next/next/no-img-element -- a style kit piece from our storage, at tile size */}
                                <span className={styles.pieceArt}><img src={kit.pieces[name]} alt="" /></span>
                                <span>{pieceName(name)}</span>
                            </button>
                        ))}
                    </div>
                </section>
            ) : kits.length ? <span className={styles.panelSub}>Pick a kit to add its pieces.</span> : null}
        </div>
    );
}

export function SafePanel({ safeArea, onSafeArea }: { safeArea: SafeArea; onSafeArea: (s: SafeArea) => void }) {
    return (
        <div className={editor.panel}>
            <Head overline="Safe area" title="Clear of the apps’ buttons" sub="TikTok, Reels and Shorts draw their own captions and buttons over the end of a reel. Keep the handle and the button out from under them." />
            <section className={editor.section}>
                <h3 className={editor.sectionTitle}>Show on the card</h3>
                <div className="seg">
                    {PLATFORM_ZONES.map((p) => <button key={p.id} type="button" aria-pressed={safeArea === p.id} onClick={() => onSafeArea(p.id)}>{p.short}</button>)}
                    <button type="button" aria-pressed={safeArea === 'off'} onClick={() => onSafeArea('off')}>Off</button>
                </div>
            </section>
            <span className={styles.panelSub}>Only shown here, never in the export. The card’s own layouts keep inside every platform’s safe area until you move a part.</span>
        </div>
    );
}
