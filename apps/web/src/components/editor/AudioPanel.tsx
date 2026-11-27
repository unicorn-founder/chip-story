'use client';

// src/components/editor/AudioPanel.tsx
//
// The rail's Audio panel: what the reel sounds like, each part folded away
// until it's opened (Fold.tsx), with a line saying where it stands: a
// voice-over in the creator's own voice (VoicePanel.tsx, first, since it's
// the one most easily missed), a sound or voice-over of their own, uploaded
// or recorded here, the music beds, the sound effects library (the style
// kit's own sounds first when the reel is drawn in one, then the built-in
// groups), how many automatic sound effects play on the hand's moments
// (lib/reel/autosound.ts — the Sounds level, Off / Subtle / Balanced / Loud),
// the clip's own sound (a volume and a mute; a replay has none), and their own
// sounds on the reel. Everything
// added is an ordinary audio layer at the playhead, moved and trimmed on the
// timeline's Sound lane and set in the inspector.
//
// Click a sound's name or play button to hear it (it pauses the reel); "+"
// puts it in. Playing the reel stops what's being heard. The look follows the
// end card's Music & sounds panel (components/endcard/SoundPanel.tsx), whose
// recorder this reuses; files go up like the Media panel's pictures.

import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { createClient } from '@/lib/supabase/browser';
import { clockTenths, layerId } from '@/lib/reel/hand';
import { MUSIC_BEDS, SOUND_EFFECTS, SOUND_GROUPS } from '@/lib/reel/end-card';
import { SOUND_STOPS, presentSounds, soundsLabel } from '@/lib/reel/autosound';
import type { KitDef } from '@/lib/reel/kit';
import type { KitSoundSlot, ReelDoc, ReelLayer } from '@/lib/reel/types';
import { Recorder } from '@/components/endcard/SoundPanel';
import { MAX_SOUND, SOUND_TYPES, baseName } from '@/components/endcard/upload';
import { previewSound, stopPreview } from './reel-audio';
import { VoicePanel } from './VoicePanel';
import { Fold } from './Fold';
import type { Player } from './player';
import styles from './editor.module.css';
import card from '@/components/endcard/endcard.module.css';
import { AccountNote } from './AccountNote';

const BUCKET = 'chip-photos';
const round1 = (v: number) => Math.round(v * 10) / 10;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const length = (s: number) => `0:${String(Math.round(s)).padStart(2, '0')}`;

const SLOT_NAME: Record<KitSoundSlot, string> = { pop: 'Pop', whoosh: 'Whoosh', card: 'Card', 'card-2': 'Card 2', impact: 'Impact', riser: 'Riser', win: 'Win', lose: 'Lose' };

/** A sound file's length in seconds, from its metadata, else decoded; 10 when neither works. */
export async function soundLength(src: string): Promise<number> {
    const meta = await new Promise<number>((resolve) => {
        const a = new Audio();
        a.preload = 'metadata';
        a.onloadedmetadata = () => resolve(a.duration);
        a.onerror = () => resolve(NaN);
        a.src = src;
    });
    if (Number.isFinite(meta) && meta > 0) return Math.round(meta * 100) / 100;
    // A recording's WebM often has no duration in its header: decode it.
    try {
        const Offline = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
        const bytes = await (await fetch(src)).arrayBuffer();
        const buf = await new Offline(1, 1, 44100).decodeAudioData(bytes);
        if (buf.duration > 0) return Math.round(buf.duration * 100) / 100;
    } catch { /* falls through */ }
    return 10;
}

export function AudioPanel({ doc, clip, kit, level, player, clipUrl, reelId, viewerId, demo, guest = false, selected, disabled, story, onDoc, onBegin, onEnd, onSelect }: {
    doc: ReelDoc;
    /** Trying the studio without an account: your own voice and sounds need one. */
    guest?: boolean;
    /** The hand in plain lines, for writing a voice-over (lib/reel/voice.ts storyOf). */
    story: string;
    clip: number;
    /** The style kit the reel is drawn in, for its own sounds. */
    kit: KitDef | null;
    /** The Sounds level as it plays (soundLevelOf). */
    level: number;
    player: Player;
    clipUrl: string | null;
    reelId: string;
    viewerId: string;
    demo: boolean;
    selected: string | null;
    disabled: boolean;
    onDoc: (fn: (d: ReelDoc) => ReelDoc) => void;
    onBegin: () => void;
    onEnd: () => void;
    onSelect: (id: string | null) => void;
}) {
    const [hearing, setHearing] = useState<string | null>(null);
    const [busy, setBusy] = useState<'file' | 'voice' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);

    // Playing the reel stops what's being heard; so does leaving the panel.
    useEffect(() => {
        let was = player.playing;
        return player.subscribe(() => {
            if (player.playing && !was) stopPreview();
            was = player.playing;
        });
    }, [player]);
    useEffect(() => () => stopPreview(), []);

    const hear = (key: string, src: string, o: { offset?: number; length?: number; volume?: number } = {}) => {
        if (hearing === key) { stopPreview(); return; }
        player.pause();
        setHearing(key);
        previewSound(src, { ...o, onEnd: () => setHearing((h) => (h === key ? null : h)) });
    };

    /** Seconds the next sound starts at: the playhead, kept inside the clip. */
    const at = () => Math.max(0, Math.min(round1(player.t), round1(clip - 0.1)));

    const addSound = (sound: NonNullable<ReelLayer['sound']>, from = at()) => {
        const until = round1(Math.min(clip, from + Math.max(0.1, sound.length - sound.offset)));
        const layer: ReelLayer = { id: layerId(), kind: 'audio', from, until: Math.max(until, round1(from + 0.1)), sound };
        stopPreview();
        onDoc((d) => ({ ...d, layers: [...d.layers, layer] }));
        onSelect(layer.id);
    };

    async function upload(file: File, kind: 'file' | 'voice') {
        const ext = SOUND_TYPES[file.type];
        if (!ext) return setError('Use an MP3, M4A, WAV, WebM or OGG file.');
        if (file.size > MAX_SOUND) return setError('That file is over 15 MB. Try a shorter one.');
        setError(null);
        setBusy(kind);
        try {
            let src: string;
            if (demo) {
                src = URL.createObjectURL(file);
            } else {
                const supabase = createClient();
                const path = `reel-media/${viewerId}/${reelId}-sound-${Date.now().toString(36)}.${ext}`;
                const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
                if (upErr) throw upErr;
                src = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
            }
            const len = await soundLength(src);
            addSound(kind === 'voice'
                ? { src, name: 'Voice-over', offset: 0, length: len, volume: 1, role: 'voice' }
                : { src, name: baseName(file.name), offset: 0, length: len, volume: 1 });
        } catch (e) {
            console.warn('[audio] upload failed', e);
            setError('Couldn’t upload that file. Check your connection and try again.');
        } finally {
            setBusy(null);
        }
    }

    // ── What's on the reel ────────────────────────────────────────
    const autos = doc.layers.filter((l) => l.kind === 'audio' && !!l.sound?.auto);
    const playing = presentSounds(autos, level).length;
    // A replay's table sounds (layers replay-n, laid out again from its hand) are its own, not the creator's.
    const own = doc.layers.filter((l) => l.kind === 'audio' && !l.sound?.auto && !l.id.startsWith('replay-')).sort((a, b) => a.from - b.from);
    const onReel = (src: string) => own.some((l) => l.sound?.src === src);
    const clipVolume = doc.clipVolume ?? 1;
    const silentClip = doc.loudness !== undefined && doc.loudness.length === 0;
    const kitSounds = kit?.pieces.sounds ? (Object.entries(kit.pieces.sounds) as [KitSoundSlot, { url: string; length: number }][]).filter(([, s]) => !!s?.url) : [];

    const setLevel = (v: number) => onDoc((d) => ({ ...d, sounds: Math.round(v * 100) / 100 }));
    const setClipVolume = (v: number) => onDoc((d) => ({ ...d, clipVolume: Math.round(v * 100) / 100 }));

    const fxChip = (key: string, name: string, src: string, len: number) => {
        const on = onReel(src);
        const now = hearing === key;
        return (
            <span key={key} className={card.fxChip} data-on={on || undefined} data-hearing={now || undefined}>
                <button type="button" className={card.fxPlay} aria-label={now ? `Stop ${name}` : `Hear ${name}`} onClick={() => hear(key, src)}>
                    <Icon name={now ? 'pause' : 'play'} />
                </button>
                <button type="button" className={card.fxName} onClick={() => hear(key, src)} title="Hear it">{on ? '✓ ' : ''}{name}</button>
                <button
                    type="button" className={card.fxPlay} aria-label={`Add ${name} at the playhead`} title="Add at the playhead" disabled={disabled}
                    onClick={() => addSound({ src, name, offset: 0, length: len, volume: 1, role: 'fx' })}
                >
                    <Icon name="plus" />
                </button>
            </span>
        );
    };

    const fxOn = own.filter((l) => l.sound?.role === 'fx' || (!l.sound?.role && !MUSIC_BEDS.some((m) => m.src === l.sound?.src))).length;
    const musicOn = own.filter((l) => MUSIC_BEDS.some((m) => m.src === l.sound?.src)).map((l) => l.sound!.name);
    const fxCount = SOUND_EFFECTS.filter((s) => !s.variant).length + kitSounds.length;

    // Every section folds away (closed at first), the voice first: a short list to pick from.
    return (
        <div className={styles.panel}>
            <div className={styles.panelHead}>
                <span className="overline">Audio</span>
                <h2 className={`h-3 ${styles.panelTitle}`}>What it sounds like</h2>
                <span className="body-s">Open what you need. Click a sound to hear it; + puts it in at the playhead.</span>
            </div>
            {error ? <p className={styles.warnLine} role="alert"><Icon name="alert" />{error}</p> : null}

            {guest ? null : (
                <VoicePanel
                    story={story} seconds={Math.max(1, clip - at())} demo={demo} disabled={disabled || !!busy}
                    onVoiceOver={(v) => addSound({ src: v.url, name: 'Voice-over · your voice', offset: 0, length: v.length, volume: 1, role: 'voice', words: v.words })}
                />
            )}

            <Fold id="audio:own" icon="upload" title="Your own" summary="Record a voice-over, or upload a song or sound">
                {guest ? <AccountNote reelId={reelId}>Your own voice-overs, songs and sounds come with an account.</AccountNote> : <>
                <input ref={fileInput} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f, 'file'); }} />
                <button type="button" className={card.dashedRow} onClick={() => fileInput.current?.click()} disabled={disabled || !!busy}>
                    {busy === 'file' ? <span className="spinner" /> : <Icon name="upload" />}
                    {busy === 'file' ? 'Uploading…' : 'Upload a song or sound'}
                </button>
                {busy === 'voice' ? (
                    <button type="button" className="btn btn-secondary" disabled><span className="spinner" />Saving the voice-over…</button>
                ) : (
                    <Recorder
                        disabled={disabled || !!busy}
                        onDone={(blob) => void upload(new File([blob], 'Voice-over.webm', { type: blob.type.split(';')[0] || 'audio/webm' }), 'voice')}
                    />
                )}
                {!demo ? <span className="body-s">Your files are stored with an unlisted link, so the export can mix them.</span> : null}
                </>}
            </Fold>

            <Fold id="audio:music" icon="music" title="Music" summary={musicOn.length ? `${musicOn.join(', ')} on the reel` : `${MUSIC_BEDS.length} beds, under the reel from the playhead`}>
                <div className={card.musicList}>
                    {MUSIC_BEDS.map((m) => {
                        const on = onReel(m.src);
                        const key = `music:${m.id}`;
                        return (
                            <div key={m.id} className={card.musicRow} data-on={on || undefined}>
                                <button type="button" className={card.musicPlay} aria-label={hearing === key ? `Stop ${m.name}` : `Hear ${m.name}`} onClick={() => hear(key, m.src)}>
                                    <Icon name={hearing === key ? 'pause' : 'play'} />
                                </button>
                                <button
                                    type="button" className={card.musicBody} disabled={disabled} title="Add at the playhead"
                                    onClick={() => addSound({ src: m.src, name: m.name, offset: 0, length: m.length, volume: 0.6, role: 'music' })}
                                >
                                    <span className="grow stack"><b>{m.name}</b><span>{m.mood}</span></span>
                                    <span className="num">{length(m.length)}</span>
                                    <Icon name={on ? 'check' : 'plus'} className={card.chosen} />
                                </button>
                            </div>
                        );
                    })}
                </div>
            </Fold>

            <Fold id="audio:fx" icon="zap" title="Sound effects" summary={fxOn ? `${fxOn} on the reel · ${fxCount} to pick from` : `${fxCount} to pick from`}>
                {kit && kitSounds.length ? (
                    <>
                        <span className={styles.sectionTitle} style={{ fontWeight: 500 }}>{kit.name}</span>
                        <div className={styles.chips}>
                            {kitSounds.map(([slot, s]) => fxChip(`kit:${slot}`, `${kit.name} · ${SLOT_NAME[slot]}`, s.url, s.length > 0 ? s.length : 1))}
                        </div>
                    </>
                ) : null}
                {SOUND_GROUPS.map((g) => (
                    <div key={g.key} className={styles.section}>
                        <span className={styles.sectionTitle} style={{ fontWeight: 500 }}>{g.label}</span>
                        <div className={styles.chips}>
                            {SOUND_EFFECTS.filter((s) => s.group === g.key && !s.variant).map((s) => fxChip(`fx:${s.id}`, s.name, s.src, s.length))}
                        </div>
                    </div>
                ))}
            </Fold>

            <Fold id="audio:auto" icon="sparkles" title="Auto sound effects" summary={`${soundsLabel(level)}${autos.length ? ` · ${playing} of ${autos.length} play` : ''}`}>
                <Slider label="How many" value={level} min={0} max={1} step={0.05} format={(v) => soundsLabel(v)} disabled={disabled} onChange={setLevel} onBegin={onBegin} onEnd={onEnd} />
                <div className={styles.stops}>
                    {SOUND_STOPS.map((st) => (
                        <button key={st.label} type="button" aria-pressed={soundsLabel(level) === st.label} disabled={disabled} onClick={() => setLevel(st.value)}>{st.label}</button>
                    ))}
                </div>
                <span className="body-s">
                    {autos.length
                        ? `A pop on the hook, a flip on each street, a hit on the card that swung it, a sting on the result${kitSounds.length && kit ? `, in ${kit.name}’s own sounds where it has them` : ''}. They follow the hand when it changes.`
                        : 'They go on the hand’s moments once the cards are read.'}
                </span>
            </Fold>

            {doc.replay ? null : (
                <Fold id="audio:clip" icon="volume" title="Clip sound" summary={!clipUrl ? 'No clip yet' : silentClip ? 'The clip has no sound' : clipVolume === 0 ? 'Muted' : pct(clipVolume)}>
                    <div className="row gap-8">
                        {clipUrl && !silentClip ? (
                            <button
                                type="button" className={card.chip} aria-pressed={clipVolume === 0} disabled={disabled}
                                onClick={() => setClipVolume(clipVolume === 0 ? 1 : 0)}
                            >
                                <Icon name={clipVolume === 0 ? 'volume-x' : 'volume'} />{clipVolume === 0 ? 'Muted' : 'Mute'}
                            </button>
                        ) : null}
                    </div>
                    {!clipUrl ? (
                        <span className="body-s">No clip yet. Its sound goes in as filmed once it’s here.</span>
                    ) : silentClip ? (
                        <span className="body-s">This clip has no sound we can hear, so there’s nothing to turn up. Music and sound effects still play.</span>
                    ) : (
                        <Slider label="Volume" value={clipVolume} min={0} max={1} step={0.05} format={pct} disabled={disabled} onChange={setClipVolume} onBegin={onBegin} onEnd={onEnd} />
                    )}
                </Fold>
            )}

            {own.length ? (
                <Fold id="audio:reel" icon="list" title="On the reel" summary={`${own.length} sound${own.length === 1 ? '' : 's'} of your own`}>
                    <div className={styles.list}>
                        {own.map((l) => (
                            <button key={l.id} type="button" className={styles.listRow} aria-pressed={selected === l.id} onClick={() => { onSelect(l.id); player.seek(l.from); }}>
                                <Icon name={l.sound?.role === 'voice' ? 'mic' : l.sound?.role === 'music' ? 'music' : 'zap'} />
                                <span className="grow">{l.sound?.name ?? 'Sound'}</span>
                                <span className="num text-3">{clockTenths(l.from)}–{clockTenths(l.until)}</span>
                            </button>
                        ))}
                    </div>
                </Fold>
            ) : null}
        </div>
    );
}

/** A labelled slider with its value; a drag (or a held key) is one undo step. */
export function Slider({ label, value, min, max, step, format, disabled, onChange, onBegin, onEnd }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    format: (v: number) => string;
    disabled?: boolean;
    onChange: (v: number) => void;
    onBegin: () => void;
    onEnd: () => void;
}) {
    return (
        <label className={styles.ctlRow}>
            <span className={styles.ctlLabel}>{label}</span>
            <input
                type="range" min={min} max={max} step={step} value={Math.max(min, Math.min(max, value))} className={styles.range} disabled={disabled}
                onPointerDown={onBegin} onPointerUp={onEnd} onKeyDown={onBegin} onKeyUp={onEnd} onBlur={onEnd}
                onChange={(e) => onChange(Number(e.target.value))} aria-label={label}
            />
            <span className={`num ${styles.ctlValue}`}>{format(value)}</span>
        </label>
    );
}
