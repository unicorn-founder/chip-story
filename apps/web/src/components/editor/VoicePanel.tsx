'use client';

// src/components/editor/VoicePanel.tsx
//
// "In your voice", in the Audio panel: voice-overs in the creator's own voice,
// with subtitles (lib/reel/voice.ts; the backend's app/lib/voice.ts).
//
// Once: they read a short passage aloud (it says it's their voice), tick
// "This is my own voice" and keep it. The recording is kept privately and
// only ever used to speak their voice-overs; Record again replaces it and
// Delete removes it. After that: a script — written from the hand ("Write it
// for me", one Ask) or typed — and Make the voice-over, which speaks it in
// their voice (one drawing, about ten seconds) and puts it on the reel at the
// playhead as a voice layer carrying its words, drawn as subtitles
// (render.ts drawCaptions). Running out on the Free plan offers Go Pro.

import { useEffect, useRef, useState } from 'react';
import { BackendCallError } from '@/lib/backend';
import { Icon } from '@/components/ui/Icon';
import { UpgradeNote } from '@/components/ui/Upgrade';
import {
    MAX_SCRIPT, VOICE_PASSAGE, deleteVoice, getVoice, keepVoice, makeVoiceOver, sampleFrom, spokenSeconds, writeVoiceScript,
    type VoiceOver, type VoiceStatus,
} from '@/lib/reel/voice';
import styles from './editor.module.css';
import card from '@/components/endcard/endcard.module.css';

type Problem = { text: string; upgrade: boolean } | null;

const problemOf = (e: unknown, fallback: string): Problem => ({
    text: e instanceof Error ? e.message : fallback,
    upgrade: e instanceof BackendCallError && e.upgrade,
});

/** `seconds`: how long the voice-over may run from the playhead; `story`: the hand, for the script. */
export function VoicePanel({ story, seconds, demo, disabled, onVoiceOver }: {
    story: string;
    seconds: number;
    demo: boolean;
    disabled: boolean;
    onVoiceOver: (v: VoiceOver) => void;
}) {
    /** undefined while asking; null without a voice. */
    const [voice, setVoice] = useState<VoiceStatus | null | undefined>(demo ? null : undefined);
    const [redo, setRedo] = useState(false);
    const [problem, setProblem] = useState<Problem>(null);

    useEffect(() => {
        if (demo) return;
        let live = true;
        getVoice().then((r) => { if (live) setVoice(r.voice); }).catch((e) => { if (live) { setVoice(null); setProblem(problemOf(e, 'Your voice couldn’t be checked.')); } });
        return () => { live = false; };
    }, [demo]);

    return (
        <section className={styles.section}>
            <h3 className={styles.sectionTitle}>In your voice</h3>
            {voice === undefined ? <span className="body-s row gap-8"><span className="spinner" />Checking for your voice…</span>
                : voice && !redo ? (
                    <Speak
                        story={story} seconds={seconds} disabled={disabled} onVoiceOver={onVoiceOver}
                        voice={voice}
                        onRedo={() => setRedo(true)}
                        onDeleted={() => setVoice(null)}
                    />
                ) : (
                    <Record
                        demo={demo} disabled={disabled} again={!!voice}
                        onKept={(v) => { setVoice(v); setRedo(false); }}
                        onCancel={voice ? () => setRedo(false) : null}
                    />
                )}
            {problem ? <p className={styles.warnLine} role="alert"><Icon name="alert" />{problem.text}</p> : null}
        </section>
    );
}

// ── Recording the voice ───────────────────────────────────────────────

function Record({ demo, disabled, again, onKept, onCancel }: {
    demo: boolean;
    disabled: boolean;
    again: boolean;
    onKept: (v: VoiceStatus) => void;
    onCancel: (() => void) | null;
}) {
    const rec = useRef<MediaRecorder | null>(null);
    const [since, setSince] = useState<number | null>(null);
    const [now, setNow] = useState(0);
    const [take, setTake] = useState<{ base64: string; seconds: number; url: string } | null>(null);
    const [mine, setMine] = useState(false);
    const [busy, setBusy] = useState<'preparing' | 'keeping' | null>(null);
    const [problem, setProblem] = useState<Problem>(null);

    useEffect(() => {
        if (since === null) return;
        const id = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(id);
    }, [since]);
    useEffect(() => () => { rec.current?.stream.getTracks().forEach((t) => t.stop()); }, []);
    useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

    const start = async () => {
        setProblem(null);
        setTake(null);
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
            const r = new MediaRecorder(stream);
            const chunks: Blob[] = [];
            r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
            r.onstop = async () => {
                stream.getTracks().forEach((t) => t.stop());
                setSince(null);
                if (!chunks.length) return;
                const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' });
                setBusy('preparing');
                try {
                    const s = await sampleFrom(blob);
                    setTake({ ...s, url: URL.createObjectURL(blob) });
                } catch (e) {
                    setProblem(problemOf(e, 'The recording couldn’t be used. Record it again.'));
                } finally {
                    setBusy(null);
                }
            };
            r.start();
            rec.current = r;
            const t = Date.now();
            setSince(t);
            setNow(t);
        } catch {
            setProblem({ text: 'The microphone isn’t available. Allow it in the browser and try again.', upgrade: false });
        }
    };

    const keep = async () => {
        if (!take || !mine) return;
        setBusy('keeping');
        setProblem(null);
        try {
            const { voice } = await keepVoice(take.base64);
            onKept(voice);
        } catch (e) {
            setProblem(problemOf(e, 'Your voice couldn’t be kept. Try again.'));
        } finally {
            setBusy(null);
        }
    };

    if (demo) return <span className="body-s">Voice-overs in your own voice work once you’re signed in.</span>;
    if (typeof MediaRecorder === 'undefined') return <span className="body-s">This browser can’t record. Try Chrome, Safari or Firefox.</span>;
    const secsIn = since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));

    return (
        <div className="stack gap-10">
            <span className="body-s">
                {again ? 'Record the passage again; the new recording replaces the old one.' : 'Make voice-overs in your own voice. Read this aloud once, in a quiet room, the way you’d talk to your followers (about 20 seconds):'}
            </span>
            <blockquote className={styles.voicePassage}>{VOICE_PASSAGE}</blockquote>
            {since === null ? (
                <button type="button" className="btn btn-secondary" onClick={() => void start()} disabled={disabled || !!busy}>
                    {busy === 'preparing' ? <><span className="spinner" />Preparing…</> : <><Icon name="mic" />{take ? 'Record it again' : 'Record your voice'}</>}
                </button>
            ) : (
                <button type="button" className={`btn btn-danger ${card.recording}`} onClick={() => rec.current?.stop()}>
                    <span className={card.recDot} />Stop · <span className="num">0:{String(secsIn).padStart(2, '0')}</span>
                </button>
            )}
            {take ? (
                <>
                    <audio src={take.url} controls className={styles.voiceTake} aria-label="Your recording" />
                    <label className="row gap-8" style={{ alignItems: 'flex-start' }}>
                        <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} style={{ marginTop: 3 }} />
                        <span className="body-s">
                            <b>This is my own voice.</b> Poker Creator may keep this recording to make voice-overs in my voice for my reels, until I delete it. I won’t record anyone else.
                        </span>
                    </label>
                    <button type="button" className="btn btn-primary" onClick={() => void keep()} disabled={!mine || !!busy}>
                        {busy === 'keeping' ? <><span className="spinner" />Keeping your voice…</> : <><Icon name="check" />Keep my voice · {take.seconds.toFixed(0)} s</>}
                    </button>
                </>
            ) : null}
            {onCancel ? <button type="button" className="link" style={{ alignSelf: 'flex-start' }} onClick={onCancel}>Keep the old recording</button> : null}
            <span className="body-s text-3">Kept privately and used only for your voice-overs. Each voice-over is made from it on the spot; nothing is trained on it.</span>
            {problem ? (problem.upgrade ? <UpgradeNote role="alert">{problem.text}</UpgradeNote> : <p className={styles.warnLine} role="alert"><Icon name="alert" />{problem.text}</p>) : null}
        </div>
    );
}

// ── Speaking a script ─────────────────────────────────────────────────

function Speak({ story, seconds, voice, disabled, onVoiceOver, onRedo, onDeleted }: {
    story: string;
    seconds: number;
    voice: VoiceStatus;
    disabled: boolean;
    onVoiceOver: (v: VoiceOver) => void;
    onRedo: () => void;
    onDeleted: () => void;
}) {
    const [script, setScript] = useState('');
    const [busy, setBusy] = useState<'writing' | 'speaking' | 'deleting' | null>(null);
    const [problem, setProblem] = useState<Problem>(null);
    const [sure, setSure] = useState(false);
    const long = spokenSeconds(script);
    const fit = Math.max(5, Math.min(60, Math.floor(seconds)));

    const write = async () => {
        setBusy('writing');
        setProblem(null);
        try {
            const { script: s } = await writeVoiceScript(story, fit);
            setScript(s);
        } catch (e) {
            setProblem(problemOf(e, 'The script couldn’t be written. Try again.'));
        } finally {
            setBusy(null);
        }
    };

    const speak = async () => {
        setBusy('speaking');
        setProblem(null);
        try {
            onVoiceOver(await makeVoiceOver(script.trim()));
        } catch (e) {
            setProblem(problemOf(e, 'The voice-over couldn’t be made. Try once more.'));
        } finally {
            setBusy(null);
        }
    };

    const remove = async () => {
        if (!sure) { setSure(true); return; }
        setBusy('deleting');
        try {
            await deleteVoice();
            onDeleted();
        } catch (e) {
            setProblem(problemOf(e, 'Your voice couldn’t be deleted. Try again.'));
            setBusy(null);
        }
    };

    return (
        <div className="stack gap-10">
            <div className={styles.textBox}>
                <textarea
                    value={script} rows={5} maxLength={MAX_SCRIPT} disabled={disabled || busy === 'writing'}
                    placeholder={`What should it say? About ${Math.round(fit * 2.6)} words fill ${fit} s.`}
                    onChange={(e) => setScript(e.target.value)} aria-label="Voice-over script"
                />
            </div>
            <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary btn-s" onClick={() => void write()} disabled={disabled || !!busy || story.length < 12}>
                    {busy === 'writing' ? <><span className="spinner" />Writing…</> : <><Icon name="sparkles" />{script ? 'Write it again' : 'Write it for me'}</>}
                </button>
                {script.trim() ? <span className="body-s num">≈ {long.toFixed(0)} s{long > seconds + 1 ? ` · longer than the ${Math.floor(seconds)} s left` : ''}</span> : null}
            </div>
            <button type="button" className="btn btn-primary" onClick={() => void speak()} disabled={disabled || !!busy || script.trim().length < 3}>
                {busy === 'speaking' ? <><span className="spinner" />Speaking in your voice…</> : <><Icon name="mic" />Make the voice-over</>}
            </button>
            <span className="body-s">It goes on at the playhead with subtitles, timed word by word. Drag the subtitles on the reel to move them.</span>
            {problem ? (problem.upgrade ? <UpgradeNote role="alert">{problem.text}</UpgradeNote> : <p className={styles.warnLine} role="alert"><Icon name="alert" />{problem.text}</p>) : null}
            <div className="row gap-8 body-s text-3" style={{ flexWrap: 'wrap' }}>
                <Icon name="mic" />
                <span className="grow">Your voice · {voice.seconds.toFixed(0)} s, recorded {new Date(voice.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                <button type="button" className="link" onClick={onRedo} disabled={!!busy}>Record again</button>
                <button type="button" className="link" onClick={() => void remove()} disabled={!!busy}>{busy === 'deleting' ? 'Deleting…' : sure ? 'Delete it for good?' : 'Delete'}</button>
            </div>
        </div>
    );
}
