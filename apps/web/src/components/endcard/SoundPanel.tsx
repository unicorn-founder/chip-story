'use client';

// src/components/endcard/SoundPanel.tsx
//
// The Music & sounds tool (Figma 275:5620): Music, Sounds and Voice. Music is
// a bed under the card — the phone's five (Web/Music row, 267:5131: play it
// first, pick it, see it's the one) or a song of the creator's own, uploaded —
// with Fade out, Starts on the beat and Under the clip too. Sounds are the
// phone's sound effects by group: click one to put it in at the playhead, the
// play button to hear it first. Voice puts a voice-over on from the top, a
// file or recorded here. Hearing something pauses the card; playing the card
// stops what's being heard.

import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { MUSIC_BEDS, SOUND_EFFECTS, SOUND_GROUPS, audioSrc, cardId, musicBed, type CardMusic, type EndCardDesign } from '@/lib/reel/end-card';
import { usePreview } from './audio';
import type { CardClock } from './clock';
import { Head } from './controls';
import { round2, type CardState, type Selection } from './model';
import { MAX_SOUND, SOUND_TYPES, baseName, uploadCardFile } from './upload';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

export type SoundTab = 'music' | 'sounds' | 'voice';

/** The few the Figma puts under the music, to add without leaving the tab. */
const QUICK = ['whoosh', 'chips', 'cha-ching', 'riser', 'card-flip', 'crowd-cheer', 'heartbeat'];
const length = (s: number) => `0:${String(Math.round(s)).padStart(2, '0')}`;

export function SoundPanel({ tab, onTab, state, clock, viewerId, demo, onEdit, onSelect }: {
    tab: SoundTab;
    onTab: (t: SoundTab) => void;
    state: CardState;
    clock: CardClock;
    viewerId: string;
    demo: boolean;
    onEdit: (fn: (s: CardState) => CardState) => void;
    onSelect: (s: Selection) => void;
}) {
    const d = state.design;
    const preview = usePreview();
    const { stop } = preview;
    const [busy, setBusy] = useState<'music' | 'voice' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const musicInput = useRef<HTMLInputElement>(null);
    const voiceInput = useRef<HTMLInputElement>(null);

    // Playing the card stops what's being heard.
    useEffect(() => clock.onTransport((ev) => { if (ev === 'play') stop(); }), [clock, stop]);

    const design = (fn: (x: EndCardDesign) => EndCardDesign) => onEdit((s) => ({ ...s, design: fn(s.design) }));
    const hear = (key: string, src: string | null, restart = false) => {
        if (!src) return;
        clock.pause();
        preview.toggle(key, src, restart);
    };
    const pick = (id: string) => {
        const bed = musicBed(id);
        if (!bed) return;
        // Picking a bed plays it, as music pickers do.
        hear(bed.id, bed.src, true);
        design((x) => ({ ...x, music: { id: bed.id, name: bed.name, volume: x.music?.volume ?? 0.8, fadeOut: x.music?.fadeOut ?? true, onBeat: x.music?.onBeat, underClip: x.music?.underClip } }));
        onSelect('music');
    };
    const addFx = (id: string, name: string) => {
        const at = clock.t >= d.duration - 0.05 ? 0 : round2(Math.min(clock.t, d.duration - 0.1));
        const sound = { id: cardId(), fx: id, name, at, volume: 1 };
        preview.stop();
        design((x) => ({ ...x, sounds: [...x.sounds, sound] }));
    };
    const setMusic = (patch: Partial<CardMusic>) => design((x) => (x.music ? { ...x, music: { ...x.music, ...patch } } : x));

    async function upload(file: File, kind: 'music' | 'voice') {
        const ext = SOUND_TYPES[file.type];
        if (!ext) return setError('Use an MP3, M4A, WAV, WebM or OGG file.');
        if (file.size > MAX_SOUND) return setError('That file is over 15 MB. Try a shorter one.');
        setError(null);
        setBusy(kind);
        try {
            const uri = await uploadCardFile(file, ext, { viewerId, demo });
            if (kind === 'music') {
                design((x) => ({ ...x, music: { id: cardId(), name: baseName(file.name), uri, volume: 0.8, fadeOut: true } }));
                onSelect('music');
            } else {
                const sound = { id: cardId(), uri, name: `Voice-over · ${baseName(file.name)}`, at: 0, volume: 1 };
                design((x) => ({ ...x, sounds: [...x.sounds, sound] }));
                onSelect(`sound:${sound.id}`);
            }
        } catch (e) {
            console.warn('[end card] upload failed', e);
            setError('Couldn’t upload that file. Check your connection and try again.');
        } finally {
            setBusy(null);
        }
    }

    const added = (fx: string) => d.sounds.some((s) => s.fx === fx);
    const fxChip = (id: string, name: string) => {
        const on = added(id);
        const key = `fx:${id}`;
        return (
            <span key={id} className={styles.fxChip} data-on={on || undefined} data-hearing={preview.playing === key || undefined}>
                <button type="button" className={styles.fxPlay} aria-label={preview.playing === key ? `Stop ${name}` : `Hear ${name}`} onClick={() => hear(key, `/audio/sfx/${id}.m4a`)}>
                    <Icon name={preview.playing === key ? 'pause' : 'play'} />
                </button>
                <button type="button" className={styles.fxName} onClick={() => addFx(id, name)} title="Add at the playhead">{on ? '✓ ' : ''}{name}</button>
            </span>
        );
    };
    const own = d.music && !musicBed(d.music.id) ? d.music : null;
    const voices = d.sounds.filter((s) => s.uri);

    return (
        <div className={editor.panel}>
            <Head overline="Music & sounds" title="What it sounds like" sub="A music bed under the card, and sounds at a moment. Click one to hear it first." />
            <div className="seg" role="group" aria-label="Music and sounds">
                <button type="button" aria-pressed={tab === 'music'} onClick={() => onTab('music')}>Music</button>
                <button type="button" aria-pressed={tab === 'sounds'} onClick={() => onTab('sounds')}>Sounds</button>
                <button type="button" aria-pressed={tab === 'voice'} onClick={() => onTab('voice')}>Voice</button>
            </div>
            {error ? <p className={editor.warnLine} role="alert"><Icon name="alert" />{error}</p> : null}

            {tab === 'music' ? (
                <>
                    <div className={styles.musicList}>
                        {MUSIC_BEDS.map((m) => {
                            const chosen = d.music?.id === m.id;
                            return (
                                <div key={m.id} className={styles.musicRow} data-on={chosen || undefined}>
                                    <button type="button" className={styles.musicPlay} aria-label={preview.playing === m.id ? `Stop ${m.name}` : `Hear ${m.name}`} onClick={() => hear(m.id, m.src)}>
                                        <Icon name={preview.playing === m.id ? 'pause' : 'play'} />
                                    </button>
                                    <button type="button" className={styles.musicBody} aria-pressed={chosen} onClick={() => pick(m.id)}>
                                        <span className="grow stack">
                                            <b>{m.name}</b>
                                            <span>{m.mood}</span>
                                        </span>
                                        <span className="num">{length(m.length)}</span>
                                        {chosen ? <Icon name="check" className={styles.chosen} /> : null}
                                    </button>
                                </div>
                            );
                        })}
                        {own ? (
                            <div className={styles.musicRow} data-on>
                                <button type="button" className={styles.musicPlay} aria-label={preview.playing === own.id ? 'Stop your song' : 'Hear your song'} onClick={() => hear(own.id, audioSrc(own))}>
                                    <Icon name={preview.playing === own.id ? 'pause' : 'play'} />
                                </button>
                                <button type="button" className={styles.musicBody} aria-pressed onClick={() => onSelect('music')}>
                                    <span className="grow stack"><b>{own.name}</b><span>Your own</span></span>
                                    <Icon name="check" className={styles.chosen} />
                                </button>
                            </div>
                        ) : null}
                        <input ref={musicInput} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f, 'music'); }} />
                        <button type="button" className={styles.dashedRow} onClick={() => musicInput.current?.click()} disabled={!!busy}>
                            {busy === 'music' ? <span className="spinner" /> : <Icon name="upload" />}
                            {busy === 'music' ? 'Uploading…' : 'Your own song or sound'}
                        </button>
                    </div>
                    {d.music ? (
                        <div className={editor.chips}>
                            <button type="button" className={styles.chip} aria-pressed={d.music.fadeOut} onClick={() => setMusic({ fadeOut: !d.music!.fadeOut })}>Fade out</button>
                            <button type="button" className={styles.chip} aria-pressed={!!d.music.onBeat} onClick={() => setMusic({ onBeat: !d.music!.onBeat })}>Starts on the beat</button>
                            <button type="button" className={styles.chip} aria-pressed={!!d.music.underClip} onClick={() => setMusic({ underClip: !d.music!.underClip })}>Under the clip too</button>
                            <button type="button" className={styles.chip} onClick={() => design((x) => ({ ...x, music: null }))}><Icon name="x" />No music</button>
                        </div>
                    ) : null}
                    <section className={editor.section}>
                        <h3 className={editor.sectionTitle}>Sound effects · click to add at the playhead</h3>
                        <div className={editor.chips}>
                            {QUICK.map((id) => SOUND_EFFECTS.find((s) => s.id === id)).filter((s) => !!s).map((s) => fxChip(s.id, s.name))}
                        </div>
                    </section>
                </>
            ) : tab === 'sounds' ? (
                <>
                    <span className={styles.panelSub}>Click a sound to put it in at the playhead; the play button lets you hear it first. Drag it on the timeline to move it.</span>
                    {SOUND_GROUPS.map((g) => (
                        <section key={g.key} className={editor.section}>
                            <h3 className={editor.sectionTitle}>{g.label}</h3>
                            <div className={editor.chips}>
                                {SOUND_EFFECTS.filter((s) => s.group === g.key && !s.variant).map((s) => fxChip(s.id, s.name))}
                            </div>
                        </section>
                    ))}
                </>
            ) : (
                <>
                    <span className={styles.panelSub}>Say who you are or what’s next. It plays from the start of the card; drag it on the timeline to move it.</span>
                    <input ref={voiceInput} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f, 'voice'); }} />
                    <button type="button" className={styles.dashedRow} onClick={() => voiceInput.current?.click()} disabled={!!busy}>
                        {busy === 'voice' ? <span className="spinner" /> : <Icon name="upload" />}
                        {busy === 'voice' ? 'Uploading…' : 'Add a voice-over file'}
                    </button>
                    <Recorder disabled={!!busy} onDone={(blob) => void upload(new File([blob], 'Recording.webm', { type: blob.type.split(';')[0] || 'audio/webm' }), 'voice')} />
                    {voices.length ? (
                        <section className={editor.section}>
                            <h3 className={editor.sectionTitle}>On the card</h3>
                            <div className={editor.list}>
                                {voices.map((v) => (
                                    <button key={v.id} type="button" className={editor.listRow} onClick={() => onSelect(`sound:${v.id}`)}>
                                        <Icon name="mic" />
                                        <span className="grow">{v.name}</span>
                                        <span className="num text-3">{v.at.toFixed(1)} s</span>
                                    </button>
                                ))}
                            </div>
                        </section>
                    ) : null}
                </>
            )}
        </div>
    );
}

/** Records a voice-over with the microphone, where the browser can (the reel editor's Audio panel uses it too). */
export function Recorder({ disabled, onDone }: { disabled: boolean; onDone: (blob: Blob) => void }) {
    const rec = useRef<MediaRecorder | null>(null);
    const [since, setSince] = useState<number | null>(null);
    const [now, setNow] = useState(0);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (since === null) return;
        const id = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(id);
    }, [since]);
    useEffect(() => () => { rec.current?.stream.getTracks().forEach((t) => t.stop()); }, []);

    const start = async () => {
        setError(null);
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const r = new MediaRecorder(stream);
            const chunks: Blob[] = [];
            r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
            r.onstop = () => {
                stream.getTracks().forEach((t) => t.stop());
                setSince(null);
                if (chunks.length) onDone(new Blob(chunks, { type: r.mimeType || 'audio/webm' }));
            };
            r.start();
            rec.current = r;
            const t = Date.now();
            setSince(t);
            setNow(t);
        } catch {
            setError('The microphone isn’t available. Allow it in the browser, or add a file instead.');
        }
    };

    if (typeof MediaRecorder === 'undefined') return null;
    const secsIn = since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
    return (
        <>
            {since === null ? (
                <button type="button" className="btn btn-secondary" onClick={() => void start()} disabled={disabled}><Icon name="mic" />Record a voice-over</button>
            ) : (
                <button type="button" className={`btn btn-danger ${styles.recording}`} onClick={() => rec.current?.stop()}>
                    <span className={styles.recDot} />Stop · <span className="num">0:{String(secsIn).padStart(2, '0')}</span>
                </button>
            )}
            {error ? <p className={editor.warnLine} role="alert"><Icon name="alert" />{error}</p> : null}
        </>
    );
}
