'use client';

// src/components/editor/ToolPanels.tsx
//
// The rail's other panels: Text, Overlay, Stamp, End card, Auto and Safe area.
// Action and Players are in HandTools.tsx, Media in MediaPanel.tsx, Audio in
// AudioPanel.tsx and Style in StylePanel.tsx.

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Switch } from '@/components/ui/client';
import { Icon, type IconName } from '@/components/ui/Icon';
import { clock, hookIdeas, layerId } from '@/lib/reel/hand';
import { CARD_ELEMENTS, designFor } from '@/lib/reel/end-card';
import type { ReadResult, ReelDoc, ReelLayer, SafeArea } from '@/lib/reel/types';
import { PLATFORM_ZONES, hitText } from '@/lib/reel/platforms';
import { issueText, layerName, type SafeIssue } from './safe';
import type { EditorProfile } from './Editor';
import styles from './editor.module.css';

function Head({ overline, title, sub }: { overline: string; title: string; sub?: string }) {
    return (
        <div className={styles.panelHead}>
            <span className="overline">{overline}</span>
            <h2 className={`h-3 ${styles.panelTitle}`}>{title}</h2>
            {sub ? <span className="body-s">{sub}</span> : null}
        </div>
    );
}

const span = (l: ReelLayer) => `${clock(l.from)}–${clock(l.until)}`;

export function TextPanel({ doc, selected, disabled, onSelect, onAdd }: {
    doc: ReelDoc; selected: string | null; disabled: boolean; onSelect: (id: string) => void; onAdd: () => void;
}) {
    const texts = doc.layers.filter((l) => l.kind === 'text').sort((a, b) => a.from - b.from);
    return (
        <div className={styles.panel}>
            <Head overline="Text" title="Texts on the reel" sub="Select one to edit it. Drag it on the reel to move it." />
            <button type="button" className="btn btn-secondary btn-s" onClick={onAdd} disabled={disabled} style={{ alignSelf: 'flex-start' }}><Icon name="plus" />Add text at the playhead</button>
            <div className={styles.list}>
                {texts.length ? texts.map((l) => (
                    <button key={l.id} type="button" className={styles.listRow} aria-pressed={selected === l.id} onClick={() => onSelect(l.id)}>
                        <Icon name="type" />
                        <span className="grow">{l.text || 'Empty text'}</span>
                        {l.id === doc.hookId ? <span className="badge">Hook</span> : null}
                        <span className="num text-3">{span(l)}</span>
                    </button>
                )) : <p className="body-s">No texts yet.</p>}
            </div>
        </div>
    );
}

/** The plates and runout drawn without a kit: what the Overlay panel's style choice swaps. */
const plainOverlay = (l: ReelLayer) => (l.kind === 'players' || l.kind === 'runout') && !l.kitPart;

/**
 * Two styles, as on the phone: separate (the plates at the top, the board at the
 * bottom) or the strip (the board and both hands with equity in one row). Switching
 * keeps the overlay's span on the clip.
 */
export function OverlayPanel({ doc, read, clip, disabled, onDoc, onSelect }: {
    doc: ReelDoc; read: ReadResult | null; clip: number; disabled: boolean; onDoc: (fn: (d: ReelDoc) => ReelDoc) => void; onSelect: (id: string | null) => void;
}) {
    const strip = doc.layers.some((l) => plainOverlay(l) && l.variant === 'strip');
    const has = (kind: ReelLayer['kind']) => doc.layers.some((l) => l.kind === kind && l.variant !== 'strip');
    const toggle = (kind: 'players' | 'runout', on: boolean, variant?: 'strip') => {
        if (on) {
            const layer: ReelLayer = { id: layerId(), kind, from: 0, until: clip, ...(variant ? { variant } : {}) };
            onDoc((d) => ({ ...d, layers: [...d.layers, layer] }));
            onSelect(layer.id);
        } else {
            onDoc((d) => ({ ...d, layers: d.layers.filter((l) => !(l.kind === kind && (l.variant === 'strip') === !!variant)) }));
            onSelect(null);
        }
    };
    const setStyle = (to: 'separate' | 'strip') => {
        if ((to === 'strip') === strip) return;
        onDoc((d) => {
            const old = d.layers.filter(plainOverlay);
            const from = old.length ? Math.min(...old.map((l) => l.from)) : 0;
            const until = old.length ? Math.max(...old.map((l) => l.until)) : clip;
            const made: ReelLayer[] = to === 'strip'
                ? [{ id: layerId(), kind: 'runout', variant: 'strip', from, until }]
                : [{ id: layerId(), kind: 'players', from, until }, { id: layerId(), kind: 'runout', from, until }];
            return { ...d, layers: [...d.layers.filter((l) => !plainOverlay(l)), ...made] };
        });
        onSelect(null);
    };
    return (
        <div className={styles.panel}>
            <Head overline="Overlay" title="The hand on the reel" sub={strip
                ? 'The board and both hands with equity in one strip. Drag it on the reel to move it, or its bar on the timeline to show it for part of the clip.'
                : 'Plates at the top, the runout at the bottom. Drag either on the reel to move it, or a bar on the timeline to show it for part of the clip.'} />
            <div className={styles.chips}>
                <button type="button" className="pill" aria-pressed={!strip} onClick={() => setStyle('separate')} disabled={disabled || !read}>Separate</button>
                <button type="button" className="pill" aria-pressed={strip} onClick={() => setStyle('strip')} disabled={disabled || !read}>Strip</button>
            </div>
            <div className={`card ${styles.toggles}`}>
                {strip ? (
                    <label className={styles.toggleRow}>
                        <span className="grow stack"><b>Strip</b><span>The board and each hand with its equity, as on the phone</span></span>
                        <Switch checked onChange={(v) => toggle('runout', v, 'strip')} label="Strip" disabled={disabled || !read} />
                    </label>
                ) : (
                    <>
                        <label className={styles.toggleRow}>
                            <span className="grow stack"><b>Player plates</b><span>Both hands with equity, the winner lit on the river</span></span>
                            <Switch checked={has('players')} onChange={(v) => toggle('players', v)} label="Player plates" disabled={disabled || !read} />
                        </label>
                        <label className={styles.toggleRow}>
                            <span className="grow stack"><b>Runout</b><span>The board, each card as it’s dealt</span></span>
                            <Switch checked={has('runout')} onChange={(v) => toggle('runout', v)} label="Runout" disabled={disabled || !read} />
                        </label>
                    </>
                )}
            </div>
        </div>
    );
}

const STAMPS = ['WIN', 'BAD BEAT', 'COOLER', 'DOUBLED UP', 'SHIP IT', 'HERO CALL', 'ALL IN', 'ELIMINATED'];

export function StampPanel({ doc, read, clip, disabled, onDoc, onSelect }: {
    doc: ReelDoc; read: ReadResult | null; clip: number; disabled: boolean; onDoc: (fn: (d: ReelDoc) => ReelDoc) => void; onSelect: (id: string | null) => void;
}) {
    const [custom, setCustom] = useState('');
    const current = doc.layers.find((l) => l.kind === 'stamp') ?? null;
    /** One stamp per reel: a new word keeps the old one's place and timing; a first one goes from the river to the end. */
    const setStamp = (text: string | null) => {
        const from = Math.round(Math.min(Math.max(0, clip - 1), read?.reveals.river?.t ?? clip * 0.75) * 10) / 10;
        const layer: ReelLayer | null = !text ? null
            : current ? { ...current, text }
                : { id: layerId(), kind: 'stamp', text, from, until: clip, y: 0.56, animation: 'pop' };
        onDoc((d) => ({ ...d, layers: [...d.layers.filter((l) => l.kind !== 'stamp'), ...(layer ? [layer] : [])] }));
        onSelect(layer?.id ?? null);
    };
    const applyCustom = () => { const t = custom.trim().toUpperCase(); if (t) { setStamp(t.slice(0, 16)); setCustom(''); } };
    return (
        <div className={styles.panel}>
            <Head overline="Stamp" title="Result stamp" sub="One word over the result, in your secondary colour. Drag it on the reel to move it; set when it shows in the inspector." />
            <div className={styles.chips}>
                <button type="button" className="pill" aria-pressed={!current} onClick={() => setStamp(null)} disabled={disabled}>None</button>
                {STAMPS.map((s) => <button key={s} type="button" className="pill" aria-pressed={current?.text === s} onClick={() => setStamp(s)} disabled={disabled}>{s}</button>)}
            </div>
            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Your own</h3>
                <div className="row gap-8">
                    <input className="input grow" value={custom} maxLength={16} placeholder="NICE HAND" onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(); }} disabled={disabled} aria-label="Your own stamp" />
                    <button type="button" className="btn btn-secondary btn-s" onClick={applyCustom} disabled={disabled || !custom.trim()}>Use</button>
                </div>
            </section>
            {current ? (
                <button type="button" className={styles.listRow} onClick={() => onSelect(current.id)}>
                    <Icon name="trophy" />
                    <span className="grow">{current.text}</span>
                    <span className="num text-3">{span(current)}</span>
                </button>
            ) : null}
        </div>
    );
}

export function AutoPanel({ read, doc, disabled, onLayout }: {
    read: ReadResult | null; doc: ReelDoc; disabled: boolean; onLayout: (keepOwn: boolean) => void;
}) {
    const [keep, setKeep] = useState(true);
    const won = read?.equity?.winner === 'near';
    const own = doc.layers.filter((l) => l.kind === 'image' || l.kind === 'action' || (l.kind === 'text' && l.id !== doc.hookId)).length;
    const parts: { icon: IconName; title: string; detail: string }[] = [
        { icon: 'type', title: 'The hook', detail: `“${hookIdeas(read)[0]}” for the first 2.4 s` },
        { icon: 'users', title: 'Player plates', detail: 'At the top, the whole clip' },
        { icon: 'layers', title: 'The runout', detail: 'At the bottom, each card as it’s dealt' },
        ...(won ? [
            { icon: 'type' as const, title: 'A line for the river', detail: '“And then the river…”' },
            { icon: 'trophy' as const, title: 'A WIN stamp', detail: 'From the river to the end' },
        ] : []),
    ];
    return (
        <div className={styles.panel}>
            <Head overline="Auto" title="Auto layout" sub="Lays the reel out the way creators cut hand reels, clear of every app’s buttons. Everything it places is an ordinary layer you can move, retime or delete." />
            <div className={styles.list}>
                {parts.map((p) => (
                    <div key={p.title} className={styles.autoRow}>
                        <Icon name={p.icon} />
                        <span className="grow stack"><b>{p.title}</b><span>{p.detail}</span></span>
                    </div>
                ))}
            </div>
            <div className={`card ${styles.toggles}`}>
                <label className={styles.toggleRow}>
                    <span className="grow stack"><b>Keep what I added</b><span>{own ? `${own} text${own === 1 ? '' : 's'}, pictures or actions stay` : 'Your own texts, pictures and actions stay'}</span></span>
                    <Switch checked={keep} onChange={setKeep} label="Keep what I added" />
                </label>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => onLayout(keep)} disabled={disabled || !read}><Icon name="wand" />Lay out again</button>
            <span className="body-s">{read ? 'It replaces the hook, plates, runout and stamp. ⌘Z puts them back.' : 'Auto layout works from the hand, once it’s in.'}</span>
        </div>
    );
}

const LAYOUT_NAME: Record<string, string> = { spotlight: 'Spotlight', black: 'Black', brand: 'Brand', gradient: 'Gradient', card: 'Card', lower: 'Lower third', poster: 'Poster', split: 'Split', neon: 'Neon' };

/**
 * The reel's End card tool (Figma 277:5702, "From a reel"): on or off, the card
 * it ends on, and Edit end card into the end card editor — for every reel (the
 * brand's card) or just this one (a copy on the reel, ReelDoc.endCardDesign).
 */
export function EndCardPanel({ doc, profile, onDoc, onShow }: { doc: ReelDoc; profile: EditorProfile; onDoc: (fn: (d: ReelDoc) => ReelDoc) => void; onShow: () => void }) {
    const { id } = useParams<{ id: string }>();
    const own = !!doc.endCardDesign;
    const [scope, setScope] = useState<'every' | 'reel'>(own ? 'reel' : 'every');
    const hasDesign = own || !!profile.endCardDesign;
    const design = designFor({ endCardDesign: profile.endCardDesign ?? null }, doc.endCardDesign);
    const seconds = hasDesign ? design.duration : doc.endCardSeconds;
    const moving = CARD_ELEMENTS.filter((k) => design.anims[k].in !== 'fade' || design.anims[k].loop !== 'none').length + design.extras.length;
    return (
        <div className={styles.panel}>
            <Head overline="End card" title="How the reel ends" sub="After the clip, your card: avatar, handle and a call to action." />
            <div className={`card ${styles.toggles}`}>
                <label className={styles.toggleRow}>
                    <span className="grow stack"><b>End on your card</b><span>{doc.endCard ? `${seconds} s after the clip` : 'The reel ends with the clip'}</span></span>
                    <Switch checked={doc.endCard} onChange={(v) => onDoc((d) => ({ ...d, endCard: v }))} label="End card" />
                </label>
            </div>
            {doc.endCard ? (
                <>
                    <section className={styles.section}>
                        <h3 className={styles.sectionTitle}>Your card{own ? <span className="badge">Just this reel</span> : null}</h3>
                        <div className={styles.endCardSummary}>
                            <span className={styles.endAvatar} style={{ background: profile.primary }}>{(profile.handle || '♠').charAt(0).toUpperCase()}</span>
                            <div className="grow stack">
                                <b>{profile.handle ? `@${profile.handle}` : 'No handle yet'}</b>
                                <span className="body-s">{LAYOUT_NAME[profile.endCard] ?? profile.endCard} · “{profile.cta}”</span>
                                {hasDesign ? <span className="body-s">{[design.music?.name, moving ? `${moving} animated` : null].filter(Boolean).join(' · ') || 'Fades in, silent'}</span> : null}
                            </div>
                        </div>
                        {!profile.handle ? <p className={styles.warnLine}><Icon name="alert" />Add your handle in Brand kit so the card says who you are.</p> : null}
                        <Link href={`/end-card?reel=${encodeURIComponent(id)}&scope=${scope}`} className="btn btn-primary btn-s"><Icon name="wand" />Edit end card</Link>
                        <span className={styles.sectionTitle}>The change is for</span>
                        <div className="seg">
                            <button type="button" aria-pressed={scope === 'every'} onClick={() => setScope('every')}>Every reel</button>
                            <button type="button" aria-pressed={scope === 'reel'} onClick={() => setScope('reel')}>Just this reel</button>
                        </div>
                        <span className="body-s">{scope === 'reel' ? 'Just this reel copies your card into this reel and changes it there. Brand kit stays as it is.' : 'Changes your brand’s card, so every reel ends on it.'}</span>
                        <div className="row gap-8">
                            <button type="button" className="btn btn-secondary btn-s" onClick={onShow}><Icon name="play" />Show it</button>
                            {own ? <button type="button" className="btn btn-ghost btn-s" onClick={() => onDoc((d) => ({ ...d, endCardDesign: undefined }))}>Use the brand’s card again</button> : null}
                        </div>
                    </section>
                </>
            ) : null}
        </div>
    );
}

export function SafePanel({ safeArea, onSafeArea, issues, onFix, onSelect }: {
    safeArea: SafeArea; onSafeArea: (s: SafeArea) => void; issues: SafeIssue[]; onFix: (i: SafeIssue) => void; onSelect: (id: string) => void;
}) {
    return (
        <div className={styles.panel}>
            <Head overline={`Safe area${issues.length ? ` · ${issues.length}` : ''}`} title="Clear of the apps’ buttons" sub="TikTok, Reels and Shorts draw their own captions and buttons over a reel. Keep text and the hand out from under them." />
            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Show on the reel</h3>
                <div className="seg">
                    {PLATFORM_ZONES.map((p) => <button key={p.id} type="button" aria-pressed={safeArea === p.id} onClick={() => onSafeArea(p.id)}>{p.short}</button>)}
                    <button type="button" aria-pressed={safeArea === 'off'} onClick={() => onSafeArea('off')}>Off</button>
                </div>
            </section>
            {issues.length ? issues.map((i) => (
                <div key={i.layer.id} className={styles.issue}>
                    <Icon name="alert" />
                    <div className="grow stack gap-4">
                        <button type="button" className={styles.issueTitle} onClick={() => onSelect(i.layer.id)}>{layerName(i.layer)} {i.layer.kind === 'players' ? 'are' : 'is'} under the {hitText(i.hits)}</button>
                        <span>{issueText(i)}</span>
                    </div>
                    <button type="button" className="btn btn-secondary btn-s" onClick={() => onFix(i)}>{i.centre ? 'Move it back' : i.y != null && i.y < i.box.y + i.box.h / 2 ? 'Move it up' : 'Move it'}</button>
                </div>
            )) : (
                <div className={styles.allClear}><Icon name="check" />Everything is clear of TikTok, Reels and Shorts.</div>
            )}
        </div>
    );
}
