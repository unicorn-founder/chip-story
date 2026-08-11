'use client';

// src/app/docs/Playground.tsx
//
// "Try it" widget at the top of the docs. Sends a sample id to
// /api/playground, which holds the demo key server-side and forwards to the
// real API — so what you see here is a genuine live call, not a canned result.

import { useState } from 'react';
import Link from 'next/link';
import type { PlaygroundSample } from '../playground/samples';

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
    demo_runs_remaining: number;
}

const fmt = (n: number) => n.toLocaleString('en-GB');

function curlFor(sample: PlaygroundSample, apiBase: string): string {
    const denoms = JSON.stringify(sample.denominations);
    return `curl ${apiBase}/api/v1/count \\
  -H "Authorization: Bearer $CHIPS_STORY_API_KEY" \\
  -F "image=@${sample.file}" \\
  -F 'denominations=${denoms}'`;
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

export function Playground({ samples, apiBase }: { samples: PlaygroundSample[]; apiBase: string }) {
    const [selected, setSelected] = useState(samples[0]?.id ?? '');
    const [run, setRun] = useState<RunResponse | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    const sample = samples.find((s) => s.id === selected) ?? samples[0];
    if (!sample) return null;

    async function go() {
        setBusy(true);
        setError(null);
        setRun(null);
        try {
            const res = await fetch('/api/playground', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sample_id: selected }),
            });
            const body = await res.json();
            if (!res.ok) {
                setError(body?.error ?? 'The demo is unavailable right now.');
                return;
            }
            setRun(body as RunResponse);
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
                    latency you would get. Pick a photo and run it.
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
            </div>

            <div className="playground__grid">
                <figure className="playground__figure">
                    {/* Plain <img>: these are fixed-size local assets and the
                        optimiser buys nothing here. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={`/samples/${sample.file}`}
                        alt={sample.label}
                        className="playground__img"
                    />
                    <figcaption className="playground__caption">
                        {sample.denominations.map((d) => fmt(d.value)).join(' · ')}
                    </figcaption>
                </figure>

                <div className="stack-sm" style={{ minWidth: 0 }}>
                    <button type="button" className="btn btn--primary" onClick={go} disabled={busy}>
                        {busy ? 'Counting… (about 6s)' : 'Run this photo'}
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
                                <code>{curlFor(sample, apiBase)}</code>
                            </pre>
                            <p className="prose" style={{ fontSize: 'var(--step--1)' }}>
                                {run.demo_runs_remaining} demo run
                                {run.demo_runs_remaining === 1 ? '' : 's'} left this hour.{' '}
                                <Link href="/signup" className="link">
                                    Get your own key
                                </Link>{' '}
                                to run it on your own photos.
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
