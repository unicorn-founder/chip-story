'use client';

// src/components/brand/BrandKit.tsx
//
// Brand kit (Figma "Web · Brand kit"): the creator, colours, reel style, end
// card and sound every reel is signed with, with a live preview beside them.
// Every change saves by itself (creator_profiles, through the save action) and
// the header says when it has. Kits being drawn are polled every 5 s with the
// browser client until they're ready or failed; "Use it when it's ready" makes
// one the default the moment it is.

import Link from 'next/link';
import { track } from '@/lib/analytics';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import type { CreatorProfile, Kit } from '@/lib/data/profile';
import type { RenderProfile } from '@/lib/reel/render';
import { CARD_ELEMENTS, normalizeDesign } from '@/lib/reel/end-card';
import { createClient } from '@/lib/supabase/browser';
import { Switch, useToast } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { CHECKOUT } from '@/components/ui/Upgrade';
import {
    BUILT_IN_KEY, BUILT_IN_STYLES, DENSITY_STOPS, END_CARD_NAME, END_CARD_ORDER, SOUND_STOPS, SUGGESTED_PAIRS,
    cleanHandle, kitFromRow, nearestStop, normalizeHex, onColor, piecesDone, type ProfilePatch,
} from './brand';
import { BrandChatDialog } from './BrandChatDialog';
import { CreateStyleDialog } from './CreateStyleDialog';
import { EndCardTile } from './EndCardTile';
import { RenderedPreview } from './RenderedPreview';
import { MissingTableBanner, SaveStatus, useProfileSave } from './save';
import s from './BrandKit.module.css';

type Brand = Omit<CreatorProfile, 'saved' | 'reelLang' | 'currency' | 'notify'>;

const brandOf = (p: CreatorProfile): Brand => ({
    handle: p.handle, avatarUrl: p.avatarUrl, platforms: p.platforms, cta: p.cta, primary: p.primary, secondary: p.secondary,
    endCard: p.endCard, endCardOn: p.endCardOn, badgeOn: p.badgeOn, kitId: p.kitId, density: p.density, sounds: p.sounds, endCardDesign: p.endCardDesign,
});

/** "3 s · Neon Nights · 4 animations": what the end card editor has made of the card. */
function cardMeta(b: Brand): string {
    const d = normalizeDesign(b.endCardDesign);
    const moving = CARD_ELEMENTS.filter((k) => d.anims[k].in !== 'fade' || d.anims[k].loop !== 'none').length + d.extras.length;
    return [`${d.duration} s after the clip`, d.music?.name, moving ? `${moving} animated` : null].filter(Boolean).join(' · ');
}

const POLL_MS = 5000;
const SOUND_PACK = ['Pop', 'Whoosh', 'Card reveal', 'Impact', 'Riser', 'Win', 'Lose'];

// Which built-in style was picked, per browser (a profile stores only a kit id).
const builtInListeners = new Set<() => void>();
function readBuiltIn(): string {
    try { return localStorage.getItem(BUILT_IN_KEY) ?? BUILT_IN_STYLES[0].name; } catch { return BUILT_IN_STYLES[0].name; }
}
function writeBuiltIn(name: string) {
    try { localStorage.setItem(BUILT_IN_KEY, name); } catch { /* private mode: it just isn't remembered */ }
    builtInListeners.forEach((l) => l());
}
const subscribeBuiltIn = (l: () => void) => { builtInListeners.add(l); return () => { builtInListeners.delete(l); }; };

/** The photo cropped to its centre square, 400 px, as a JPEG (the phone's keepAvatar). */
async function squareJpeg(file: File): Promise<Blob> {
    const img = await createImageBitmap(file);
    const side = Math.min(img.width, img.height);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 400;
    canvas.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 400, 400);
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', 0.85));
}

export interface BrandKitProps {
    userId: string;
    fallbackInitial: string;
    profile: CreatorProfile;
    kits: Kit[];
    styleUsed: number;
    allowance: number;
    /** "Dec 1": when the monthly allowance starts again. */
    resetsOn: string;
    /** Pro (paid). On the Free plan the built-in styles and existing kits stay; making a new one is Pro's. */
    pro: boolean;
}

export function BrandKit({ userId, fallbackInitial, profile, kits: initialKits, styleUsed, allowance, resetsOn, pro }: BrandKitProps) {
    const toast = useToast();
    const saver = useProfileSave();
    const [brand, setBrand] = useState<Brand>(() => brandOf(profile));
    const brandRef = useRef(brand);
    const [kits, setKits] = useState(initialKits);
    const [used, setUsed] = useState(styleUsed);
    const [dialog, setDialog] = useState<{ kind: 'style'; kitId: string | null; prompt?: string } | { kind: 'chat' } | null>(null);
    const [useWhenReady, setUseWhenReady] = useState<string | null>(null);
    const pendingUse = useRef<string | null>(null);
    const [tab, setTab] = useState<'reel' | 'end'>('reel');
    const [playKey, setPlayKey] = useState(0);
    const [uploading, setUploading] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const builtIn = useSyncExternalStore(subscribeBuiltIn, readBuiltIn, () => BUILT_IN_STYLES[0].name);

    // Until the row exists, the first save sends every field, so the row holds what the page shows.
    const sentAll = useRef(profile.saved);

    const { save } = saver;
    /** Applies a change to the page and saves it. */
    const update = useCallback((patch: ProfilePatch) => {
        const next = { ...brandRef.current, ...patch } as Brand;
        brandRef.current = next;
        setBrand(next);
        save(sentAll.current ? patch : next);
        sentAll.current = true;
    }, [save]);

    // Follows kits being drawn until each is ready or failed.
    const drawing = kits.filter((k) => k.status === 'drawing').map((k) => k.id).join(',');
    useEffect(() => {
        if (!drawing) return;
        let stopped = false;
        const supabase = createClient();
        const tick = async () => {
            const { data, error } = await supabase.from('reel_kits').select('id, name, prompt, status, progress, pieces, error, created_at').in('id', drawing.split(','));
            if (stopped || error || !data) return;
            const fresh = data.map(kitFromRow);
            setKits((all) => all.map((k) => fresh.find((f) => f.id === k.id) ?? k));
            for (const f of fresh) {
                if (f.status === 'drawing') continue;
                if (f.status === 'ready' && pendingUse.current === f.id) {
                    pendingUse.current = null;
                    setUseWhenReady(null);
                    update({ kitId: f.id });
                    toast({ kind: 'success', message: `${f.name} is ready and is your default style now` });
                } else if (f.status === 'ready') {
                    toast({ kind: 'success', message: `${f.name} is ready` });
                } else {
                    if (pendingUse.current === f.id) { pendingUse.current = null; setUseWhenReady(null); }
                    toast({ kind: 'error', message: `${f.name === 'New style' ? 'Your new style' : f.name} couldn’t be drawn` });
                }
            }
        };
        void tick();
        const timer = setInterval(() => void tick(), POLL_MS);
        return () => { stopped = true; clearInterval(timer); };
    }, [drawing, update, toast]);

    async function onAvatar(e: ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setUploading(true);
        try {
            const blob = await squareJpeg(file);
            const supabase = createClient();
            const path = `avatars/${userId}/${Date.now()}.jpg`;
            const { error } = await supabase.storage.from('chip-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
            if (error) throw error;
            update({ avatarUrl: supabase.storage.from('chip-photos').getPublicUrl(path).data.publicUrl });
        } catch (err) {
            console.warn('[brand] avatar upload failed', err);
            toast({ kind: 'error', message: 'Photos can’t be uploaded yet. Your initial stays for now.' });
        } finally {
            setUploading(false);
        }
    }

    function onStarted(kitId: string, prompt: string) {
        setKits((all) => [{ id: kitId, name: 'New style', prompt, status: 'drawing', progress: { done: 0, total: 10 }, pieces: {}, error: null, createdAt: new Date().toISOString() }, ...all]);
        setUsed((n) => n + 1);
        setDialog({ kind: 'style', kitId });
    }

    function onUse(kitId: string) {
        const kit = kits.find((k) => k.id === kitId);
        if (kit?.status === 'ready') {
            update({ kitId });
            toast({ kind: 'success', message: `${kit.name} is your default style` });
            setDialog(null);
        } else {
            pendingUse.current = kitId;
            setUseWhenReady(kitId);
        }
    }

    const initial = (brand.handle.charAt(0) || fallbackInitial).toUpperCase();
    const left = Math.max(0, allowance - used);
    const selectedKit = brand.kitId ? kits.find((k) => k.id === brand.kitId) ?? null : null;
    const styleName = selectedKit?.name ?? builtIn;
    const density = nearestStop(DENSITY_STOPS, brand.density);
    const sounds = nearestStop(SOUND_STOPS, brand.sounds);
    // The end card is drawn in the style kit its design names, when that kit is one of these.
    const cardKit = kits.find((k) => k.id === normalizeDesign(brand.endCardDesign).kitId) ?? null;
    const render: RenderProfile = useMemo(() => ({
        handle: brand.handle, platforms: brand.platforms, cta: brand.cta, primary: brand.primary, secondary: brand.secondary, endCard: brand.endCard, badgeOn: brand.badgeOn,
        avatarUrl: brand.avatarUrl, endCardDesign: brand.endCardDesign, kit: cardKit ? { id: cardKit.id, pieces: cardKit.pieces } : null,
    }), [brand.handle, brand.platforms, brand.cta, brand.primary, brand.secondary, brand.endCard, brand.badgeOn, brand.avatarUrl, brand.endCardDesign, cardKit]);
    const dialogKit = dialog?.kind === 'style' && dialog.kitId ? kits.find((k) => k.id === dialog.kitId) ?? null : null;

    return (
        <>
            <header className="page-head">
                <div className="titles">
                    <span className="overline">Brand kit</span>
                    <h1 className="h-1">Your brand</h1>
                    <p className="body-l">Every reel you make is signed with this: your handle, your colours, your style and the card it ends on.</p>
                </div>
                <div className={s.headActions}>
                    <SaveStatus state={saver.state} onRetry={saver.retry} />
                    <button type="button" className="btn btn-secondary" onClick={() => setDialog({ kind: 'chat' })}><Icon name="sparkles" /> Describe your brand</button>
                </div>
            </header>
            <MissingTableBanner show={saver.missingTable} />

            <div className={s.columns}>
                <div className={s.sections}>
                    <section className={`card ${s.section}`} aria-labelledby="brand-creator">
                        <SectionHead id="brand-creator" title="Creator" sub="Shown on the handle badge and the end card of every reel." />
                        <div className="row gap-16">
                            <span className={s.avatar} style={brand.avatarUrl ? { backgroundImage: `url(${JSON.stringify(brand.avatarUrl)})` } : { background: brand.primary, color: onColor(brand.primary) }} role="img" aria-label="Profile photo">
                                {brand.avatarUrl ? null : initial}
                            </span>
                            <div className="stack gap-6">
                                <span className={s.rowTitle}>Profile photo</span>
                                <div className="row gap-8">
                                    <button type="button" className="btn btn-secondary btn-s" onClick={() => fileRef.current?.click()} disabled={uploading}>
                                        {uploading ? <span className="spinner" /> : <Icon name="upload" />} Upload
                                    </button>
                                    {brand.avatarUrl ? <button type="button" className="btn btn-ghost btn-s" onClick={() => update({ avatarUrl: null })}>Remove</button> : null}
                                    <input ref={fileRef} type="file" accept="image/*" hidden onChange={onAvatar} />
                                </div>
                            </div>
                        </div>
                        <div className="form-row">
                            <label className="field">
                                <span className="label">Handle</span>
                                <input className="input" value={brand.handle ? `@${brand.handle}` : ''} placeholder="@yourhandle" maxLength={41} onChange={(e) => update({ handle: cleanHandle(e.target.value) })} autoComplete="off" spellCheck={false} />
                            </label>
                            <label className="field">
                                <span className="label">Under the handle</span>
                                <input className="input" value={brand.platforms} placeholder="Twitch · YouTube" maxLength={60} onChange={(e) => update({ platforms: e.target.value })} />
                            </label>
                        </div>
                        <label className="field">
                            <span className="label">Call to action</span>
                            <input className="input" value={brand.cta} placeholder="Follow for more poker" maxLength={60} onChange={(e) => update({ cta: e.target.value })} />
                        </label>
                        <ToggleRow title="Handle badge on every reel" sub="Top left, in your primary colour" checked={brand.badgeOn} onChange={(v) => update({ badgeOn: v })} />
                    </section>

                    <section className={`card ${s.section}`} aria-labelledby="brand-colours">
                        <SectionHead id="brand-colours" title="Colours" sub="Your two brand colours. Reels and end cards use them instead of the style’s own." />
                        <div className="form-row">
                            <Colour label="Primary" sub="Hook, handle badge, end-card button" value={brand.primary} onChange={(v) => update({ primary: v })} />
                            <Colour label="Key moments" sub="Event and key-moment boxes" value={brand.secondary} onChange={(v) => update({ secondary: v })} />
                        </div>
                        <div className="row gap-8">
                            <span className="body-s" style={{ marginRight: 4 }}>Try</span>
                            {SUGGESTED_PAIRS.map(([a, b]) => (
                                <button
                                    key={a + b}
                                    type="button"
                                    className={s.pair}
                                    aria-pressed={brand.primary === a && brand.secondary === b}
                                    aria-label={`Use ${a} and ${b}`}
                                    title={`${a} · ${b}`}
                                    onClick={() => update({ primary: a, secondary: b })}
                                >
                                    <span style={{ background: a }} /><span style={{ background: b }} />
                                </button>
                            ))}
                        </div>
                    </section>

                    <section className={`card ${s.section}`} aria-labelledby="brand-style">
                        <SectionHead id="brand-style" title="Reel style" sub="The whole look of a reel: board, player plates, callouts, stickers. New reels start in your default." />
                        <Slider label="How busy" value={brand.density} valueLabel={density.label} ticks={['Clean', 'Balanced', 'Loud']} onChange={(v) => update({ density: v })} />
                        <p className="body-s" style={{ marginTop: -8 }}>{density.hint}</p>
                        <span className="overline muted">Your styles</span>
                        <div className={s.styles}>
                            {kits.map((k) => (
                                <KitTile
                                    key={k.id}
                                    kit={k}
                                    selected={brand.kitId === k.id}
                                    onPick={() => (k.status === 'ready' ? update({ kitId: k.id }) : setDialog({ kind: 'style', kitId: k.id }))}
                                />
                            ))}
                            {BUILT_IN_STYLES.map((b) => {
                                const selected = !brand.kitId && builtIn === b.name;
                                return (
                                    <button key={b.name} type="button" className={s.styleTile} aria-pressed={selected} onClick={() => { writeBuiltIn(b.name); if (brand.kitId) update({ kitId: null }); }}>
                                        <span className={s.styleArt} style={{ background: b.bg }}><span className={s.styleWord}>{b.word}</span></span>
                                        <span className={s.styleName}>{b.name}{selected ? <span className="badge">Default</span> : null}</span>
                                        <span className="body-s">Built in</span>
                                    </button>
                                );
                            })}
                            {pro ? (
                                <button type="button" className={s.createTile} onClick={() => setDialog({ kind: 'style', kitId: null })} disabled={left === 0}>
                                    <Icon name="sparkles" />
                                    <b>Create a style</b>
                                    <span>Describe a look, we draw the whole set</span>
                                    <span className={left ? 'badge solid' : 'badge'}>{left ? `${left} of ${allowance} left` : `More on ${resetsOn}`}</span>
                                </button>
                            ) : (
                                <Link href={CHECKOUT} onClick={() => track('Go Pro Click', { from: 'brand kit' })} className={s.createTile}>
                                    <Icon name="sparkles" />
                                    <b>Create a style</b>
                                    <span>Describe a look, we draw the whole set</span>
                                    <span className="badge solid"><Icon name="lock" />Pro</span>
                                </Link>
                            )}
                        </div>
                    </section>

                    <section className={`card ${s.section}`} aria-labelledby="brand-end">
                        <SectionHead id="brand-end" title="End card" sub="Every reel ends on it: your photo, handle and call to action, in your colours." />
                        <div className={s.endCards} role="radiogroup" aria-label="End card layout">
                            {END_CARD_ORDER.map((layout) => (
                                <button
                                    key={layout}
                                    type="button"
                                    role="radio"
                                    aria-checked={brand.endCard === layout}
                                    className={s.endCard}
                                    onClick={() => { update({ endCard: layout }); setTab('end'); setPlayKey((n) => n + 1); }}
                                >
                                    <span className={s.endCardArt}><EndCardTile layout={layout} primary={brand.primary} secondary={brand.secondary} /></span>
                                    <span>{END_CARD_NAME[layout]}</span>
                                </button>
                            ))}
                        </div>
                        <div className={`row gap-8 ${s.endActions}`}>
                            <Link href="/end-card" className="btn btn-primary btn-s"><Icon name="wand" /> Edit end card</Link>
                            <button type="button" className="btn btn-secondary btn-s" onClick={() => setDialog({ kind: 'chat' })}><Icon name="sparkles" /> Describe it</button>
                            <span className="grow" />
                            <span className={s.meta}>{cardMeta(brand)}</span>
                        </div>
                        <ToggleRow title="Every reel ends on it" sub="Added after the clip; you can still take it off one reel" checked={brand.endCardOn} onChange={(v) => update({ endCardOn: v })} />
                    </section>

                    <section className={`card ${s.section}`} aria-labelledby="brand-sound">
                        <SectionHead id="brand-sound" title="Sound" sub="Effects auto edit adds on the big moments: the flop, the all-in, the river, the win." />
                        <Slider label="Sound effects" value={brand.sounds} valueLabel={sounds.label} ticks={['Fewer', 'Balanced', 'More']} onChange={(v) => update({ sounds: v })} />
                        <span className="overline muted">{selectedKit ? `${selectedKit.name} sound pack` : 'Built-in sound pack'}</span>
                        <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
                            {SOUND_PACK.map((name) => <span key={name} className={s.soundChip}><Icon name="music" size={12} /> {name}</span>)}
                        </div>
                    </section>
                </div>

                <aside className={`card ${s.preview}`} aria-label="Preview">
                    <div className="row gap-8">
                        <h2 className="h-4 grow">Preview</h2>
                        <div className="seg" role="group" aria-label="Show">
                            <button type="button" aria-pressed={tab === 'reel'} onClick={() => setTab('reel')}>Reel</button>
                            <button type="button" aria-pressed={tab === 'end'} onClick={() => setTab('end')}>End card</button>
                        </div>
                    </div>
                    <div className={s.stage}>
                        <RenderedPreview kind={tab} profile={render} playKey={tab === 'end' ? playKey : 0} label={tab === 'reel' ? 'A reel with your handle badge and colours' : `${END_CARD_NAME[brand.endCard]} end card`} />
                    </div>
                    <p className="body-s">
                        {styleName} style · your colours · {brand.handle ? `handle badge ${brand.badgeOn ? 'on' : 'off'}` : 'add a handle for the badge'}
                    </p>
                    <div className={s.endsOn}>
                        <span className={s.endsThumb}><RenderedPreview kind="end" profile={render} label={`${END_CARD_NAME[brand.endCard]} end card`} /></span>
                        <div className="grow stack">
                            <span className="overline muted">Ends on</span>
                            <span className={s.rowTitle}>{END_CARD_NAME[brand.endCard]} end card</span>
                            <span className="body-s">{brand.endCardOn ? '3 s after every reel' : 'Off · reels end on the clip'}</span>
                        </div>
                        <button type="button" className="btn btn-secondary btn-s" onClick={() => { setTab('end'); setPlayKey((n) => n + 1); }}><Icon name="play" /> Play</button>
                    </div>
                </aside>
            </div>

            <CreateStyleDialog
                open={dialog?.kind === 'style'}
                onClose={() => setDialog(null)}
                kit={dialogKit}
                allowance={allowance}
                used={used}
                resetsOn={resetsOn}
                isDefault={!!dialogKit && brand.kitId === dialogKit.id}
                useWhenReady={!!dialogKit && useWhenReady === dialogKit.id}
                onStarted={onStarted}
                onUse={onUse}
                onCompose={(prompt) => setDialog({ kind: 'style', kitId: null, prompt })}
                initialPrompt={dialog?.kind === 'style' ? dialog.prompt : undefined}
                pro={pro}
            />
            <BrandChatDialog open={dialog?.kind === 'chat'} onClose={() => setDialog(null)} look={render} onChange={update} />
        </>
    );
}

function SectionHead({ id, title, sub }: { id: string; title: string; sub: string }) {
    return (
        <header className="stack gap-4">
            <h2 id={id} className="h-3">{title}</h2>
            <p className="body-s">{sub}</p>
        </header>
    );
}

function ToggleRow({ title, sub, checked, onChange }: { title: string; sub: string; checked: boolean; onChange: (v: boolean) => void }) {
    return (
        <div className={s.toggleRow}>
            <div className="grow stack">
                <span className={s.rowTitle}>{title}</span>
                <span className="body-s">{sub}</span>
            </div>
            <Switch checked={checked} onChange={onChange} label={title} />
        </div>
    );
}

function Colour({ label, sub, value, onChange }: { label: string; sub: string; value: string; onChange: (hex: string) => void }) {
    // What's typed in the hex field until it is a colour; the picker and the saved value stay in step.
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <div className={s.colour}>
            <label className={s.swatch} style={{ background: value }}>
                <input type="color" value={value.toLowerCase()} onChange={(e) => { setDraft(null); onChange(e.target.value.toUpperCase()); }} aria-label={`${label} colour`} />
            </label>
            <div className="grow stack" style={{ minWidth: 0 }}>
                <span className={s.rowTitle}>{label}</span>
                <span className="body-s">{sub}</span>
            </div>
            <input
                className={s.hex}
                value={draft ?? value}
                maxLength={7}
                spellCheck={false}
                aria-label={`${label} hex value`}
                aria-invalid={draft !== null && !normalizeHex(draft)}
                onChange={(e) => {
                    setDraft(e.target.value);
                    const hex = normalizeHex(e.target.value);
                    if (hex) onChange(hex);
                }}
                onBlur={() => setDraft(null)}
            />
        </div>
    );
}

function Slider({ label, value, valueLabel, ticks, onChange }: { label: string; value: number; valueLabel: string; ticks: [string, string, string]; onChange: (v: number) => void }) {
    return (
        <div className="stack gap-10">
            <div className="row gap-8">
                <span className={`${s.rowTitle} grow`}>{label}</span>
                <span className={s.sliderValue}>{valueLabel}</span>
            </div>
            <input
                type="range"
                className={s.range}
                min={0}
                max={1}
                step={0.01}
                value={value}
                aria-label={label}
                aria-valuetext={valueLabel}
                style={{ ['--fill' as string]: `${value * 100}%` }}
                onChange={(e) => onChange(Number(e.target.value))}
            />
            <div className={s.ticks}>
                {ticks.map((t) => <span key={t} className={t === valueLabel ? s.tickOn : undefined}>{t}</span>)}
            </div>
        </div>
    );
}

function KitTile({ kit, selected, onPick }: { kit: Kit; selected: boolean; onPick: () => void }) {
    const art = kit.pieces.endcard ?? kit.pieces.board ?? kit.pieces.mascot;
    const name = kit.status === 'drawing' && kit.name === 'New style' ? 'Drawing…' : kit.name;
    return (
        <button type="button" className={s.styleTile} aria-pressed={selected} onClick={onPick} title={kit.prompt}>
            <span
                className={`${s.styleArt} ${s.kitArt} ${kit.pieces.endcard ? s.cover : ''}`}
                style={art ? { backgroundImage: `url(${JSON.stringify(art)})` } : undefined}
            >
                {kit.status === 'drawing' ? (
                    <span className={s.drawing}>
                        <span className="spinner" />
                        <span>{piecesDone(kit)} of 9</span>
                        <span className={s.drawBar}><span style={{ width: `${((kit.progress?.done ?? 0) / Math.max(1, kit.progress?.total ?? 10)) * 100}%` }} /></span>
                    </span>
                ) : null}
                {kit.status === 'failed' ? <span className={s.failed}><Icon name="alert-circle" /> Couldn’t be drawn</span> : null}
            </span>
            <span className={s.styleName}>{name}{selected ? <span className="badge">Default</span> : null}</span>
            <span className="body-s">
                {kit.status === 'ready' ? '9 pieces · yours' : kit.status === 'drawing' ? 'About a minute' : 'Open to try again'}
            </span>
        </button>
    );
}
