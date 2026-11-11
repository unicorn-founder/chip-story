'use client';

// src/components/tournaments/CountFlow.tsx
//
// Count a stack photo: the phone's chip-processing.tsx and chip-detail.tsx in
// one dialog. Pick a photo; it goes to chip-photos/<event>/snapshots/<capture
// id>.jpg with the browser Supabase client; the backend's chips/scan streams
// back `framing` (a bad shot comes back here with its reason, to retake), then
// `count`. The total and the breakdown can be corrected before saving, and the
// save keeps the AI's answer beside the confirmed one, as the phone does.
//
// The capture id names the photo and becomes the snapshot's id, so a retry
// after an error reuses the upload instead of sending the photo again.

import { useEffect, useRef, useState, type DragEvent } from 'react';
import Link from 'next/link';
import { saveScannedStack, type ScanSave } from '@/app/(studio)/tournaments/actions';
import { createClient } from '@/lib/supabase/browser';
import { streamBackend } from '@/lib/backend';
import { formatNumber, inBlinds } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/client';
import { ChipDisc } from './ChipDisc';
import { attempt } from './guarded';
import type { EventChip } from './lib';
import styles from './dialogs.module.css';

/** Carried over from the last update onto the new stack. */
export interface LastStack {
    bigBlind: number | null;
    playersRemaining: number | null;
    totalPlayers: number | null;
}

interface Denomination {
    value: number;
    count: number;
    color: string | null;
    needsReview: boolean;
}

interface Count {
    total: number;
    denominations: Denomination[];
    chips: number;
    stacks: number;
}

type Step =
    | { kind: 'pick'; retake?: string }
    | { kind: 'working'; phase: 'uploading' | 'checking' | 'counting'; stacks: number | null }
    | { kind: 'error'; message: string; retry: boolean }
    | { kind: 'result'; count: Count; captureId: string; photoUrl: string };

/** The longest edge sent: a 12 MP phone photo, well under the backend's 15 MB limit as a JPEG. */
const MAX_EDGE = 4032;

/** Any photo the browser can open → an upright JPEG, the format the stack path names. */
async function toJpeg(file: File): Promise<Blob> {
    let bitmap: ImageBitmap;
    try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
        if (file.type === 'image/jpeg') return file;
        throw new Error('This photo’s format can’t be opened here. Use a JPEG or PNG.');
    }
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t prepare the photo.'))), 'image/jpeg', 0.92));
}

const digits = (s: string) => {
    const n = parseInt(s.replace(/[\s,.'’]/g, ''), 10);
    return Number.isSafeInteger(n) ? n : null;
};

export function CountFlow({ eventId, chips, last, tournament, onClose, onEditChips }: {
    eventId: string;
    chips: EventChip[];
    last: LastStack;
    tournament: boolean;
    onClose: () => void;
    onEditChips: () => void;
}) {
    const [step, setStep] = useState<Step>({ kind: 'pick' });
    const [preview, setPreview] = useState<string | null>(null);
    const capture = useRef<{ id: string; file: File; url: string | null } | null>(null);
    const abort = useRef<AbortController | null>(null);

    // Stop a running count and free the preview when the dialog closes.
    useEffect(() => () => abort.current?.abort(), []);
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

    function choose(file: File | undefined) {
        if (!file) return;
        if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
            setStep({ kind: 'error', message: 'That isn’t a photo. Choose a picture of your stack.', retry: false });
            return;
        }
        setPreview(URL.createObjectURL(file));
        capture.current = { id: crypto.randomUUID(), file, url: null };
        void run();
    }

    async function run() {
        const c = capture.current;
        if (!c) return;
        abort.current?.abort();
        const ctrl = new AbortController();
        abort.current = ctrl;
        try {
            if (!c.url) {
                setStep({ kind: 'working', phase: 'uploading', stacks: null });
                const jpeg = await toJpeg(c.file);
                const supabase = createClient();
                const path = `${eventId}/snapshots/${c.id}.jpg`;
                const { error } = await supabase.storage.from('chip-photos').upload(path, jpeg, { contentType: 'image/jpeg', upsert: true });
                if (error) throw new Error('Couldn’t upload the photo. Try again.');
                c.url = supabase.storage.from('chip-photos').getPublicUrl(path).data.publicUrl;
            }
            if (ctrl.signal.aborted) return;
            setStep({ kind: 'working', phase: 'checking', stacks: null });

            const outcome: { retake: string | null; count: Count | null; error: string | null } = { retake: null, count: null, error: null };
            await streamBackend('chips/scan', { imageUrl: c.url, eventId }, (ev) => {
                if (ev.phase === 'framing') {
                    if (!ev.valid) outcome.retake = typeof ev.reason === 'string' && ev.reason ? ev.reason : 'The stacks weren’t clear enough to count.';
                    else setStep({ kind: 'working', phase: 'counting', stacks: typeof ev.stackCount === 'number' ? ev.stackCount : null });
                } else if (ev.phase === 'count') {
                    const denominations = (Array.isArray(ev.denominations) ? ev.denominations : []) as Denomination[];
                    outcome.count = {
                        total: Number(ev.total) || 0,
                        denominations: denominations.map((d) => ({ value: Number(d.value), count: Number(d.count) || 0, color: d.color ?? null, needsReview: !!d.needsReview })),
                        chips: Number(ev.count) || 0,
                        stacks: Number(ev.stackCount) || 0,
                    };
                } else if (ev.phase === 'error') {
                    outcome.error = typeof ev.error === 'string' ? ev.error : 'Something went wrong counting the photo.';
                }
            }, ctrl.signal);
            if (ctrl.signal.aborted) return;

            if (outcome.retake) {
                // A new photo gets a new capture id; this one stays as the phone leaves it.
                capture.current = null;
                setStep({ kind: 'pick', retake: outcome.retake });
                return;
            }
            if (outcome.error) throw new Error(outcome.error);
            if (!outcome.count) throw new Error('The count didn’t come back. Try again.');
            setStep({ kind: 'result', count: outcome.count, captureId: c.id, photoUrl: c.url });
        } catch (e) {
            if (ctrl.signal.aborted) return;
            setStep({ kind: 'error', message: e instanceof Error ? e.message : 'Something went wrong. Try again.', retry: true });
        }
    }

    function retake() {
        abort.current?.abort();
        capture.current = null;
        setPreview(null);
        setStep({ kind: 'pick' });
    }

    return (
        <>
            <div className="dialog-head">
                <div className="grow stack gap-4">
                    <h2 className="h-3">Count a stack photo</h2>
                    <p className="body-s">One photo of all your stacks. The count reads each chip’s value and adds them up.</p>
                </div>
                <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
            </div>

            {step.kind === 'pick' ? (
                chips.length === 0 ? (
                    <div className={styles.body}>
                        <Banner
                            kind="info"
                            title="Counting needs the chips set first"
                            action={<button type="button" className="btn btn-primary btn-s" onClick={onEditChips}>Set up chips</button>}
                        >
                            Add the values and colours in play, so the count knows what each chip is worth.
                        </Banner>
                    </div>
                ) : (
                    <Picker retake={step.retake} onPick={choose} />
                )
            ) : null}

            {step.kind === 'working' ? <Working preview={preview} phase={step.phase} stacks={step.stacks} onCancel={retake} /> : null}

            {step.kind === 'error' ? (
                <div className={styles.body}>
                    <Banner kind="warning" title="Couldn’t count that photo">{step.message}</Banner>
                    <div className="row gap-10">
                        {step.retry ? <button type="button" className="btn btn-primary" onClick={() => void run()}><Icon name="refresh" /> Try again</button> : null}
                        <button type="button" className="btn btn-secondary" onClick={retake}><Icon name="camera" /> Choose another photo</button>
                        <Link href={`/tournaments/${eventId}/stack`} className="btn btn-ghost">Type the number instead</Link>
                    </div>
                </div>
            ) : null}

            {step.kind === 'result' ? (
                <Confirm
                    eventId={eventId}
                    captureId={step.captureId}
                    photoUrl={step.photoUrl}
                    preview={preview}
                    count={step.count}
                    chips={chips}
                    last={last}
                    tournament={tournament}
                    onRetake={retake}
                    onSaved={onClose}
                />
            ) : null}
        </>
    );
}

function Picker({ retake, onPick }: { retake?: string; onPick: (f: File | undefined) => void }) {
    const [over, setOver] = useState(false);
    const drop = (e: DragEvent) => {
        e.preventDefault();
        setOver(false);
        onPick(e.dataTransfer.files[0]);
    };
    return (
        <div className={styles.body}>
            {retake ? <Banner kind="warning" title="Retake the photo">{retake}</Banner> : null}
            <label
                className={`${styles.drop} ${over ? styles.over : ''}`}
                onDragOver={(e) => { e.preventDefault(); setOver(true); }}
                onDragLeave={() => setOver(false)}
                onDrop={drop}
            >
                <span className="tile accent" style={{ width: 48, height: 48, borderRadius: 14 }}><Icon name="camera" /></span>
                {/* A phone can't drop a file; tapping offers the camera or the library. */}
                <span className="h-4"><span className="hide-phone">Drop a photo of your stack</span><span className={styles.onPhone}>Take or choose a photo</span></span>
                <span className="body-s"><span className="hide-phone">or <span className="link">choose one</span> · </span>JPEG, PNG or HEIC</span>
                <input type="file" accept="image/*,.heic,.heif" className="sr-only" onChange={(e) => onPick(e.target.files?.[0])} />
            </label>
            <ul className={styles.tips}>
                <li><Icon name="check" size={14} /> From about 45°, so the edges of the chips show</li>
                <li><Icon name="check" size={14} /> Every stack in frame, nothing else on the felt</li>
                <li><Icon name="check" size={14} /> Sharp and well lit</li>
            </ul>
        </div>
    );
}

function Working({ preview, phase, stacks, onCancel }: { preview: string | null; phase: 'uploading' | 'checking' | 'counting'; stacks: number | null; onCancel: () => void }) {
    const order = ['uploading', 'checking', 'counting'] as const;
    const at = order.indexOf(phase);
    const status = (i: number) => (at > i ? 'done' : at === i ? 'active' : 'pending');
    const steps: [string, 'done' | 'active' | 'pending'][] = [
        [at > 0 ? 'Photo uploaded' : 'Uploading the photo', status(0)],
        [at > 1 ? (stacks ? `${stacks} stack${stacks === 1 ? '' : 's'} in frame` : 'Framing looks good') : 'Checking the framing', status(1)],
        ['Counting the stacks', status(2)],
        ['Reading the values', status(2)],
    ];
    return (
        <div className={styles.split}>
            <div className={styles.photo}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL */}
                {preview ? <img src={preview} alt="Your stack photo" /> : null}
                <span className={styles.scan} aria-hidden />
            </div>
            <div className="stack gap-16">
                <h3 className="h-3">Counting…</h3>
                <ol className={styles.steps} aria-live="polite">
                    {steps.map(([label, s]) => (
                        <li key={label} data-status={s}>
                            <span className={styles.stepMark}>{s === 'done' ? <Icon name="check" size={12} /> : s === 'active' ? <span className="spinner" style={{ width: 12, height: 12 }} /> : null}</span>
                            {label}
                        </li>
                    ))}
                </ol>
                <div><button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button></div>
            </div>
        </div>
    );
}

function Confirm({ eventId, captureId, photoUrl, preview, count, chips, last, tournament, onRetake, onSaved }: {
    eventId: string;
    captureId: string;
    photoUrl: string;
    preview: string | null;
    count: Count;
    chips: EventChip[];
    last: LastStack;
    tournament: boolean;
    onRetake: () => void;
    onSaved: () => void;
}) {
    const toast = useToast();
    // One row per value in play or counted, highest first; counts start at the AI's.
    const values = [...new Set([...chips.map((c) => c.value), ...count.denominations.map((d) => d.value)])].sort((a, b) => b - a);
    const ai = new Map(count.denominations.map((d) => [d.value, d]));
    const [counts, setCounts] = useState<Record<number, string>>(() => Object.fromEntries(values.map((v) => [v, String(ai.get(v)?.count ?? 0)])));
    const [total, setTotal] = useState(String(count.total));
    const [bb, setBb] = useState(last.bigBlind ? String(last.bigBlind) : '');
    const [left, setLeft] = useState(last.playersRemaining ? String(last.playersRemaining) : '');
    const [field, setField] = useState(last.totalPlayers ? String(last.totalPlayers) : '');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const countOf = (v: number) => digits(counts[v] ?? '') ?? 0;
    const breakdown = values.reduce((s, v) => s + v * countOf(v), 0);
    const totalN = digits(total);
    const bbN = digits(bb);

    function setCount(v: number, text: string) {
        const next = { ...counts, [v]: text };
        setCounts(next);
        // A corrected count corrects the total with it.
        setTotal(String(values.reduce((s, x) => s + x * (digits(next[x] ?? '') ?? 0), 0)));
    }

    async function save() {
        if (totalN == null) {
            setError('Enter the stack as a number of chips.');
            return;
        }
        const chipId = (v: number) => chips.find((c) => c.value === v)?.id ?? String(v);
        const scan: ScanSave = {
            id: captureId,
            photoUrl,
            total: totalN,
            bigBlind: bbN,
            playersRemaining: tournament ? digits(left) : null,
            totalPlayers: tournament ? digits(field) : null,
            chipCounts: values.filter((v) => countOf(v) > 0).map((v) => ({ chip_id: chipId(v), value: v, count: countOf(v), subtotal: v * countOf(v) })),
            aiTotal: count.total,
            aiChipCounts: count.denominations.map((d) => ({ value: d.value, count: d.count })),
            corrections: values
                .filter((v) => (ai.get(v)?.count ?? 0) !== countOf(v))
                .map((v) => ({ value: v, ai_count: ai.get(v)?.count ?? 0, final_count: countOf(v), needs_review: ai.get(v)?.needsReview ?? false })),
        };
        setSaving(true);
        setError(null);
        const res = await attempt(() => saveScannedStack(eventId, scan));
        setSaving(false);
        if (res.error) {
            setError(res.error);
            return;
        }
        toast({ kind: 'success', message: `Stack saved · ${formatNumber(totalN)}` });
        onSaved();
    }

    const review = count.denominations.some((d) => d.needsReview);
    return (
        <>
            <div className={styles.split}>
                <div className={styles.photo}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- the photo just counted */}
                    <img src={preview ?? photoUrl} alt="Your stack photo" />
                </div>
                <div className="stack gap-16">
                    <label className="field">
                        <span className="label">Your stack</span>
                        <input className={`input num ${styles.total}`} inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} aria-invalid={totalN == null || undefined} />
                        <span className="hint">
                            {[`${formatNumber(count.chips)} chips`, `${count.stacks} stack${count.stacks === 1 ? '' : 's'}`, totalN != null && bbN ? `${inBlinds(totalN, bbN)} BB` : null].filter(Boolean).join(' · ')}
                            {totalN != null && totalN !== breakdown ? ` · the breakdown adds up to ${formatNumber(breakdown)}` : ''}
                        </span>
                    </label>
                    {review ? <Banner kind="warning" title="Check the flagged counts">The count wasn’t sure of these. Fix any that are off; the total follows.</Banner> : null}
                    <div className={styles.breakdown} role="table" aria-label="Chips counted">
                        {values.map((v) => {
                            const chip = chips.find((c) => c.value === v);
                            const d = ai.get(v);
                            return (
                                <div key={v} className={styles.denom} role="row">
                                    <ChipDisc color={chip?.color ?? d?.color} colorName={chip?.color_name} size={24} />
                                    <span className="num" role="cell">{formatNumber(v)}</span>
                                    <span className="text-3" role="cell">×</span>
                                    <input
                                        className={`input num ${styles.countInput}`}
                                        inputMode="numeric"
                                        aria-label={`How many ${formatNumber(v)} chips`}
                                        value={counts[v] ?? ''}
                                        onChange={(e) => setCount(v, e.target.value)}
                                    />
                                    <span className={`num ${styles.subtotal}`} role="cell">{formatNumber(v * countOf(v))}</span>
                                    {d?.needsReview ? <span className="badge amber">Check</span> : <span />}
                                </div>
                            );
                        })}
                    </div>
                    <div className={tournament ? styles.carry : undefined}>
                        <label className="field">
                            <span className="label">Big blind</span>
                            <input className="input num" inputMode="numeric" placeholder="—" value={bb} onChange={(e) => setBb(e.target.value)} />
                        </label>
                        {tournament ? (
                            <>
                                <label className="field">
                                    <span className="label">Players left</span>
                                    <input className="input num" inputMode="numeric" placeholder="—" value={left} onChange={(e) => setLeft(e.target.value)} />
                                </label>
                                <label className="field">
                                    <span className="label">of</span>
                                    <input className="input num" inputMode="numeric" placeholder="total" value={field} onChange={(e) => setField(e.target.value)} />
                                </label>
                            </>
                        ) : null}
                    </div>
                    {error ? <Banner kind="error" title={error} /> : null}
                </div>
            </div>
            <div className="dialog-foot">
                <button type="button" className="btn btn-ghost" onClick={onRetake}><Icon name="camera" /> Retake</button>
                <div className="grow" />
                <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
                    {saving ? <span className="spinner" /> : <Icon name="check" />} Save stack
                </button>
            </div>
        </>
    );
}
