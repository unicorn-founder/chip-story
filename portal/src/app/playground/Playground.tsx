'use client';

// src/app/playground/Playground.tsx
//
// The interactive demo. Sends either a sample id or an uploaded photo to
// /api/playground, which holds the demo key server-side and forwards to the
// real API — so what you see is a genuine live call, not a canned result.
//
// Uploads deliberately do NOT re-crop, pad or reshape the image before sending.
// Measured repeatedly: any re-framing changes how large the chips appear to the
// model and moves the count. Whatever the user picked goes up as-is, which is
// also what the API does with a customer's own request.

import { useState } from 'react';
import Link from 'next/link';
import type { PlaygroundSample } from './samples';

interface RunResponse {
    ok: boolean;
    status: number;
    duration_ms: number;
    sample: {
        id: string;
        label: string;
        file: string;
        denominations: { value: number; color_name?: string }[];
        expectedTotal: number | null;
        expectRejection: boolean;
        note: string | null;
    };
    result: Record<string, unknown> | null;
}

const fmt = (n: number) => n.toLocaleString('en-GB');

function curlFor(sample: PlaygroundSample, apiBase: string): string {
    const denoms = JSON.stringify(sample.denominations);
    return `curl ${apiBase}/api/v1/count \\
  -H "Authorization: Bearer $CHIPS_STORY_API_KEY" \\
  -F "image=@${sample.file}" \\
  -F 'denominations=${denoms}'`;
}

/** The same call, for a photo the visitor supplied rather than one of ours. */
function curlForUpload(
    filename: string,
    denominations: { value: number; color_name?: string }[],
    apiBase: string
): string {
    return `curl ${apiBase}/api/v1/count \\
  -H "Authorization: Bearer $CHIPS_STORY_API_KEY" \\
  -F "image=@${filename}" \\
  -F 'denominations=${JSON.stringify(denominations)}'`;
}

function ResultView({ run }: { run: RunResponse }) {
    const r = run.result as
        | {
              total?: number;
              chip_count?: number;
              stack_count?: number;
              denominations?: { value: number; count: number; subtotal: number; needs_review: boolean }[];
              unmatched_chips?: number;
              error?: { code?: string; message?: string };
          }
        | null;

    // A rejection on the deliberately-bad sample is the demo working.
    const rejected = !run.ok && r?.error?.code === 'invalid_framing';
    if (rejected) {
        return (
            <div className={run.sample.expectRejection ? 'alert alert--success' : 'alert alert--error'}>
                <div>
                    <strong>
                        {run.sample.expectRejection ? 'Rejected, as expected — ' : 'Rejected — '}
                        <code className="code">{run.status}</code>{' '}
                        <code className="code">invalid_framing</code>
                    </strong>
                    <p style={{ marginTop: 6 }}>{r?.error?.message}</p>
                    {run.sample.note && (
                        <p style={{ marginTop: 6, color: 'var(--text-muted)' }}>{run.sample.note}</p>
                    )}
                </div>
            </div>
        );
    }

    if (!run.ok) {
        return (
            <div className="alert alert--error">
                <div>
                    <strong>
                        <code className="code">{run.status}</code>{' '}
                        <code className="code">{r?.error?.code ?? 'error'}</code>
                    </strong>
                    <p style={{ marginTop: 6 }}>{r?.error?.message ?? 'The request failed.'}</p>
                </div>
            </div>
        );
    }

    const total = r?.total ?? 0;
    const expected = run.sample.expectedTotal;
    const delta = expected != null ? total - expected : null;

    return (
        <div className="stack-sm">
            <div className="stat-grid">
                <div className="stat">
                    <div className="stat__label">Total counted</div>
                    <div className="stat__value stat__value--accent">{fmt(total)}</div>
                    {expected != null && (
                        <div className="stat__sub">
                            {delta === 0 ? (
                                <span style={{ color: 'var(--accent-text)' }}>exact match</span>
                            ) : (
                                <>
                                    hand count {fmt(expected)} ·{' '}
                                    <span style={{ color: 'var(--warn-text)' }}>
                                        {delta! > 0 ? '+' : ''}
                                        {fmt(delta!)}
                                    </span>
                                </>
                            )}
                        </div>
                    )}
                </div>
                <div className="stat">
                    <div className="stat__label">Chips</div>
                    <div className="stat__value stat__value--muted">{fmt(r?.chip_count ?? 0)}</div>
                    <div className="stat__sub">across {r?.stack_count ?? 0} stacks</div>
                </div>
                <div className="stat">
                    <div className="stat__label">Took</div>
                    <div className="stat__value stat__value--muted">
                        {(run.duration_ms / 1000).toFixed(1)}s
                    </div>
                    <div className="stat__sub">end to end</div>
                </div>
            </div>

            {!!r?.denominations?.length && (
                <div className="table-wrap">
                    <table className="table" style={{ minWidth: 420 }}>
                        <thead>
                            <tr>
                                <th>Denomination</th>
                                <th style={{ textAlign: 'right' }}>Count</th>
                                <th style={{ textAlign: 'right' }}>Subtotal</th>
                                <th>Confidence</th>
                            </tr>
                        </thead>
                        <tbody>
                            {r.denominations.map((d) => (
                                <tr key={d.value}>
                                    <td className="mono td-strong">{fmt(d.value)}</td>
                                    <td className="num">{d.count}</td>
                                    <td className="num">{fmt(d.subtotal)}</td>
                                    <td>
                                        <span className={`badge badge--${d.needs_review ? 'warn' : 'good'}`}>
                                            {d.needs_review ? 'needs review' : 'confident'}
                                        </span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {!!r?.unmatched_chips && (
                <p className="prose" style={{ fontSize: 'var(--step--1)' }}>
                    {r.unmatched_chips} chip{r.unmatched_chips === 1 ? '' : 's'} counted but not
                    valued — included in the chip count, excluded from the total.
                </p>
            )}
        </div>
    );
}

const UPLOAD = '__upload__';
/** Matches the API's own ceiling, so the rejection happens here with a useful
 *  message rather than as a 413 after a slow upload. */
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export interface ParsedDenomination {
    value: number;
    color_name?: string;
}

/**
 * Free text -> the denominations array the API expects.
 *
 * One entry per comma or new line, each "value" or "value colour" — so
 * "100 black, 500 purple" and a colour-per-line both work. The colour name is
 * optional but worth asking for: it is a whole resolution tier (94.2% accurate
 * on its own) and it cross-checks OCR, so a stack whose printed face is
 * unreadable can still be valued.
 *
 * Thousands separators are tolerated INSIDE an entry as spaces, dots or
 * apostrophes — but not commas, since a comma is what separates entries. "5,000"
 * would silently become two denominations, so it is caught and explained.
 */
function parseDenominations(raw: string):
    | { ok: true; values: ParsedDenomination[] }
    | { ok: false; error: string } {
    const parts = raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return { ok: false, error: 'Enter at least one denomination.' };

    const values: ParsedDenomination[] = [];
    for (const part of parts) {
        // Leading number (with optional space/dot/apostrophe grouping), then an
        // optional colour name.
        const m = part.match(/^([0-9][0-9\s.']*)\s*(.*)$/);
        if (!m) {
            if (/^0{2,}$/.test(part)) {
                return { ok: false, error: `Use a space or a dot inside a number — "5 000" or "5.000", not "5,000". A comma starts a new denomination.` };
            }
            return { ok: false, error: `"${part}" should start with a number, e.g. "1000 yellow".` };
        }
        const n = Number(m[1].replace(/[\s.']/g, ''));
        if (!Number.isInteger(n) || n <= 0) {
            return { ok: false, error: `"${part}" is not a whole number above zero.` };
        }
        if (values.some((v) => v.value === n)) return { ok: false, error: `${n} is listed twice.` };

        const colour = m[2].trim();
        if (colour && !/^[\p{L}][\p{L}\s-]{0,23}$/u.test(colour)) {
            return { ok: false, error: `"${colour}" does not look like a colour name.` };
        }
        values.push(colour ? { value: n, color_name: colour } : { value: n });
    }
    if (values.length > 12) return { ok: false, error: 'Twelve denominations is the most this demo takes.' };
    return { ok: true, values };
}

export function Playground({ samples, apiBase }: { samples: PlaygroundSample[]; apiBase: string }) {
    const [selected, setSelected] = useState(samples[0]?.id ?? '');
    const [run, setRun] = useState<RunResponse | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [denomText, setDenomText] = useState('100 black, 500 purple, 1000 yellow, 5000 orange');
    const [dragging, setDragging] = useState(false);

    const uploading = selected === UPLOAD;
    const sample = samples.find((s) => s.id === selected) ?? samples[0];
    if (!sample) return null;

    /** Drag and drop. Switching to the upload tab on drop means dropping a photo
     *  while a sample is selected does the obvious thing instead of nothing. */
    function onDrop(e: React.DragEvent) {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files?.[0] ?? null;
        if (!f) return;
        setSelected(UPLOAD);
        pickFile(f);
    }
    function onDragOver(e: React.DragEvent) {
        // Both handlers must preventDefault or the browser navigates to the file.
        e.preventDefault();
        if (e.dataTransfer.types.includes('Files')) setDragging(true);
    }

    function pickFile(f: File | null) {
        setRun(null);
        setError(null);
        if (preview) URL.revokeObjectURL(preview);
        if (!f) { setFile(null); setPreview(null); return; }
        if (!f.type.startsWith('image/')) { setFile(null); setPreview(null); setError('That is not an image file.'); return; }
        if (f.size > MAX_UPLOAD_BYTES) { setFile(null); setPreview(null); setError('Images must be under 15 MB.'); return; }
        setFile(f);
        setPreview(URL.createObjectURL(f));
    }

    async function go() {
        setError(null);
        setRun(null);

        let body: BodyInit;
        let headers: HeadersInit | undefined;
        if (uploading) {
            if (!file) { setError('Choose a photo first.'); return; }
            const parsed = parseDenominations(denomText);
            if (!parsed.ok) { setError(parsed.error); return; }
            const form = new FormData();
            // Sent exactly as chosen — no client-side resize or crop. See the
            // note at the top of this file.
            form.append('image', file, file.name);
            form.append('denominations', JSON.stringify(parsed.values));
            body = form;
        } else {
            body = JSON.stringify({ sample_id: selected });
            headers = { 'Content-Type': 'application/json' };
        }

        setBusy(true);
        try {
            const res = await fetch('/api/playground', { method: 'POST', ...(headers ? { headers } : {}), body });
            const payload = await res.json();
            if (!res.ok) {
                setError(payload?.error ?? 'The demo is unavailable right now.');
                return;
            }
            setRun(payload as RunResponse);
        } catch {
            setError('Could not reach the demo. Check your connection and retry.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="card card--accent">
            <header className="card__head">
                <h2 className="card__title">Try it</h2>
                <p className="card__hint">
                    A real call against the live API — same endpoint, same models, same
                    latency you would get. Pick one of ours, or upload your own.
                </p>
            </header>

            <div className="row" style={{ gap: 8, marginBottom: 16 }}>
                {samples.map((s) => (
                    <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                            setSelected(s.id);
                            setRun(null);
                            setError(null);
                        }}
                        className={`btn btn--sm ${s.id === selected ? 'btn--secondary' : 'btn--ghost'}`}
                        aria-pressed={s.id === selected}
                    >
                        {s.label}
                    </button>
                ))}
                <button
                    type="button"
                    onClick={() => { setSelected(UPLOAD); setRun(null); setError(null); }}
                    className={`btn btn--sm ${uploading ? 'btn--secondary' : 'btn--ghost'}`}
                    aria-pressed={uploading}
                >
                    Upload your own
                </button>
            </div>

            <div
                className={`playground__grid${dragging ? ' playground__grid--dropping' : ''}`}
                onDragOver={onDragOver}
                onDragEnter={onDragOver}
                onDragLeave={(e) => {
                    // Only clear when the pointer leaves the grid itself, not when
                    // it crosses between children.
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
                }}
                onDrop={onDrop}
            >
                <figure className="playground__figure">
                    {/* Plain <img>: local assets, or an object URL for an upload —
                        the optimiser buys nothing for either. */}
                    {dragging ? (
                        <div className="playground__img playground__img--empty playground__img--drop">
                            Drop the photo to count it
                        </div>
                    ) : uploading && !preview ? (
                        <div className="playground__img playground__img--empty">
                            No photo chosen yet — drop one here, or browse below
                        </div>
                    ) : (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                            src={uploading && preview ? preview : `/samples/${sample.file}`}
                            alt={uploading ? (file?.name ?? 'your photo') : sample.label}
                            className="playground__img"
                        />
                    )}
                    <figcaption className="playground__caption">
                        {uploading
                            ? (file ? file.name : 'JPEG or PNG, under 15 MB')
                            : sample.denominations.map((d) => fmt(d.value)).join(' · ')}
                    </figcaption>
                </figure>

                <div className="stack-sm" style={{ minWidth: 0 }}>
                    {uploading && (
                        <>
                            <div className="field">
                                <label className="field__label" htmlFor="pg-file">Your photo</label>
                                <input
                                    id="pg-file"
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
                                />
                                <p className="field__hint">
                                    Or drop a photo anywhere on this panel. Sent exactly as you chose
                                    it — we do not crop or resize it first. One row of stacks, side
                                    on, centred in the frame, filling it.
                                </p>
                            </div>
                            <div className="field">
                                <label className="field__label" htmlFor="pg-denoms">
                                    Denominations on the table
                                </label>
                                <input
                                    id="pg-denoms"
                                    type="text"
                                    className="input"
                                    value={denomText}
                                    onChange={(e) => { setDenomText(e.target.value); setRun(null); }}
                                    placeholder="100 black, 500 purple, 1000 yellow, 5000 orange"
                                />
                                <p className="field__hint">
                                    One per comma: the value, then the chip&apos;s colour if you know
                                    it. The colour is optional but helps — it cross-checks the printed
                                    face and can value a stack whose face is unreadable. List every
                                    value that could be present and no more, since extra values give
                                    the reader more chances to pick wrong.
                                </p>
                            </div>
                        </>
                    )}

                    <button type="button" className="btn btn--primary" onClick={go} disabled={busy}>
                        {busy ? 'Counting… (about 6s)' : uploading ? 'Count my photo' : 'Run this photo'}
                    </button>

                    {error && (
                        <div className="alert alert--error" role="alert">
                            {error}
                        </div>
                    )}

                    {run && <ResultView run={run} />}

                    {run && (
                        <div className="stack-sm">
                            <div className="row" style={{ justifyContent: 'space-between' }}>
                                <span className="eyebrow">The same call, as curl</span>
                                <button
                                    type="button"
                                    className="btn btn--ghost btn--sm"
                                    onClick={async () => {
                                        try {
                                            await navigator.clipboard.writeText(curlFor(sample, apiBase));
                                            setCopied(true);
                                            setTimeout(() => setCopied(false), 2000);
                                        } catch {
                                            setCopied(false);
                                        }
                                    }}
                                >
                                    {copied ? 'Copied' : 'Copy'}
                                </button>
                            </div>
                            <pre className="pre">
                                <code>
                                    {uploading
                                        ? curlForUpload(run.sample.file, run.sample.denominations, apiBase)
                                        : curlFor(sample, apiBase)}
                                </code>
                            </pre>
                            <p className="prose" style={{ fontSize: 'var(--step--1)' }}>
                                <Link href="/signup" className="link">
                                    Get your own key
                                </Link>{' '}
                                to run this from your own code.
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
