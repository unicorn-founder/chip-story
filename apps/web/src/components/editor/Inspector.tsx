'use client';

// src/components/editor/Inspector.tsx
//
// The right column (Figma 231:360): the selected layer's settings. A text gets
// its words, hook ideas from the hand (lib/reel/hand.ts hookIdeas) with Use,
// size, colour, animation and its in and out times; an action who did what;
// a picture its size; a plate, runout or stamp its timing; a sound its name,
// volume, how it's mixed and when it starts. Anything moved on the reel can be
// put back in its place — except a style kit's pieces, which the kit placed
// and draws in its own art (no text colour or size either). Typing in a text
// box or dragging a slider is one undo step, however long it takes.

import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { clockTenths } from '@/lib/reel/hand';
import { DEFAULT_TEXT_SIZE } from '@/lib/reel/render';
import type { ReelLayer } from '@/lib/reel/types';
import type { EditorProfile } from './Editor';
import { MOVES, takesAmount } from './HandTools';
import { previewSound } from './reel-audio';
import { BackendCallError } from '@/lib/backend';
import { captionsFor } from '@/lib/reel/voice';
import { UpgradeNote } from '@/components/ui/Upgrade';
import styles from './editor.module.css';

const TEXT_LIMIT = 60;
const ANIMATIONS: { id: NonNullable<ReelLayer['animation']>; label: string }[] = [
    { id: 'pop', label: 'Pop' }, { id: 'fade', label: 'Fade' }, { id: 'type', label: 'Type on' }, { id: 'slide', label: 'Slide' },
];
const KIND_NAME: Record<ReelLayer['kind'], string> = { text: 'Text', players: 'Player plates', runout: 'Runout', stamp: 'Stamp', action: 'Action', image: 'Picture', audio: 'Sound' };
const KIND_WORD: Record<ReelLayer['kind'], string> = { text: 'text', players: 'overlay', runout: 'overlay', stamp: 'stamp', action: 'action', image: 'picture', audio: 'sound' };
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

    if (layer.kind === 'audio') {
        return <SoundInspector key={layer.id} layer={layer} clip={clip} onChange={onChange} onBegin={onBegin} onEnd={onEnd} onDuplicate={onDuplicate} onDelete={onDelete} />;
    }

    const isText = layer.kind === 'text';
    /** A style kit's piece: placed by the kit and drawn in its art. */
    const kitPiece = !!layer.kitPart;
    const hasWords = isText || layer.kind === 'stamp';
    const swatches = [...new Set([profile.primary, '#FFFFFF', '#11142A', profile.secondary, '#16A34A'].map((c) => c.toUpperCase()))];
    const color = (layer.color ?? profile.primary).toUpperCase();
    const size = layer.size ?? DEFAULT_TEXT_SIZE;
    const moved = !kitPiece && (layer.x != null || layer.y != null);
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
            {kitPiece ? <p className="body-s">Drawn in the style kit’s art{layer.priority !== undefined ? '; How busy (Style → Kit) decides when it shows' : ''}.</p> : null}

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

            {isText && !kitPiece ? (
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
                    <span className="body-s grow">{kitPiece ? 'Where the kit put it · drag it on the reel to move it' : moved ? 'Moved on the reel' : 'In its usual place · drag it on the reel to move it'}</span>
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

const ROLES: { id: 'fx' | 'voice' | 'music'; label: string }[] = [{ id: 'fx', label: 'Effect' }, { id: 'voice', label: 'Voice' }, { id: 'music', label: 'Music' }];

/** An audio layer: its name, how loud, how the export mixes it, when it starts; hear it from here. */
function SoundInspector({ layer, clip, onChange, onBegin, onEnd, onDuplicate, onDelete }: {
    layer: ReelLayer;
    clip: number;
    onChange: (patch: Partial<ReelLayer>) => void;
    onBegin: () => void;
    onEnd: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
}) {
    const [hearing, setHearing] = useState(false);
    const stop = useRef<(() => void) | null>(null);
    useEffect(() => () => stop.current?.(), []);
    const sound = layer.sound;
    if (!sound) return null;
    const auto = !!sound.auto;
    const len = layer.until - layer.from;
    const max = Math.max(2, sound.volume);
    const patch = (p: Partial<NonNullable<ReelLayer['sound']>>) => onChange({ sound: { ...sound, ...p } });
    const hear = () => {
        if (hearing) { stop.current?.(); return; }
        setHearing(true);
        stop.current = previewSound(sound.src, { volume: sound.volume, offset: sound.offset, length: len, onEnd: () => setHearing(false) });
    };
    const role = sound.role ?? (auto ? 'fx' : undefined);
    return (
        <div className={styles.panel}>
            <div className={styles.panelHead}>
                <div className="row gap-8">
                    <span className="overline grow">Selected · {auto ? 'auto sound' : 'sound'}</span>
                    <button type="button" className="icon-btn" aria-label="Duplicate" onClick={onDuplicate}><Icon name="copy" /></button>
                    <button type="button" className="icon-btn" aria-label="Delete" onClick={onDelete}><Icon name="trash" /></button>
                </div>
                <h2 className={`h-3 ${styles.panelTitle}`}>{sound.name || 'Sound'}</h2>
                {auto ? <span className="body-s">Put on the hand’s {sound.auto} by the auto sound effects. Change the hand and it’s laid out again; delete it and it stays gone until then. Audio → Auto sound effects sets how many play.</span> : null}
            </div>

            <button type="button" className="btn btn-secondary btn-s" style={{ alignSelf: 'flex-start' }} onClick={hear}><Icon name={hearing ? 'pause' : 'play'} />{hearing ? 'Stop' : 'Hear it'}</button>

            {!auto ? (
                <label className="field">
                    <span className="label">Name</span>
                    <input className="input" value={sound.name} maxLength={60} onFocus={onBegin} onBlur={onEnd} onChange={(e) => patch({ name: e.target.value })} />
                </label>
            ) : null}

            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Sound</h3>
                <div className={styles.inspectRow}>
                    <span className={styles.inspectLabel}>Volume</span>
                    <input
                        type="range" min={0} max={max} step={0.05} value={sound.volume} className={styles.range}
                        onPointerDown={onBegin} onPointerUp={onEnd} onKeyDown={onBegin} onKeyUp={onEnd} onBlur={onEnd}
                        onChange={(e) => patch({ volume: Math.round(Number(e.target.value) * 100) / 100 })} aria-label="Volume"
                    />
                    <span className={`num ${styles.inspectValue}`} style={{ width: 40 }}>{Math.round(sound.volume * 100)}%</span>
                </div>
                <div className={styles.chips}>
                    {ROLES.map((r) => (
                        <button key={r.id} type="button" className={styles.animPill} aria-pressed={role === r.id} onClick={() => patch({ role: r.id })}>{r.label}</button>
                    ))}
                </div>
                <span className="body-s">In the export, effects back off a little under the clip’s own sound and voice-overs; music sits underneath.</span>
            </section>

            {!auto ? <Subtitles layer={layer} onChange={onChange} /> : null}

            <section className={styles.section}>
                <h3 className={styles.sectionTitle}>Timing</h3>
                <div className="row gap-8">
                    <TimeField label="Start" value={layer.from} onCommit={(v) => {
                        const from = Math.max(0, Math.min(v, clip - 0.1));
                        onChange({ from, until: Math.round((from + len) * 10) / 10 });
                    }} />
                    <span className="body-s num">{len.toFixed(1)} s long</span>
                </div>
                <span className="body-s">Drag it on the Sound lane to move it, or its ends to trim it.</span>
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

/**
 * A voice-over's subtitles (render.ts drawCaptions): on or off, back to their
 * own place once moved; for a sound with no words yet, Add subtitles hears it
 * (one Ask message) and times every word. Only sounds in our storage.
 */
function Subtitles({ layer, onChange }: { layer: ReelLayer; onChange: (patch: Partial<ReelLayer>) => void }) {
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<{ text: string; upgrade: boolean } | null>(null);
    const sound = layer.sound!;
    const words = sound.words ?? [];
    const on = words.length > 0 && sound.captions !== false;
    const ours = /^https:\/\//.test(sound.src) && sound.src.includes('/storage/v1/object/public/');
    if (!words.length && !ours) return null;

    const add = async () => {
        setBusy(true);
        setProblem(null);
        try {
            const res = await captionsFor(sound.src);
            onChange({ sound: { ...sound, words: res.words, captions: true } });
        } catch (e) {
            setProblem({ text: e instanceof Error ? e.message : 'The subtitles couldn’t be made. Try once more.', upgrade: e instanceof BackendCallError && e.upgrade });
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className={styles.section}>
            <h3 className={styles.sectionTitle}>Subtitles</h3>
            {words.length ? (
                <>
                    <label className="row gap-8">
                        <input type="checkbox" checked={on} onChange={(e) => onChange({ sound: { ...sound, captions: e.target.checked } })} />
                        <span className="grow">Show subtitles</span>
                        <span className="body-s num">{words.length} words</span>
                    </label>
                    {on && (layer.x != null || layer.y != null) ? (
                        <button type="button" className="link" style={{ alignSelf: 'flex-start' }} onClick={() => onChange({ x: undefined, y: undefined })}>Put them back in place</button>
                    ) : null}
                    {on ? <span className="body-s">Drag them on the reel to move them. The word being said lights up in your second brand colour.</span> : null}
                </>
            ) : (
                <>
                    <button type="button" className="btn btn-secondary btn-s" style={{ alignSelf: 'flex-start' }} onClick={() => void add()} disabled={busy}>
                        {busy ? <><span className="spinner" />Listening…</> : <><Icon name="type" />Add subtitles</>}
                    </button>
                    <span className="body-s">Every word, timed to the voice. One Ask message.</span>
                </>
            )}
            {problem ? (problem.upgrade ? <UpgradeNote role="alert">{problem.text}</UpgradeNote> : <p className={styles.warnLine} role="alert"><Icon name="alert" />{problem.text}</p>) : null}
        </section>
    );
}
