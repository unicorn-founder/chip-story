'use client';

// src/components/editor/ReplayLookPanel.tsx
//
// The Table tool of a table replay (Figma "Web 4 · Editor — Table & cards",
// 351:2622; "Web 5 · players", 352:2930; "Web 6 · sounds", 352:3867): everything
// on the table is the player's to change — the felt, the rail, the room, the
// plates and the action colours; the cards' suit colours and backs; every
// seat's name (a named seat shows its initials); and the sound and volume of
// each moment of the hand. Each change is one edit on the undo stack.
//
// Draw your own: the felt, the room and the card backs can be drawn from a
// few words with Nano Banana (backend hand/image, the same drawing the chat's
// stickers and the style kits use, one drawing each), and a style kit the
// player already made dresses the whole table at once: its card back, and its
// palette on the felt, rail, room and card backs (replay-doc.ts kitLook).

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/client';
import { callBackend } from '@/lib/backend';
import type { Kit } from '@/lib/data/profile';
import { SOUND_EFFECTS, soundEffect } from '@/lib/reel/end-card';
import { CUE_KINDS, lookOf, seatName, type CueKind, type ReplayDoc, type ReplayLook } from '@/lib/reel/replay';
import { kitLook } from '@/lib/reel/replay-doc';
import editor from './editor.module.css';
import styles from './replay.module.css';

export type LookTab = 'table' | 'cards' | 'players' | 'sounds';

const FELTS: [string, string, string][] = [
    ['Brand', '#7658FA', '#4E2ECE'], ['Green', '#35AC72', '#0E6640'], ['Blue', '#3A5BD9', '#1B2E7A'],
    ['Red', '#C8343C', '#7A1820'], ['Black', '#3A3A44', '#121218'], ['Teal', '#2BB3B8', '#0E5F66'],
];
const RAILS: [string, string][] = [['Black', '#0B0B0E'], ['Wood', '#5A3822'], ['Cream', '#E9E2D0'], ['Brand', '#5D3BE7'], ['Wine', '#7A1F2B']];
const ROOMS: [string, string, string][] = [['Night', '#0C0C16', '#181334'], ['Midnight', '#0A1230', '#152457'], ['Black', '#000000', '#0D0D10'], ['Smoke', '#1C1C22', '#33333D']];
const BACKS: [string, string][] = [['Brand', '#5D3BE7'], ['Red', '#B3261E'], ['Blue', '#1F6FEB'], ['Black', '#111114'], ['Green', '#16924A']];

/** A colour darker (f < 1) or lighter (f > 1), for an edge picked from one colour. */
function tone(hex: string, f: number): string {
    const v = parseInt(hex.replace('#', ''), 16);
    const c = (x: number) => Math.min(255, Math.round(x * f)).toString(16).padStart(2, '0');
    return `#${c((v >> 16) & 255)}${c((v >> 8) & 255)}${c(v & 255)}`;
}

export function ReplayLookPanel({ replay, tab: initialTab = 'table', kits = [], demo = false, onChange }: { replay: ReplayDoc; tab?: LookTab; kits?: Kit[]; demo?: boolean; onChange: (next: ReplayDoc) => void }) {
    const [tab, setTab] = useState<LookTab>(initialTab);
    const look = lookOf(replay);
    const setLook = (patch: Partial<ReplayLook>) => onChange({ ...replay, look: { ...replay.look, ...patch } });
    const changed = Object.keys(replay.look ?? {}).length > 0;
    // The player's style kits, each read into a whole table look (a kit made in this visit has no palette yet: its card back alone).
    const kitTables = kits.filter((k) => k.status === 'ready' && k.pieces.cardBack).map((kit) => {
        const url = kit.pieces.cardBack;
        const dress: Partial<ReplayLook> = { backImage: url, ...(kit.def ? kitLook(kit.def) : {}) };
        return { kit, url, dress };
    });

    return (
        <div className={editor.panel}>
            <div className={editor.panelHead}>
                <span className="overline">Table</span>
                <h2 className={`h-3 ${editor.panelTitle}`}>How the table looks</h2>
            </div>
            <div className={`seg ${styles.tabs}`} role="group" aria-label="Table settings">
                {(['table', 'cards', 'players', 'sounds'] as LookTab[]).map((t) => (
                    <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
                ))}
            </div>

            {tab === 'table' ? (
                <>
                    {kitTables.length ? (
                        <section className={editor.section}>
                            <h3 className={editor.sectionTitle}>From your styles</h3>
                            <div className={styles.kitBacks}>
                                {kitTables.map(({ kit, url, dress }) => {
                                    const on = look.backImage === url && (!dress.felt || look.felt === dress.felt);
                                    return (
                                        <button key={kit.id} type="button" className={styles.kitBack} aria-pressed={on} onClick={() => setLook(dress)}>
                                            {/* A small table in the kit's colours: what picking it does to this one. */}
                                            <span className={styles.kitRoom} style={{ background: dress.bg ?? look.bg }}>
                                                <span className={styles.kitTable} style={{ background: dress.felt ?? look.felt, borderColor: dress.rail ?? look.rail }}>
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img src={url} alt="" />
                                                </span>
                                            </span>
                                            <span>{kit.name}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                    ) : null}
                    <Swatches title="Felt" value={look.felt} options={FELTS.map(([n, c]) => [n, c])} onPick={(c) => { const f = FELTS.find((x) => x[1] === c); setLook({ felt: c, feltEdge: f ? f[2] : tone(c, 0.55), feltImage: undefined }); }} />
                    <DrawRow what="felt" placeholder="Deep red silk with a faint gold dragon" current={look.feltImage} demo={demo} onDrawn={(url) => setLook({ feltImage: url })} onClear={() => setLook({ feltImage: undefined })} />
                    <Swatches title="Rail" value={look.rail} options={RAILS} onPick={(c) => setLook({ rail: c })} />
                    <Swatches title="Room" value={look.bg} options={ROOMS.map(([n, c]) => [n, c])} onPick={(c) => { const r = ROOMS.find((x) => x[1] === c); setLook({ bg: c, bgEdge: r ? r[2] : tone(c, 1.4), roomImage: undefined }); }} />
                    <DrawRow what="room" placeholder="A neon-lit Macau high roller room" current={look.roomImage} demo={demo} onDrawn={(url) => setLook({ roomImage: url })} onClear={() => setLook({ roomImage: undefined })} />
                    <section className={editor.section}>
                        <h3 className={editor.sectionTitle}>Name plates</h3>
                        <div className="seg" role="group" aria-label="Name plates">
                            <button type="button" aria-pressed={look.plate === 'light'} onClick={() => setLook({ plate: 'light' })}>Light</button>
                            <button type="button" aria-pressed={look.plate === 'dark'} onClick={() => setLook({ plate: 'dark' })}>Dark</button>
                        </div>
                    </section>
                    <section className={editor.section}>
                        <h3 className={editor.sectionTitle}>Action colours</h3>
                        <div className={styles.colours}>
                            {([['hero', 'You'], ['accent', 'Bet'], ['call', 'Call'], ['allin', 'All in']] as [keyof ReplayLook, string][]).map(([k, label]) => (
                                <label key={k} className={styles.colour}>
                                    <input type="color" value={String(look[k])} onChange={(e) => setLook({ [k]: e.target.value } as Partial<ReplayLook>)} aria-label={`${label} colour`} />
                                    {label}
                                </label>
                            ))}
                        </div>
                    </section>
                    {changed ? <button type="button" className="btn btn-ghost btn-s" onClick={() => onChange({ ...replay, look: undefined })}><Icon name="refresh" />Back to the brand look</button> : null}
                </>
            ) : null}

            {tab === 'cards' ? (
                <>
                    <section className={editor.section}>
                        <h3 className={editor.sectionTitle}>Suit colours</h3>
                        <div className="seg" role="group" aria-label="Suit colours">
                            <button type="button" aria-pressed={!look.fourColour} onClick={() => setLook({ fourColour: false })}>2 colours</button>
                            <button type="button" aria-pressed={look.fourColour} onClick={() => setLook({ fourColour: true })}>4 colours</button>
                        </div>
                        <div className="row gap-4">
                            {['As', 'Kh', 'Qd', 'Jc'].map((c) => (
                                <span key={c} className={styles.miniCard} style={{ color: look.fourColour ? { s: '#111114', h: '#D63B2E', d: '#1F6FEB', c: '#16924A' }[c[1]] : c[1] === 'h' || c[1] === 'd' ? '#D63B2E' : '#111114' }}>
                                    {c[0]}<span>{({ s: '♠', h: '♥', d: '♦', c: '♣' } as Record<string, string>)[c[1]]}</span>
                                </span>
                            ))}
                        </div>
                    </section>
                    <Swatches title="Card backs" value={look.cardBack} options={BACKS} onPick={(c) => setLook({ cardBack: c, backImage: undefined })} />
                    <DrawRow what="cardback" placeholder="My dog in a poker visor, holo foil" current={look.backImage} demo={demo} onDrawn={(url) => setLook({ backImage: url })} onClear={() => setLook({ backImage: undefined })} />
                </>
            ) : null}

            {tab === 'players' ? (
                <section className={editor.section}>
                    <h3 className={editor.sectionTitle}>Names on the plates</h3>
                    <span className={styles.reply}>A named seat shows its initials. Leave a name empty to keep the seat’s position.</span>
                    {[...replay.hand.seats].sort((a, b) => Number(!!b.hero) - Number(!!a.hero) || Number(!!b.involved) - Number(!!a.involved)).map((s) => {
                        const key = s.hero ? 'HERO' : s.pos;
                        return (
                            <label key={s.pos} className={styles.nameRow}>
                                <span className={styles.pos}>{s.pos}</span>
                                <input
                                    className="input" defaultValue={replay.names?.[key] ?? ''} placeholder={s.hero ? 'You' : s.name} maxLength={18}
                                    onBlur={(e) => {
                                        const v = e.target.value.trim();
                                        if ((replay.names?.[key] ?? '') === v) return;
                                        const names = { ...replay.names };
                                        if (v) names[key] = v; else delete names[key];
                                        onChange({ ...replay, names });
                                    }}
                                    aria-label={`Name for ${s.hero ? 'you' : s.pos}`}
                                />
                                {s.hero ? <span className="badge amber">You</span> : s.involved ? <span className="badge">In the hand</span> : null}
                            </label>
                        );
                    })}
                    <span className={styles.reply}>Shown as: {replay.hand.seats.filter((s) => s.involved).map((s) => seatName(replay, s)).join(', ')}</span>
                </section>
            ) : null}

            {tab === 'sounds' ? <SoundsTab replay={replay} onChange={onChange} /> : null}

        </div>
    );
}

function Swatches({ title, value, options, onPick }: { title: string; value: string; options: [string, string][]; onPick: (hex: string) => void }) {
    const custom = !options.some(([, c]) => c.toLowerCase() === value.toLowerCase());
    return (
        <section className={editor.section}>
            <h3 className={editor.sectionTitle}>{title}<span className={styles.hex}>{value.toUpperCase()}</span></h3>
            <div className={styles.swatches}>
                {options.map(([name, c]) => (
                    <button key={c} type="button" className={styles.swatch} style={{ background: c }} aria-pressed={c.toLowerCase() === value.toLowerCase()} onClick={() => onPick(c)} title={name} aria-label={name} />
                ))}
                <label className={styles.swatchCustom} aria-pressed={custom} title="Any colour">
                    <input type="color" value={value} onChange={(e) => onPick(e.target.value)} aria-label={`${title}: any colour`} />
                </label>
            </div>
        </section>
    );
}

function SoundsTab({ replay, onChange }: { replay: ReplayDoc; onChange: (next: ReplayDoc) => void }) {
    const set = (kind: CueKind, patch: { fx?: string | null; volume?: number }) => {
        const def = CUE_KINDS.find((c) => c.kind === kind)!;
        const cur = replay.sounds?.[kind] ?? { fx: def.fx, volume: 1 };
        onChange({ ...replay, sounds: { ...replay.sounds, [kind]: { ...cur, ...patch } } });
    };
    const play = (fx: string | null) => { const s = fx ? soundEffect(fx) : null; if (s) void new Audio(s.src).play().catch(() => {}); };
    const silent = CUE_KINDS.every((c) => replay.sounds?.[c.kind]?.fx === null);
    return (
        <section className={editor.section}>
            <div className={styles.textRow}>
                <h3 className={editor.sectionTitle}>Each moment</h3>
                <button type="button" className="btn btn-ghost btn-s" onClick={() => onChange({ ...replay, sounds: silent ? undefined : Object.fromEntries(CUE_KINDS.map((c) => [c.kind, { fx: null, volume: 1 }])) })}>
                    <Icon name={silent ? 'volume' : 'volume-x'} />{silent ? 'Sounds back on' : 'Silent'}
                </button>
            </div>
            {CUE_KINDS.map((c) => {
                const cur = replay.sounds?.[c.kind];
                const fx = cur ? cur.fx : c.fx;
                const vol = cur?.volume ?? 1;
                return (
                    <div key={c.kind} className={styles.soundRow}>
                        <span className={styles.soundName}>{c.label}</span>
                        <button type="button" className={styles.playBtn} disabled={!fx} onClick={() => play(fx)} aria-label={`Hear the ${c.label} sound`}><Icon name="play" /></button>
                        <select className="input" value={fx ?? ''} onChange={(e) => { const v = e.target.value || null; set(c.kind, { fx: v }); play(v); }} aria-label={`${c.label} sound`}>
                            <option value="">None</option>
                            {SOUND_EFFECTS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                        <input type="range" min={0} max={1.5} step={0.05} value={vol} onChange={(e) => set(c.kind, { volume: Number(e.target.value) })} aria-label={`${c.label} volume`} />
                    </div>
                );
            })}
            <span className={styles.reply}>Your own sounds and drawn sound packs come with Draw your own.</span>
        </section>
    );
}

const DRAW_LABEL: Record<'felt' | 'room' | 'cardback', string> = { felt: 'Draw a felt', room: 'Draw a room', cardback: 'Draw a card back' };

/** Draw your own: a few words, Nano Banana draws the piece (one drawing), and the table wears it. */
function DrawRow({ what, placeholder, current, demo, onDrawn, onClear }: {
    what: 'felt' | 'room' | 'cardback'; placeholder: string; current?: string; demo: boolean; onDrawn: (url: string) => void; onClear: () => void;
}) {
    const toast = useToast();
    const [open, setOpen] = useState(false);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const draw = async () => {
        if (demo) { toast({ kind: 'error', message: 'Demo mode doesn’t draw. Sign in to draw your own.' }); return; }
        setBusy(true);
        try {
            const res = await callBackend<{ url: string }>('hand/image', { description: text.trim(), look: what });
            onDrawn(res.url);
            setOpen(false);
        } catch (e) {
            toast({ kind: 'error', message: e instanceof Error ? e.message : 'Drawing it failed. Try once more.' });
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className={styles.drawRow}>
            {current ? (
                <div className={styles.drawn}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={current} alt="" />
                    <span className="grow">Your {what === 'cardback' ? 'card back' : what}</span>
                    <button type="button" className={styles.change} onClick={() => setOpen(true)}>Redraw</button>
                    <button type="button" className={styles.change} onClick={onClear}>Remove</button>
                </div>
            ) : !open ? (
                <button type="button" className={styles.drawBtn} onClick={() => setOpen(true)}><Icon name="sparkles" />{DRAW_LABEL[what]}</button>
            ) : null}
            {open ? (
                <form className={styles.drawForm} onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 3 && !busy) void draw(); }}>
                    <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} maxLength={200} autoFocus aria-label={DRAW_LABEL[what]} />
                    <div className="row gap-6">
                        <button type="submit" className="btn btn-primary btn-s" disabled={busy || text.trim().length < 3}><Icon name="sparkles" />{busy ? 'Drawing… about 15 s' : 'Draw it'}</button>
                        <button type="button" className="btn btn-ghost btn-s" onClick={() => setOpen(false)}>Cancel</button>
                    </div>
                    <span className={styles.reply}>Uses one drawing. We don’t copy existing characters, logos or card designs.</span>
                </form>
            ) : null}
        </div>
    );
}
