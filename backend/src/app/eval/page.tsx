'use client';
//
// /eval — the evaluation harness.
//
// Deliberately NOT part of /review. That page is an operator tool for triaging
// live snapshots, and its test tab is a smoke test: one PASS/FAIL per image,
// results living in browser state until the tab closes. This page is a
// measurement instrument — ground truth is captured per STACK, every sweep is
// persisted with a git sha so accuracy has a trend line, and a case can be run
// repeatedly to tell a real regression apart from OCR non-determinism.
//
// The labelling workbench is the centre of it: run the pipeline on a photo,
// then correct what it got wrong, stack by stack or denomination by
// denomination, and save the corrected figures as ground truth.

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CaseScore, FailureBucket, PipelineDebugStack, RunMetrics } from '@/app/lib/eval-scoring';

const ACCENT = '#D4E815', BG = '#111412', SURFACE = '#1c1f1c', BORDER = '#2a2e2a';
const TEXT = '#eef0ee', DIM = '#8a918a', RED = '#ff6b6b', AMBER = '#E8B84E', GOOD = '#4ade80';

type Split = 'regression' | 'representative' | 'holdout';
type LabelSource = 'manual' | 'ai_confirmed' | 'ai_corrected';
type Api = (p: string, i?: RequestInit) => Promise<Response>;

interface ChipRef { value: number; color: string | null; colorName: string | null }
interface EventOpt { id: string; name: string; chips: ChipRef[] }

interface ExpectedStack { value: number | null; count: number }

interface EvalCase {
    id: string;
    eventId: string;
    eventName: string | null;
    imagePath: string;
    imageUrl: string;
    label: string | null;
    notes: string | null;
    expectedStacks: ExpectedStack[] | null;
    expectedDenoms: { value: number; count: number }[];
    expectedTotalChips: number | null;
    expectedTotalValue: number | null;
    labelSource: LabelSource;
    split: Split;
    tags: string[];
    labeled: boolean;
    labeledAt: string | null;
    ignored: boolean;
    ignoreReason: string | null;
    ignoreNote: string | null;
    createdAt: string;
}

interface QueueResult {
    id: string;
    caseId: string;
    repeatIndex: number;
    ok: boolean;
    error: string | null;
    score: CaseScore | null;
    caseLabel: string | null;
    imageUrl: string | null;
    labeled: boolean;
    ignored: boolean;
    ignoreReason: string | null;
}

/** Mirrors IGNORE_REASONS in app/lib/eval-cases.ts. Note what is absent: there
 *  is no "too hard" or "the model did badly". A difficult but valid photo is
 *  the signal this suite exists to capture, and letting it be excluded would
 *  make the accuracy number whatever you wanted it to be. */
const IGNORE_REASONS: { id: string; label: string; hint: string }[] = [
    { id: 'not_chip_photo', label: 'Not a chip photo', hint: 'Wrong subject entirely — nothing to count.' },
    { id: 'unreadable', label: 'No ground truth possible', hint: 'You cannot count it either: occluded, too dark, cut off.' },
    {
        id: 'illegal_layout',
        label: 'Illegal stack layout',
        hint: 'Not a single row of side-by-side stacks. Out of the counting eval, but kept as an expected rejection for the framing check.',
    },
    { id: 'duplicate', label: 'Duplicate', hint: 'The same photo is already in the set.' },
    { id: 'other', label: 'Other', hint: 'Needs a note.' },
];

interface PipelineResult {
    total: number;
    count: number;
    stackCount: number;
    denominations: { value: number; count: number }[];
    image: { width: number; height: number };
    debug?: PipelineDebugStack[];
    /** OCR tier health. Optional because results stored before the distinction
     *  existed carry no such block, and a missing value must never read as
     *  "nothing failed" — that is exactly how a gateway outage once passed for a
     *  well-behaved pipeline. */
    ocr?: { attempted: number; read: number; abstained: number; failed: number; error?: string | null };
}

interface RunSummary {
    id: string; label: string | null; gitSha: string | null; splits: string[];
    caseCount: number; repeats: number; source: string; metrics: RunMetrics | null;
    startedAt: string; finishedAt: string | null;
}

/** Ordering for the label queue: unjudged first, then failures (the ones worth
 *  a second look), then the rest, then anything ignored — kept in the queue so
 *  an exclusion can be reviewed and undone, rather than disappearing. */
function queueOrder(results: QueueResult[]): QueueResult[] {
    const rank = (r: QueueResult) =>
        r.ignored ? 3 : !r.labeled ? 0 : r.score && !r.score.pass ? 1 : 2;
    return [...results].sort((a, b) => rank(a) - rank(b));
}

const fmt = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString());
const pct = (r: number | null | undefined) => (r == null ? '—' : `${(r * 100).toFixed(1)}%`);
const dec = (n: number | null | undefined, d = 2) => (n == null ? '—' : n.toFixed(d));

/** Roll per-stack ground truth up into denomination tallies — mirrors
 *  rollUpStacks server-side so the editor previews exactly what will be saved. */
function rollUp(stacks: ExpectedStack[]) {
    const by = new Map<number, number>();
    let chips = 0, value = 0;
    for (const s of stacks) {
        const c = Number(s.count) || 0;
        chips += c;
        if (s.value == null) continue;
        value += s.value * c;
        by.set(s.value, (by.get(s.value) ?? 0) + c);
    }
    return {
        denoms: [...by.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.value - a.value),
        totalChips: chips,
        totalValue: value,
    };
}

// ---------------------------------------------------------------------------

const KEY_STORAGE = 'evalKey';
const KEY_EVENT = 'eval-key-change';

/** The stored eval key, read through useSyncExternalStore rather than an
 *  on-mount effect. getServerSnapshot returns null so the prerender and the
 *  first hydration pass agree, and the key survives a reload without the
 *  mounted-flag dance. */
function useStoredKey(): [string | null, (v: string | null) => void] {
    const subscribe = useCallback((onChange: () => void) => {
        window.addEventListener('storage', onChange);
        window.addEventListener(KEY_EVENT, onChange);
        return () => {
            window.removeEventListener('storage', onChange);
            window.removeEventListener(KEY_EVENT, onChange);
        };
    }, []);
    const value = useSyncExternalStore(
        subscribe,
        () => localStorage.getItem(KEY_STORAGE),
        () => null
    );
    const set = useCallback((v: string | null) => {
        if (v == null) localStorage.removeItem(KEY_STORAGE);
        else localStorage.setItem(KEY_STORAGE, v);
        window.dispatchEvent(new Event(KEY_EVENT));
    }, []);
    return [value, set];
}

export default function EvalPage() {
    const [key, setKey] = useStoredKey();
    const [draft, setDraft] = useState('');
    const [tab, setTab] = useState<'cases' | 'runs' | 'label'>('runs');
    const [events, setEvents] = useState<EventOpt[]>([]);
    /** Set when a run finishes or you open one, so Label knows what to work on. */
    const [activeRunId, setActiveRunId] = useState<string | null>(null);

    const api: Api = useCallback(async (path, init) => {
        const res = await fetch(path, { ...init, headers: { 'x-eval-key': key ?? '', ...(init?.headers || {}) } });
        if (res.status === 401) { setKey(null); throw new Error('Bad key'); }
        return res;
    }, [key, setKey]);

    useEffect(() => {
        if (!key) return;
        let cancelled = false;
        (async () => {
            try {
                const res = await api('/api/eval/events');
                const d = await res.json();
                if (!cancelled) setEvents(d.events || []);
            } catch { /* the gate handles a bad key; a failed list just stays empty */ }
        })();
        return () => { cancelled = true; };
    }, [key, api]);

    if (!key) {
        return (
            <div className="ev-gate">
                <div className="ev-gatebox">
                    <h1>Eval harness</h1>
                    <p className="ev-dim">Measurement tooling for the counting pipeline.</p>
                    <input className="ev-input" type="password" placeholder="Eval key" value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter' && draft) setKey(draft); }} />
                    <button className="ev-btn ev-primary" disabled={!draft} onClick={() => setKey(draft)}>Enter</button>
                </div>
                <Styles />
            </div>
        );
    }

    return (
        <div className="ev-root">
            <header className="ev-head">
                <h1>Eval</h1>
                <nav className="ev-tabs">
                    <button className={`ev-tab ${tab === 'runs' ? 'on' : ''}`} onClick={() => setTab('runs')}>1 · Run</button>
                    <button className={`ev-tab ${tab === 'label' ? 'on' : ''}`} onClick={() => setTab('label')}>2 · Label</button>
                    <button className={`ev-tab ${tab === 'cases' ? 'on' : ''}`} onClick={() => setTab('cases')}>Images</button>
                </nav>
                <a className="ev-link" href="/review">Review →</a>
            </header>

            {tab === 'cases' && <CasesView api={api} events={events} />}
            {tab === 'runs' && (
                <RunsView
                    api={api}
                    onRunReady={(id) => setActiveRunId(id)}
                    onLabel={(id) => { setActiveRunId(id); setTab('label'); }}
                />
            )}
            {tab === 'label' && (
                <LabelTab api={api} events={events} runId={activeRunId} onPickRun={setActiveRunId} />
            )}

            <Styles />
        </div>
    );
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

function CasesView({ api, events }: { api: Api; events: EventOpt[] }) {
    const [cases, setCases] = useState<EvalCase[]>([]);
    const [split, setSplit] = useState<'all' | Split>('all');
    const [editing, setEditing] = useState<EvalCase | 'new' | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [avail, setAvail] = useState<{ snapshotsWithPhoto: number; alreadyImported: number; available: number } | null>(null);
    const [importing, setImporting] = useState(false);
    const [importLimit, setImportLimit] = useState(100);
    const [showIgnored, setShowIgnored] = useState(false);
    const [ignoredCount, setIgnoredCount] = useState(0);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const qs = new URLSearchParams();
            if (split !== 'all') qs.set('split', split);
            if (showIgnored) qs.set('ignored', 'only');
            const res = await api(`/api/eval/cases${qs.size ? `?${qs}` : ''}`);
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            setCases(d.cases || []);
            setErr(null);
        } catch (e) { setErr((e as Error).message); }
        finally { setLoading(false); }
    }, [api, split, showIgnored]);
    useEffect(() => { load(); }, [load]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const d = await (await api('/api/eval/cases/import')).json();
                if (!cancelled) setAvail(d);
            } catch { /* the count is a convenience; the import works without it */ }
        })();
        return () => { cancelled = true; };
    }, [api, cases.length]);

    // The ignored count is fetched whether or not you are looking at them, so
    // the tab can say how much of the set has been excluded without being asked.
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const d = await (await api('/api/eval/cases?ignored=only')).json();
                if (!cancelled) setIgnoredCount((d.cases ?? []).length);
            } catch { /* advisory */ }
        })();
        return () => { cancelled = true; };
    }, [api, cases.length]);

    async function remove(id: string) {
        setCases((p) => p.filter((c) => c.id !== id));
        await api(`/api/eval/cases?id=${id}`, { method: 'DELETE' }).catch(() => load());
    }

    async function restore(id: string) {
        await api('/api/eval/cases', {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, ignore: false }),
        }).catch(() => {});
        load();
    }

    async function importSnapshots() {
        setImporting(true); setErr(null);
        try {
            const res = await api('/api/eval/cases/import', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ limit: importLimit, split: 'representative' }),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            if (!d.imported) setErr(d.message ?? 'Nothing new to import.');
            load();
        } catch (e) { setErr((e as Error).message); }
        finally { setImporting(false); }
    }

    const bySplit = useMemo(() => {
        const m: Record<string, number> = {};
        for (const c of cases) m[c.split] = (m[c.split] ?? 0) + 1;
        return m;
    }, [cases]);

    const weakLabels = cases.filter((c) => c.labelSource === 'ai_confirmed').length;
    const unlabelled = cases.filter((c) => !c.labeled).length;

    return (
        <div className="ev-body">
            {err && <div className="ev-err">{err}</div>}

            <div className="ev-bar">
                <button className="ev-btn ev-primary" onClick={() => setEditing('new')}>New case</button>
                <button className="ev-btn" onClick={importSnapshots} disabled={importing || avail?.available === 0}>
                    {importing ? 'Importing…' : `Import ${importLimit} from snapshots`}
                </button>
                <input className="ev-input ev-tiny" type="number" min={1} max={1000} value={importLimit}
                    onChange={(e) => setImportLimit(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))} />
                {avail && <span className="ev-dim ev-small">{avail.available} of {avail.snapshotsWithPhoto} not yet imported</span>}
                <div className="ev-seg">
                    {(['all', 'regression', 'representative', 'holdout'] as const).map((s) => (
                        <button key={s} className={`ev-segbtn ${split === s ? 'on' : ''}`} onClick={() => setSplit(s)}>
                            {s === 'all' ? 'All' : s}{s !== 'all' && bySplit[s] ? ` (${bySplit[s]})` : ''}
                        </button>
                    ))}
                </div>
                <button className={`ev-btn ev-sm ${showIgnored ? 'ev-primary' : ''}`} onClick={() => setShowIgnored((v) => !v)}>
                    {showIgnored ? 'Back to active' : `Ignored (${ignoredCount})`}
                </button>
                <span className="ev-dim" style={{ marginLeft: 'auto' }}>
                    {loading ? 'Loading…' : `${cases.length} image${cases.length === 1 ? '' : 's'}${!showIgnored && unlabelled ? ` · ${unlabelled} unlabelled` : ''}`}
                </span>
            </div>

            {showIgnored && (
                <div className="ev-note ev-small">
                    Excluded from every run and every figure. Worth re-reading occasionally: an image ignored in a hurry
                    is the easiest way for a hard case to leave the set permanently.
                </div>
            )}

            {weakLabels > 0 && (
                <div className="ev-note">
                    {weakLabels} case{weakLabels === 1 ? ' was' : 's were'} saved straight from pipeline output without
                    an edit. Those labels can only ever agree with the model that produced them — fine for regression
                    tracking, not evidence of accuracy.
                </div>
            )}

            <div className="ev-grid">
                {cases.map((c) => {
                    const stacks = c.expectedStacks;
                    return (
                        <div key={c.id} className="ev-card">
                            {/* eslint-disable-next-line @next/next/no-img-element -- Supabase Storage URLs and data: URLs, on an internal tool with no LCP budget to defend */}
                            <img className="ev-thumb" src={c.imageUrl} alt="" onClick={() => setEditing(c)} />
                            <div className="ev-cardbody">
                                <div className="ev-cardhead">
                                    <b>{c.label || c.eventName || 'Case'}</b>
                                    <span className={`ev-chip ev-${c.split}`}>{c.split}</span>
                                </div>
                                <div className="ev-dim ev-small">
                                    {c.ignored
                                        ? <span className="ev-warn">ignored — {c.ignoreReason?.replace(/_/g, ' ')}{c.ignoreNote ? `: ${c.ignoreNote}` : ''}</span>
                                        : !c.labeled
                                            ? <span className="ev-warn">no ground truth yet</span>
                                            : <>
                                                {stacks ? `${stacks.length} stacks · ` : 'denomination-level · '}
                                                {fmt(c.expectedTotalChips)} chips · {fmt(c.expectedTotalValue)}
                                            </>}
                                </div>
                                <div className="ev-dim ev-small">
                                    <span className={c.labelSource === 'ai_confirmed' ? 'ev-warn' : ''}>{c.labelSource}</span>
                                    {c.tags.length ? ` · ${c.tags.join(', ')}` : ''}
                                </div>
                                <div className="ev-cardactions">
                                    <button className="ev-btn ev-sm" onClick={() => setEditing(c)}>Open</button>
                                    {c.ignored && <button className="ev-btn ev-sm" onClick={() => restore(c.id)}>Restore</button>}
                                    <button className="ev-btn ev-sm" onClick={() => remove(c.id)}>Delete</button>
                                </div>
                            </div>
                        </div>
                    );
                })}
                {!cases.length && !loading && (
                    <div className="ev-dim" style={{ padding: 24 }}>
                        No cases yet. “New case” uploads a photo, runs the pipeline on it, and lets you correct the
                        result into ground truth.
                    </div>
                )}
            </div>

            {editing && (
                <LabelWorkbench
                    api={api}
                    events={events}
                    initial={editing === 'new' ? null : editing}
                    onClose={() => setEditing(null)}
                    onSaved={() => { setEditing(null); load(); }}
                />
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Labelling workbench — run, correct, save as ground truth
// ---------------------------------------------------------------------------

function LabelWorkbench({ api, events, initial, onClose, onSaved }: {
    api: Api; events: EventOpt[]; initial: EvalCase | null; onClose: () => void; onSaved: () => void;
}) {
    const [eventId, setEventId] = useState(initial?.eventId ?? events[0]?.id ?? '');
    const [imageUrl, setImageUrl] = useState<string | null>(initial?.imageUrl ?? null);
    const [imagePath, setImagePath] = useState<string | null>(initial?.imagePath ?? null);
    const [label, setLabel] = useState(initial?.label ?? '');
    const [notes, setNotes] = useState(initial?.notes ?? '');
    const [split, setSplit] = useState<Split>(initial?.split ?? 'regression');
    const [tags, setTags] = useState(initial?.tags.join(', ') ?? '');

    const [mode, setMode] = useState<'stacks' | 'denoms'>(
        initial ? (initial.expectedStacks ? 'stacks' : 'denoms') : 'stacks'
    );
    const [stacks, setStacks] = useState<ExpectedStack[]>(initial?.expectedStacks ?? []);
    const [denoms, setDenoms] = useState<{ value: number | ''; count: number | '' }[]>(
        initial?.expectedStacks ? [] : (initial?.expectedDenoms ?? []).map((d) => ({ value: d.value, count: d.count }))
    );

    const [ai, setAi] = useState<PipelineResult | null>(null);
    const [aiPrefill, setAiPrefill] = useState<ExpectedStack[] | null>(null);
    const [score, setScore] = useState<CaseScore | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);

    const event = events.find((e) => e.id === eventId) ?? null;
    const chipValues = useMemo(() => (event?.chips ?? []).map((c) => c.value), [event]);
    const preview = useMemo(() => rollUp(stacks), [stacks]);

    async function upload(file: File) {
        setBusy('upload'); setErr(null);
        try {
            const fd = new FormData(); fd.append('file', file);
            const res = await api('/api/eval/upload', { method: 'POST', body: fd });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error || 'upload failed');
            setImageUrl(d.imageUrl); setImagePath(d.imagePath);
            setAi(null); setScore(null);
        } catch (e) { setErr((e as Error).message); }
        finally { setBusy(null); }
    }

    /** Run the pipeline and seed the editor from what it found. This is the
     *  labour-saving path — correcting 3 numbers beats typing 12 — and it is
     *  also how a label inherits the model's blind spots, which is why an
     *  unedited save is recorded as `ai_confirmed` rather than `manual`. */
    async function runPipeline() {
        if (!imageUrl || !eventId) { setErr('Pick an event and an image first.'); return; }
        setBusy('run'); setErr(null); setScore(null);
        try {
            const res = await fetch('/api/chips/count', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ imageUrl, eventId, debug: true }),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error || 'pipeline failed');
            setAi(d);

            const ordered = [...(d.debug ?? [])].sort((a: PipelineDebugStack, b: PipelineDebugStack) => a.box.x - b.box.x);
            const seeded: ExpectedStack[] = ordered.map((s: PipelineDebugStack) => ({ value: s.value, count: s.count }));
            setAiPrefill(seeded);
            // Never clobber ground truth that already exists — an existing case
            // re-runs to be compared against, not overwritten.
            if (!initial?.expectedStacks?.length) { setStacks(seeded); setMode('stacks'); }
        } catch (e) { setErr((e as Error).message); }
        finally { setBusy(null); }
    }

    /** Score the current (possibly unsaved) ground truth against the last run. */
    async function checkScore() {
        if (!ai) return;
        setBusy('score');
        try {
            const body = mode === 'stacks'
                ? { raw: ai, stacks }
                : { raw: ai, denoms: denoms.filter((d) => d.value !== '' && d.count !== '') };
            const res = await api('/api/eval/score', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            setScore(d.score);
        } catch (e) { setErr((e as Error).message); }
        finally { setBusy(null); }
    }

    function labelSource(): LabelSource {
        if (!aiPrefill) return 'manual';
        if (mode !== 'stacks') return 'ai_corrected';
        const same = aiPrefill.length === stacks.length
            && aiPrefill.every((s, i) => s.value === stacks[i].value && s.count === stacks[i].count);
        return same ? 'ai_confirmed' : 'ai_corrected';
    }

    async function save() {
        if (!eventId || !imageUrl) { setErr('Pick an event and an image.'); return; }
        const cleanDenoms = denoms
            .filter((d) => d.value !== '' && d.count !== '')
            .map((d) => ({ value: Number(d.value), count: Number(d.count) }));
        if (mode === 'stacks' && !stacks.length) { setErr('Add at least one stack, or switch to denomination mode.'); return; }
        if (mode === 'denoms' && !cleanDenoms.length) { setErr('Add at least one denomination row.'); return; }

        setBusy('save'); setErr(null);
        const payload = {
            eventId, imageUrl, imagePath,
            label: label || null,
            notes: notes || null,
            split,
            tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
            labelSource: labelSource(),
            ...(mode === 'stacks' ? { stacks, denoms: null } : { stacks: null, denoms: cleanDenoms }),
        };
        try {
            const res = initial
                ? await api('/api/eval/cases', {
                    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: initial.id, ...payload }),
                })
                : await api('/api/eval/cases', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error || 'save failed');
            onSaved();
        } catch (e) { setErr((e as Error).message); }
        finally { setBusy(null); }
    }

    const aiStacks = useMemo(
        () => [...(ai?.debug ?? [])].sort((a, b) => a.box.x - b.box.x),
        [ai]
    );

    return (
        <div className="ev-overlay" onClick={onClose}>
            <div className="ev-modal" onClick={(e) => e.stopPropagation()}>
                <div className="ev-modalhead">
                    <span>{initial ? 'Edit case' : 'New case'}</span>
                    <button className="ev-x" onClick={onClose}>✕</button>
                </div>

                <div className="ev-wb">
                    {/* Left: image + pipeline output */}
                    <div className="ev-wbleft">
                        {imageUrl
                            ? <BoxOverlay imageUrl={imageUrl} result={ai} />
                            : (
                                <div className="ev-drop" onClick={() => fileRef.current?.click()}>
                                    <div>Click to choose a photo</div>
                                    <div className="ev-dim ev-small">Uploaded to Supabase Storage — the pipeline only accepts images from there.</div>
                                </div>
                            )}
                        <input ref={fileRef} type="file" accept="image/*" hidden
                            onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />

                        <div className="ev-row">
                            <select className="ev-input" value={eventId} onChange={(e) => setEventId(e.target.value)}>
                                <option value="">Event (denominations)…</option>
                                {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                            </select>
                            <button className="ev-btn ev-sm" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
                                {imageUrl ? 'Replace' : 'Choose'}
                            </button>
                            <button className="ev-btn ev-primary ev-sm" onClick={runPipeline} disabled={!imageUrl || !eventId || busy !== null}>
                                {busy === 'run' ? 'Running…' : 'Run pipeline'}
                            </button>
                        </div>

                        {event && (
                            <div className="ev-dim ev-small">
                                Denominations: {event.chips.length ? event.chips.map((c) => c.value.toLocaleString()).join(' · ') : 'none registered'}
                            </div>
                        )}

                        {ai && (
                            <div className="ev-aibox">
                                <div className="ev-airow">
                                    <span className="ev-dim">Pipeline</span>
                                    <b>{ai.stackCount} stacks · {ai.count} chips · {fmt(ai.total)}</b>
                                </div>
                                <div className="ev-dim ev-small">
                                    {aiStacks.filter((s) => s.needsReview).length} of {aiStacks.length} stacks flagged needsReview
                                </div>
                            </div>
                        )}

                        {score && <ScorePanel score={score} />}
                    </div>

                    {/* Right: ground-truth editor */}
                    <div className="ev-wbright">
                        <div className="ev-seg ev-fullseg">
                            <button className={`ev-segbtn ${mode === 'stacks' ? 'on' : ''}`} onClick={() => setMode('stacks')}>Per stack</button>
                            <button className={`ev-segbtn ${mode === 'denoms' ? 'on' : ''}`} onClick={() => setMode('denoms')}>Per denomination</button>
                        </div>

                        {mode === 'stacks' ? (
                            <StackEditor
                                stacks={stacks}
                                setStacks={setStacks}
                                chipValues={chipValues}
                                aiStacks={aiStacks}
                                aiPrefill={aiPrefill}
                            />
                        ) : (
                            <DenomEditor denoms={denoms} setDenoms={setDenoms} chipValues={chipValues} aiResult={ai} />
                        )}

                        {mode === 'stacks' && (
                            <div className="ev-rollup">
                                <div className="ev-rollhead">Denomination totals <span className="ev-dim ev-small">— from the stacks above</span></div>
                                <table className="ev-table">
                                    <tbody>
                                        {preview.denoms.map((d) => (
                                            <tr key={d.value}><td>{d.value.toLocaleString()}</td><td>{d.count}</td><td className="ev-dim">{(d.value * d.count).toLocaleString()}</td></tr>
                                        ))}
                                        {!preview.denoms.length && <tr><td colSpan={3} className="ev-dim">No values set.</td></tr>}
                                    </tbody>
                                </table>
                                <div className="ev-rolltotals">
                                    <span>{preview.totalChips} chips</span>
                                    <b>{preview.totalValue.toLocaleString()}</b>
                                </div>
                            </div>
                        )}

                        <div className="ev-meta">
                            <input className="ev-input" placeholder="Label (e.g. Aria — 4 stacks, glare)" value={label} onChange={(e) => setLabel(e.target.value)} />
                            <select className="ev-input" value={split} onChange={(e) => setSplit(e.target.value as Split)}>
                                <option value="regression">regression — mined from misses</option>
                                <option value="representative">representative — random sample</option>
                                <option value="holdout">holdout — do not tune against</option>
                            </select>
                            <input className="ev-input" placeholder="Tags, comma separated (glare, short-stack, 5-stacks)" value={tags} onChange={(e) => setTags(e.target.value)} />
                            <textarea className="ev-input" rows={2} placeholder="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
                        </div>

                        {err && <div className="ev-err">{err}</div>}

                        <div className="ev-wbactions">
                            <span className="ev-dim ev-small">
                                saves as <b>{labelSource()}</b>
                            </span>
                            <button className="ev-btn ev-sm" onClick={checkScore} disabled={!ai || busy !== null}>
                                {busy === 'score' ? '…' : 'Score vs run'}
                            </button>
                            <button className="ev-btn ev-primary" onClick={save} disabled={busy !== null}>
                                {busy === 'save' ? 'Saving…' : initial ? 'Update ground truth' : 'Save ground truth'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

/** Per-stack ground truth. Each row carries the pipeline's own read beside the
 *  editable figure, so correcting is a comparison rather than a recall test. */
function StackEditor({ stacks, setStacks, chipValues, aiStacks, aiPrefill, crops }: {
    stacks: ExpectedStack[];
    setStacks: (s: ExpectedStack[]) => void;
    chipValues: number[];
    aiStacks: PipelineDebugStack[];
    aiPrefill: ExpectedStack[] | null;
    /** Face crops regenerated for a stored run, where the pipeline's own
     *  `cropDataUrl` was stripped before the result was persisted. */
    crops?: string[] | null;
}) {
    const set = (i: number, patch: Partial<ExpectedStack>) =>
        setStacks(stacks.map((s, j) => (j === i ? { ...s, ...patch } : s)));
    const add = () => setStacks([...stacks, { value: chipValues[0] ?? null, count: 0 }]);
    const remove = (i: number) => setStacks(stacks.filter((_, j) => j !== i));

    return (
        <div className="ev-stacks">
            <div className="ev-rollhead">
                Stacks, left to right
                <button className="ev-btn ev-xs" onClick={add}>+ stack</button>
            </div>

            {stacks.map((s, i) => {
                const a = aiStacks[i];
                const seeded = aiPrefill?.[i];
                const changed = seeded && (seeded.value !== s.value || seeded.count !== s.count);
                const face = a?.cropDataUrl ?? crops?.[i] ?? null;
                return (
                    <div key={i} className={`ev-stackrow ${changed ? 'edited' : ''}`}>
                        {face ? (
                            // eslint-disable-next-line @next/next/no-img-element -- base64 data: URL, either straight off the pipeline response or regenerated for a stored run
                            <img className="ev-face" src={face} alt="" title={`source: ${a?.source ?? 'unresolved'}`} />
                        ) : (
                            <div className="ev-face ev-facenone">{i + 1}</div>
                        )}

                        <div className="ev-stackfields">
                            <select className="ev-input ev-xs"
                                value={s.value == null ? '' : String(s.value)}
                                onChange={(e) => set(i, { value: e.target.value === '' ? null : Number(e.target.value) })}>
                                <option value="">unreadable</option>
                                {chipValues.map((v) => <option key={v} value={v}>{v.toLocaleString()}</option>)}
                            </select>

                            <div className="ev-counter">
                                <button className="ev-step" onClick={() => set(i, { count: Math.max(0, s.count - 1) })}>−</button>
                                <input className="ev-countin" type="number" min={0} value={s.count}
                                    onChange={(e) => set(i, { count: Math.max(0, Number(e.target.value) || 0) })} />
                                <button className="ev-step" onClick={() => set(i, { count: s.count + 1 })}>+</button>
                            </div>

                            <button className="ev-btn ev-xs" onClick={() => remove(i)}>✕</button>
                        </div>

                        {a && (
                            <div className="ev-aihint">
                                <span className="ev-dim">AI</span>
                                <span className={a.value === s.value ? '' : 'ev-bad'}>{a.value == null ? '—' : a.value.toLocaleString()}</span>
                                <span className={a.count === s.count ? '' : 'ev-bad'}>×{a.count}</span>
                                <span className={`ev-tier ev-tier-${a.source ?? 'none'}`}>{a.source ?? 'unresolved'}</span>
                                {a.needsReview && <span className="ev-flag">review</span>}
                            </div>
                        )}
                    </div>
                );
            })}

            {!stacks.length && (
                <div className="ev-dim ev-small" style={{ padding: '8px 0' }}>
                    Run the pipeline to seed the stacks, or add them by hand.
                </div>
            )}
        </div>
    );
}

/** Denomination-level ground truth: set the final count for each value
 *  directly. No per-stack attribution, so the run scores framing and totals but
 *  skips per-stack counting and denomination metrics. */
function DenomEditor({ denoms, setDenoms, chipValues, aiResult }: {
    denoms: { value: number | ''; count: number | '' }[];
    setDenoms: (d: { value: number | ''; count: number | '' }[]) => void;
    chipValues: number[];
    aiResult: PipelineResult | null;
}) {
    const set = (i: number, patch: Partial<{ value: number | ''; count: number | '' }>) =>
        setDenoms(denoms.map((d, j) => (j === i ? { ...d, ...patch } : d)));
    const add = () => setDenoms([...denoms, { value: chipValues[0] ?? '', count: '' }]);

    const aiCount = new Map<number, number>();
    for (const d of aiResult?.denominations ?? []) aiCount.set(d.value, d.count);

    const totalChips = denoms.reduce((t, d) => t + (Number(d.count) || 0), 0);
    const totalValue = denoms.reduce((t, d) => t + (Number(d.value) || 0) * (Number(d.count) || 0), 0);

    return (
        <div className="ev-stacks">
            <div className="ev-rollhead">
                Final count per denomination
                <div style={{ display: 'flex', gap: 6 }}>
                    {aiResult && (
                        <button className="ev-btn ev-xs" onClick={() => setDenoms((aiResult.denominations ?? []).map((d) => ({ value: d.value, count: d.count })))}>
                            Seed from AI
                        </button>
                    )}
                    <button className="ev-btn ev-xs" onClick={add}>+ row</button>
                </div>
            </div>

            {denoms.map((d, i) => {
                const ai = d.value === '' ? undefined : aiCount.get(Number(d.value));
                return (
                    <div key={i} className="ev-denomrow">
                        <select className="ev-input ev-xs" value={d.value === '' ? '' : String(d.value)}
                            onChange={(e) => set(i, { value: e.target.value === '' ? '' : Number(e.target.value) })}>
                            <option value="">value…</option>
                            {chipValues.map((v) => <option key={v} value={v}>{v.toLocaleString()}</option>)}
                        </select>
                        <div className="ev-counter">
                            <button className="ev-step" onClick={() => set(i, { count: Math.max(0, (Number(d.count) || 0) - 1) })}>−</button>
                            <input className="ev-countin" type="number" min={0} value={d.count}
                                onChange={(e) => set(i, { count: e.target.value === '' ? '' : Math.max(0, Number(e.target.value) || 0) })} />
                            <button className="ev-step" onClick={() => set(i, { count: (Number(d.count) || 0) + 1 })}>+</button>
                        </div>
                        <span className="ev-dim ev-small">
                            {ai == null ? '' : <>AI <span className={ai === Number(d.count) ? '' : 'ev-bad'}>{ai}</span></>}
                        </span>
                        <button className="ev-btn ev-xs" onClick={() => setDenoms(denoms.filter((_, j) => j !== i))}>✕</button>
                    </div>
                );
            })}

            <div className="ev-rolltotals">
                <span>{totalChips} chips</span>
                <b>{totalValue.toLocaleString()}</b>
            </div>

            <div className="ev-note ev-small">
                Denomination-level labels can’t tell a counting error from a denomination error — two stacks swapping
                values leaves these tallies identical. Use per-stack when you can.
            </div>
        </div>
    );
}

function ScorePanel({ score }: { score: CaseScore }) {
    return (
        <div className="ev-aibox">
            <div className="ev-airow">
                <span className="ev-dim">Would score</span>
                <b className={score.pass ? 'ev-pass' : 'ev-fail'}>{score.pass ? 'PASS' : 'FAIL'}</b>
            </div>
            <div className="ev-dim ev-small">
                framing {score.framing.ok == null ? '—' : score.framing.ok ? 'ok' : `${score.framing.delta! > 0 ? '+' : ''}${score.framing.delta}`}
                {' · '}counts {score.counting.stacksExact}/{score.counting.stacksScored}
                {' · '}denoms {score.denomination.stacksExact}/{score.denomination.stacksScored}
                {' · '}value {score.value.ok == null ? '—' : score.value.ok ? 'ok' : fmt(score.value.absError)}
            </div>
            {score.flags.silentCaseError && (
                <div className="ev-warn ev-small">Wrong with nothing flagged for review — a silent error.</div>
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Image + stack boxes
// ---------------------------------------------------------------------------

function BoxOverlay({ imageUrl, result }: { imageUrl: string; result: PipelineResult | null }) {
    const boxes = useMemo(
        () => [...(result?.debug ?? [])].sort((a, b) => a.box.x - b.box.x),
        [result]
    );
    const W = result?.image?.width ?? 0;
    const H = result?.image?.height ?? 0;

    return (
        <div className="ev-imgwrap">
            {/* eslint-disable-next-line @next/next/no-img-element -- overlay maths depends on the raw element box */}
            <img className="ev-img" src={imageUrl} alt="" />
            {W > 0 && H > 0 && boxes.map((b, i) => (
                <div key={i}
                    className={`ev-box ${b.needsReview ? 'flagged' : ''}`}
                    style={{
                        left: `${((b.box.x - b.box.width / 2) / W) * 100}%`,
                        top: `${((b.box.y - b.box.height / 2) / H) * 100}%`,
                        width: `${(b.box.width / W) * 100}%`,
                        height: `${(b.box.height / H) * 100}%`,
                    }}>
                    <span className="ev-boxlabel">{i + 1} · {b.value == null ? '?' : b.value.toLocaleString()} ×{b.count}</span>
                </div>
            ))}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

function RunsView({ api, onRunReady, onLabel }: {
    api: Api; onRunReady: (id: string) => void; onLabel: (id: string) => void;
}) {
    const [runs, setRuns] = useState<RunSummary[]>([]);
    const [open, setOpen] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [progress, setProgress] = useState<string | null>(null);
    // Empty = every case. Running the whole set is the default, because that is
    // the sweep you then label against.
    const [splits, setSplits] = useState<Split[]>([]);
    const [repeats, setRepeats] = useState(1);
    const [caseCount, setCaseCount] = useState<number | null>(null);

    const load = useCallback(async () => {
        try {
            const res = await api('/api/eval/runs');
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            setRuns(d.runs || []);
        } catch (e) { setErr((e as Error).message); }
    }, [api]);
    useEffect(() => { load(); }, [load]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const qs = splits.length ? `?split=${splits[0]}` : '';
                const d = await (await api(`/api/eval/cases${qs}`)).json();
                if (!cancelled) setCaseCount((d.cases ?? []).length);
            } catch { /* the estimate is advisory */ }
        })();
        return () => { cancelled = true; };
    }, [api, splits]);

    /** Drive a sweep from the browser. Same three endpoints the CLI uses, so a
     *  run started here and a run started from a terminal are the same object.
     *  Sequential on purpose: the pipeline fans out per stack internally, and
     *  stacking browser concurrency on top of that just trips rate limits.
     *
     *  For a set of any size prefer the CLI — this holds the tab hostage for the
     *  duration and dies with it. */
    async function runSuite() {
        setErr(null);
        try {
            const res = await api('/api/eval/runs', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ splits, repeats, source: 'ui', label: `ui · ${splits.length ? splits.join('+') : 'all'}` }),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            const { run, cases } = d;
            onRunReady(run.id);

            let done = 0;
            const total = cases.length * repeats;
            for (let r = 0; r < repeats; r++) {
                for (const c of cases) {
                    setProgress(`${++done}/${total} — ${c.label || c.eventName || 'case'}`);
                    const started = Date.now();
                    try {
                        const pr = await fetch('/api/chips/count', {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ imageUrl: c.imageUrl, eventId: c.eventId, debug: true }),
                        });
                        const raw = await pr.json();
                        await api('/api/eval/results', {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(pr.ok
                                ? { runId: run.id, caseId: c.id, repeatIndex: r, raw, durationMs: Date.now() - started }
                                : { runId: run.id, caseId: c.id, repeatIndex: r, error: raw.error ?? `HTTP ${pr.status}`, durationMs: Date.now() - started }),
                        });
                    } catch (e) {
                        await api('/api/eval/results', {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: r, error: (e as Error).message }),
                        }).catch(() => {});
                    }
                }
            }
            await api(`/api/eval/runs/${run.id}`, { method: 'PATCH' });
            setProgress(null);
            setOpen(run.id);
            load();
        } catch (e) { setErr((e as Error).message); setProgress(null); }
    }

    const toggleSplit = (s: Split) =>
        setSplits((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]));

    // ~9s per image measured end to end, sequential in the browser.
    const estMinutes = caseCount == null ? null : Math.ceil((caseCount * repeats * 9) / 60);

    return (
        <div className="ev-body">
            {err && <div className="ev-err">{err}</div>}

            <div className="ev-bar">
                <button className="ev-btn ev-primary" onClick={runSuite} disabled={progress !== null}>
                    {progress ? `Running ${progress}` : `Run ${splits.length ? splits.join(' + ') : 'all images'}`}
                </button>
                <div className="ev-seg">
                    <button className={`ev-segbtn ${splits.length === 0 ? 'on' : ''}`} onClick={() => setSplits([])}>all</button>
                    {(['regression', 'representative', 'holdout'] as const).map((s) => (
                        <button key={s} className={`ev-segbtn ${splits.includes(s) ? 'on' : ''}`} onClick={() => toggleSplit(s)}>{s}</button>
                    ))}
                </div>
                <label className="ev-dim ev-small">
                    repeats{' '}
                    <input className="ev-input ev-tiny" type="number" min={1} max={20} value={repeats}
                        onChange={(e) => setRepeats(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
                </label>
                {caseCount != null && (
                    <span className="ev-dim ev-small">
                        {caseCount * repeats} runs · ~{estMinutes} min
                    </span>
                )}
            </div>

            <div className="ev-note ev-small">
                Every image runs, labelled or not — unlabelled results are stored unscored and wait for you in
                <b> Label</b>. Nothing needs re-running afterwards: the pipeline output is saved, so labelling scores it
                in place.
                {caseCount != null && caseCount > 40 && (
                    <> For a set this size use the CLI — <code>npm run eval</code> — rather than this button, which
                    holds the tab open for the whole sweep and dies with it.</>
                )}
            </div>

            <table className="ev-runs">
                <thead>
                    <tr><th>Started</th><th>Label</th><th>Images</th><th>Labelled</th><th>Pass</th><th>Stack counts</th><th>Denoms</th><th>Silent</th><th></th></tr>
                </thead>
                <tbody>
                    {runs.map((r) => (
                        <tr key={r.id} className={open === r.id ? 'on' : ''}
                            onClick={() => { const next = open === r.id ? null : r.id; setOpen(next); if (next) onRunReady(next); }}>
                            <td className="ev-dim">{new Date(r.startedAt).toLocaleString()}</td>
                            <td>{r.label || '—'}{r.gitSha ? <span className="ev-dim ev-small"> {r.gitSha.slice(0, 7)}</span> : null}</td>
                            <td>{r.caseCount}{r.repeats > 1 ? ` ×${r.repeats}` : ''}</td>
                            <td className={r.metrics && (r.metrics.labelCoverage ?? 1) < 1 ? 'ev-warn' : ''}>
                                {pct(r.metrics?.labelCoverage)}
                            </td>
                            <td><b>{pct(r.metrics?.passRate)}</b></td>
                            <td>{pct(r.metrics?.counting.stackExactRate)}</td>
                            <td>{pct(r.metrics?.denomination.stackExactRate)}</td>
                            <td className={r.metrics?.flags.silentCaseErrors ? 'ev-bad' : ''}>{r.metrics?.flags.silentCaseErrors ?? '—'}</td>
                            <td>
                                <button className="ev-btn ev-xs" onClick={(e) => { e.stopPropagation(); onLabel(r.id); }}>Label →</button>
                            </td>
                        </tr>
                    ))}
                    {!runs.length && <tr><td colSpan={9} className="ev-dim" style={{ padding: 16 }}>No runs yet.</td></tr>}
                </tbody>
            </table>

            {open && <RunDetail api={api} runId={open} />}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Labelling — two modes, and the choice between them is a real trade
// ---------------------------------------------------------------------------

/**
 * FROM RUN seeds each image with the pipeline's own answer, so labelling is
 * correcting a few numbers. Fast, and the labels inherit the pipeline's blind
 * spots — an error nobody noticed becomes ground truth, and an image saved
 * untouched can only ever agree with the model that produced it.
 *
 * BLIND shows the photo and nothing else. Slower, and the only way to get a
 * label that can genuinely disagree with the pipeline. It needs no run at all,
 * so freshly imported images can be labelled before any inference is spent.
 */
function LabelTab({ api, events, runId, onPickRun }: {
    api: Api; events: EventOpt[]; runId: string | null; onPickRun: (id: string) => void;
}) {
    const [mode, setMode] = useState<'run' | 'blind'>('run');
    return (
        <div className="ev-body">
            <div className="ev-bar">
                <div className="ev-seg">
                    <button className={`ev-segbtn ${mode === 'run' ? 'on' : ''}`} onClick={() => setMode('run')}>
                        From run — prefilled
                    </button>
                    <button className={`ev-segbtn ${mode === 'blind' ? 'on' : ''}`} onClick={() => setMode('blind')}>
                        Blind — no AI shown
                    </button>
                </div>
                <span className="ev-dim ev-small">
                    {mode === 'run'
                        ? 'Correct the pipeline’s answer. Fast; the label inherits its blind spots.'
                        : 'Count from the photo alone. Slower; the only label that can disagree with the pipeline.'}
                </span>
            </div>
            {mode === 'run'
                ? <LabelQueue api={api} runId={runId} onPickRun={onPickRun} />
                : <BlindQueue api={api} events={events} />}
        </div>
    );
}

/**
 * Label straight from the image set, with no run behind it and no pipeline
 * output on screen. Saves as `manual`, which is the only provenance the
 * headline treats as fully independent.
 */
function BlindQueue({ api, events }: { api: Api; events: EventOpt[] }) {
    const [cases, setCases] = useState<EvalCase[]>([]);
    const [includeLabelled, setIncludeLabelled] = useState(false);
    const [cursor, setCursor] = useState(0);
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api(`/api/eval/cases${includeLabelled ? '' : '?labeled=0'}`);
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            setCases(d.cases || []);
            setErr(null);
        } catch (e) { setErr((e as Error).message); }
        finally { setLoading(false); }
    }, [api, includeLabelled]);

    useEffect(() => { load(); }, [load]);
    useEffect(() => { setCursor(0); }, [includeLabelled]);

    const current = cases[cursor] ?? null;
    const chips = useMemo(
        () => events.find((e) => e.id === current?.eventId)?.chips ?? [],
        [events, current]
    );

    const step = useCallback((d: number) => {
        setCursor((c) => Math.max(0, Math.min(cases.length - 1, c + d)));
    }, [cases.length]);

    /** Drop the case from the local list once judged, so the queue shortens as
     *  you work rather than making you walk past everything already done. */
    const settle = useCallback((id: string) => {
        setCases((p) => {
            if (includeLabelled) return p;
            const next = p.filter((c) => c.id !== id);
            setCursor((c) => Math.min(c, Math.max(0, next.length - 1)));
            return next;
        });
        if (includeLabelled) step(1);
    }, [includeLabelled, step]);

    const labelled = cases.filter((c) => c.labeled).length;

    return (
        <>
            {err && <div className="ev-err">{err}</div>}

            <div className="ev-bar">
                <button className={`ev-btn ev-sm ${includeLabelled ? '' : 'ev-primary'}`} onClick={() => setIncludeLabelled(false)}>
                    Unlabelled only
                </button>
                <button className={`ev-btn ev-sm ${includeLabelled ? 'ev-primary' : ''}`} onClick={() => setIncludeLabelled(true)}>
                    All images
                </button>
                <span className="ev-dim ev-small">
                    {loading ? 'Loading…' : `${cases.length} in queue${includeLabelled ? ` · ${labelled} already labelled` : ''}`}
                </span>
            </div>

            {!loading && !cases.length && (
                <div className="ev-dim" style={{ padding: 24 }}>
                    {includeLabelled
                        ? 'No images yet — import some on the Images tab.'
                        : 'Nothing left unlabelled. Switch to “All images” to revise existing labels.'}
                </div>
            )}

            {current && (
                <BlindEditor
                    key={current.id}
                    api={api}
                    caseItem={current}
                    chips={chips}
                    position={cursor + 1}
                    total={cases.length}
                    onStep={step}
                    onSettled={() => settle(current.id)}
                />
            )}
        </>
    );
}

/**
 * One image, keyed by case id so switching images resets the editor without an
 * effect writing state on every navigation.
 */
function BlindEditor({ api, caseItem, chips, position, total, onStep, onSettled }: {
    api: Api;
    caseItem: EvalCase;
    chips: ChipRef[];
    position: number;
    total: number;
    onStep: (d: number) => void;
    onSettled: () => void;
}) {
    const [stacks, setStacks] = useState<ExpectedStack[]>(caseItem.expectedStacks ?? []);
    const [zoomed, setZoomed] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [ignoring, setIgnoring] = useState(false);
    const [ignoreReason, setIgnoreReason] = useState(IGNORE_REASONS[0].id);
    const [ignoreNote, setIgnoreNote] = useState('');

    const preview = useMemo(() => rollUp(stacks), [stacks]);
    const chipValues = useMemo(() => chips.map((c) => c.value), [chips]);

    const addStack = useCallback(() => {
        setStacks((p) => [...p, { value: chipValues[0] ?? null, count: 0 }]);
    }, [chipValues]);

    async function save() {
        if (!stacks.length) { setErr('Add at least one stack first.'); return; }
        setBusy('save'); setErr(null);
        try {
            const res = await api('/api/eval/cases', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                // `manual`: nothing from the pipeline was on screen, so this
                // label can disagree with it. That is what makes it count as
                // independent in the headline.
                body: JSON.stringify({ id: caseItem.id, stacks, labelSource: 'manual' }),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            onSettled();
        } catch (e) { setErr((e as Error).message); }
        finally { setBusy(null); }
    }

    async function ignore() {
        setBusy('ignore'); setErr(null);
        try {
            const res = await api('/api/eval/cases', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: caseItem.id,
                    ignore: { reason: ignoreReason, note: ignoreNote.trim() || null },
                }),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            setIgnoring(false);
            onSettled();
        } catch (e) { setErr((e as Error).message); }
        finally { setBusy(null); }
    }

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
            if (e.key === 'Escape') setZoomed(false);
            else if (e.key === 'ArrowRight' || e.key === 'j') onStep(1);
            else if (e.key === 'ArrowLeft' || e.key === 'k') onStep(-1);
            else if (e.key === 'Enter') save();
            else if (e.key === '+' || e.key === '=') addStack();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    return (
        <div className="ev-queue">
            <div className="ev-wbleft">
                <div className="ev-qhead">
                    <button className="ev-btn ev-sm" onClick={() => onStep(-1)} disabled={position <= 1}>←</button>
                    <span className="ev-dim ev-small">{position} / {total}</span>
                    <button className="ev-btn ev-sm" onClick={() => onStep(1)} disabled={position >= total}>→</button>
                    <b>{caseItem.label || caseItem.eventName || 'image'}</b>
                    {caseItem.labeled && <span className="ev-chip ev-representative">already labelled</span>}
                </div>

                <button className="ev-zoombtn" onClick={() => setZoomed(true)} title="Click to enlarge">
                    {/* eslint-disable-next-line @next/next/no-img-element -- Supabase Storage URL on an internal tool */}
                    <img className="ev-img" src={caseItem.imageUrl} alt="" />
                    <span className="ev-zoomhint">click to enlarge</span>
                </button>

                <div className="ev-dim ev-small">
                    {chips.length
                        ? <>Denominations in play: {chips.map((c) => c.value.toLocaleString()).join(' · ')}</>
                        : <span className="ev-warn">This event has no registered denominations — nothing to pick from.</span>}
                </div>
            </div>

            <div className="ev-wbright">
                <StackEditor
                    stacks={stacks}
                    setStacks={setStacks}
                    chipValues={chipValues}
                    aiStacks={[]}
                    aiPrefill={null}
                />

                <div className="ev-rollup">
                    <div className="ev-rollhead">Your count</div>
                    <table className="ev-table">
                        <tbody>
                            {preview.denoms.map((d) => (
                                <tr key={d.value}>
                                    <td>{d.value.toLocaleString()}</td>
                                    <td>{d.count}</td>
                                    <td className="ev-dim">{(d.value * d.count).toLocaleString()}</td>
                                </tr>
                            ))}
                            {!preview.denoms.length && <tr><td colSpan={3} className="ev-dim">Nothing entered yet.</td></tr>}
                        </tbody>
                    </table>
                    <div className="ev-rolltotals">
                        <span>{preview.totalChips} chips</span>
                        <b>{preview.totalValue.toLocaleString()}</b>
                    </div>
                </div>

                {ignoring && (
                    <div className="ev-ignorebox">
                        <div className="ev-rollhead">Take this image out of the eval</div>
                        {IGNORE_REASONS.map((r) => (
                            <label key={r.id} className="ev-radio">
                                <input type="radio" name="blind-ignore" value={r.id}
                                    checked={ignoreReason === r.id} onChange={() => setIgnoreReason(r.id)} />
                                <span><b>{r.label}</b> <span className="ev-dim">— {r.hint}</span></span>
                            </label>
                        ))}
                        <input className="ev-input" value={ignoreNote} onChange={(e) => setIgnoreNote(e.target.value)}
                            placeholder={ignoreReason === 'other' ? 'Note (required)' : 'Note (optional)'} />
                        <div className="ev-wbactions">
                            <button className="ev-btn ev-sm" onClick={() => setIgnoring(false)}>Cancel</button>
                            <button className="ev-btn ev-primary ev-sm" onClick={ignore}
                                disabled={busy !== null || (ignoreReason === 'other' && !ignoreNote.trim())}>
                                {busy === 'ignore' ? '…' : 'Ignore & next'}
                            </button>
                        </div>
                    </div>
                )}

                {err && <div className="ev-err">{err}</div>}

                <div className="ev-wbactions">
                    <span className="ev-dim ev-tinytext">+ adds a stack · ← → skip · Enter saves</span>
                    <button className="ev-btn ev-sm" onClick={() => setIgnoring((v) => !v)} disabled={busy !== null}>
                        Ignore…
                    </button>
                    <button className="ev-btn ev-primary" onClick={save} disabled={busy !== null || !stacks.length}>
                        {busy === 'save' ? 'Saving…' : 'Save & next'}
                    </button>
                </div>
            </div>

            {zoomed && (
                <div className="ev-overlay ev-zoomwrap" onClick={() => setZoomed(false)}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- full-size view for counting chips by eye */}
                    <img className="ev-zoomimg" src={caseItem.imageUrl} alt="" onClick={(e) => e.stopPropagation()} />
                </div>
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Label queue — walk a run's results and record ground truth
// ---------------------------------------------------------------------------

/**
 * The run-then-label loop.
 *
 * One image at a time, with the pipeline's own answer already filled in, so the
 * work is reading the photo and correcting a few numbers rather than counting
 * from nothing. Unjudged images come first, then failures, then the rest.
 *
 * Saving a label writes ground truth to the case and rescores just that result
 * against the raw output already in storage — no inference, so the score at the
 * top updates as you go.
 */
function LabelQueue({ api, runId, onPickRun }: {
    api: Api; runId: string | null; onPickRun: (id: string) => void;
}) {
    const [runs, setRuns] = useState<RunSummary[]>([]);
    const [results, setResults] = useState<QueueResult[]>([]);
    const [metrics, setMetrics] = useState<RunMetrics | null>(null);
    const [cursor, setCursor] = useState(0);
    const [detail, setDetail] = useState<{
        result: { id: string; raw: PipelineResult | null; score: CaseScore | null };
        case: EvalCase;
        chips: ChipRef[];
    } | null>(null);
    const [crops, setCrops] = useState<string[] | null>(null);
    const [stacks, setStacks] = useState<ExpectedStack[]>([]);
    const [seeded, setSeeded] = useState<ExpectedStack[] | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [ignoring, setIgnoring] = useState(false);
    const [ignoreReason, setIgnoreReason] = useState(IGNORE_REASONS[0].id);
    const [ignoreNote, setIgnoreNote] = useState('');

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const d = await (await api('/api/eval/runs')).json();
                if (cancelled) return;
                setRuns(d.runs || []);
                if (!runId && d.runs?.length) onPickRun(d.runs[0].id);
            } catch (e) { setErr((e as Error).message); }
        })();
        return () => { cancelled = true; };
    }, [api, runId, onPickRun]);

    const loadRun = useCallback(async () => {
        if (!runId) return;
        try {
            const d = await (await api(`/api/eval/runs/${runId}`)).json();
            setResults(queueOrder(d.results || []));
            setMetrics(d.run?.metrics ?? null);
        } catch (e) { setErr((e as Error).message); }
    }, [api, runId]);

    useEffect(() => { setCursor(0); loadRun(); }, [loadRun]);

    const current = results[cursor] ?? null;

    // Pull the heavy per-result payload only for the image on screen, and
    // regenerate its face crops — they are not stored, and they are what makes
    // a denomination judgeable without squinting at the full photo.
    useEffect(() => {
        if (!current) { setDetail(null); return; }
        let cancelled = false;
        setDetail(null); setCrops(null); setErr(null);
        (async () => {
            try {
                const d = await (await api(`/api/eval/results/${current.id}`)).json();
                if (cancelled) return;
                setDetail(d);

                const ordered = [...(d.result.raw?.debug ?? [])].sort(
                    (a: PipelineDebugStack, b: PipelineDebugStack) => a.box.x - b.box.x
                );
                const fromAi: ExpectedStack[] = ordered.map((s: PipelineDebugStack) => ({ value: s.value, count: s.count }));
                setSeeded(fromAi);
                // Existing ground truth wins; otherwise start from what the
                // pipeline said and correct it.
                setStacks(d.case.expectedStacks?.length ? d.case.expectedStacks : fromAi);

                if (ordered.length) {
                    const cr = await api('/api/eval/crops', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ imageUrl: d.case.imageUrl, boxes: ordered.map((s: PipelineDebugStack) => s.box) }),
                    });
                    const cd = await cr.json();
                    if (!cancelled && cr.ok) setCrops(cd.crops);
                }
            } catch (e) { if (!cancelled) setErr((e as Error).message); }
        })();
        return () => { cancelled = true; };
    }, [api, current]);

    const step = useCallback((delta: number) => {
        setCursor((c) => Math.max(0, Math.min(results.length - 1, c + delta)));
    }, [results.length]);

    async function save(advance: boolean) {
        if (!detail || !current) return;
        setBusy('save'); setErr(null);
        try {
            const unchanged = seeded
                && seeded.length === stacks.length
                && seeded.every((s, i) => s.value === stacks[i].value && s.count === stacks[i].count);

            const res = await api('/api/eval/cases', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: detail.case.id,
                    stacks,
                    labelSource: unchanged ? 'ai_confirmed' : 'ai_corrected',
                }),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);

            // Rescore ONLY this case, then take the aggregate straight off the
            // response. Rescoring the whole run here re-derived every result
            // from 10MB of stored raw and cost ~45s per save; the label just
            // changed affects its own rows and nothing else.
            const rr = await api(`/api/eval/runs/${runId}?rescore=1&caseId=${detail.case.id}`, { method: 'PATCH' });
            const rd = await rr.json();
            if (!rr.ok) throw new Error(rd.error);

            const freshScores = new Map<string, CaseScore | null>(
                (rd.updated ?? []).map((u: { id: string; score: CaseScore | null }) => [u.id, u.score])
            );
            setResults((p) => p.map((r) =>
                r.caseId === detail.case.id
                    ? { ...r, labeled: true, score: freshScores.has(r.id) ? freshScores.get(r.id)! : r.score }
                    : r
            ));
            setMetrics(rd.metrics ?? null);

            if (advance) step(1);
        } catch (e) { setErr((e as Error).message); }
        finally { setBusy(null); }
    }

    /** Take an image out of the eval, or put it back. Excluding requires a
     *  reason, and the count stays on screen next to the score — a denominator
     *  that shrinks quietly is how a benchmark starts flattering itself. */
    async function setIgnored(on: boolean) {
        if (!detail) return;
        setBusy('ignore'); setErr(null);
        try {
            const body = on
                ? { id: detail.case.id, ignore: { reason: ignoreReason, note: ignoreNote.trim() || null } }
                : { id: detail.case.id, ignore: false };
            const res = await api('/api/eval/cases', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);

            // Same targeted path as save(). Ignoring re-ranks the queue, so the
            // local list is re-sorted rather than refetched.
            const rr = await api(`/api/eval/runs/${runId}?rescore=1&caseId=${detail.case.id}`, { method: 'PATCH' });
            const rd = await rr.json();
            if (!rr.ok) throw new Error(rd.error);

            const freshScores = new Map<string, CaseScore | null>(
                (rd.updated ?? []).map((u: { id: string; score: CaseScore | null }) => [u.id, u.score])
            );
            setResults((p) => queueOrder(p.map((r) =>
                r.caseId === detail.case.id
                    ? {
                          ...r,
                          ignored: on,
                          ignoreReason: on ? ignoreReason : null,
                          score: freshScores.has(r.id) ? freshScores.get(r.id)! : r.score,
                      }
                    : r
            )));
            setMetrics(rd.metrics ?? null);

            setIgnoring(false); setIgnoreNote('');
            if (on) step(1);
        } catch (e) { setErr((e as Error).message); }
        finally { setBusy(null); }
    }

    // Keyboard: the queue is a few hundred images, so reaching for the mouse
    // between each one is most of the work.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
            if (e.key === 'ArrowRight' || e.key === 'j') step(1);
            else if (e.key === 'ArrowLeft' || e.key === 'k') step(-1);
            else if (e.key === 'Enter') save(true);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    if (!runId) {
        return (
            <div className="ev-dim" style={{ padding: 24 }}>
                No runs yet. Sweep the images first — or switch to <b>Blind</b> above and label without one.
            </div>
        );
    }

    const active = results.filter((r) => !r.ignored);
    const labelledCount = active.filter((r) => r.labeled).length;
    const ignoredCount = results.length - active.length;
    const preview = rollUp(stacks);
    const aiStacks = [...(detail?.result.raw?.debug ?? [])].sort((a, b) => a.box.x - b.box.x);

    // Fragment, not another ev-body: LabelTab already provides the column.
    return (
        <>
            {err && <div className="ev-err">{err}</div>}

            <div className="ev-bar">
                <select className="ev-input" style={{ width: 'auto' }} value={runId} onChange={(e) => onPickRun(e.target.value)}>
                    {runs.map((r) => (
                        <option key={r.id} value={r.id}>
                            {new Date(r.startedAt).toLocaleString()} · {r.label ?? 'run'}
                        </option>
                    ))}
                </select>
                <div className="ev-progress" title={`${labelledCount} of ${active.length} labelled`}>
                    <div className="ev-progressfill" style={{ width: `${active.length ? (labelledCount / active.length) * 100 : 0}%` }} />
                </div>
                <span className="ev-dim ev-small">
                    {labelledCount}/{active.length} labelled
                    {ignoredCount > 0 && <span className="ev-warn"> · {ignoredCount} ignored</span>}
                </span>
                <span style={{ marginLeft: 'auto' }} className="ev-dim ev-small">
                    Pass <b className="ev-passnum">{pct(metrics?.passRate)}</b> over {metrics?.cases.ran ?? 0} scored
                </span>
            </div>

            {!results.length && <div className="ev-dim" style={{ padding: 24 }}>This run has no results.</div>}

            {current && (
                <div className="ev-queue">
                    <div className="ev-wbleft">
                        <div className="ev-qhead">
                            <button className="ev-btn ev-sm" onClick={() => step(-1)} disabled={cursor === 0}>←</button>
                            <span className="ev-dim ev-small">{cursor + 1} / {results.length}</span>
                            <button className="ev-btn ev-sm" onClick={() => step(1)} disabled={cursor >= results.length - 1}>→</button>
                            <b>{current.caseLabel || 'image'}</b>
                            {current.ignored && <span className="ev-chip ev-regression">ignored · {current.ignoreReason}</span>}
                            {!current.ignored && current.labeled && <span className="ev-chip ev-representative">labelled</span>}
                            {current.score && !current.ignored && (
                                <span className={current.score.pass ? 'ev-pass' : 'ev-fail'}>
                                    {current.score.pass ? 'PASS' : 'FAIL'}
                                </span>
                            )}
                        </div>

                        {current.imageUrl && <BoxOverlay imageUrl={current.imageUrl} result={detail?.result.raw ?? null} />}

                        {current.error && <div className="ev-err">{current.error}</div>}

                        {detail?.result.raw && (
                            <div className="ev-aibox">
                                <div className="ev-airow">
                                    <span className="ev-dim">Pipeline said</span>
                                    <b>{detail.result.raw.stackCount} stacks · {detail.result.raw.count} chips · {fmt(detail.result.raw.total)}</b>
                                </div>
                                <div className="ev-airow">
                                    <span className="ev-dim">You say</span>
                                    <b className={preview.totalValue === detail.result.raw.total ? '' : 'ev-warn'}>
                                        {stacks.length} stacks · {preview.totalChips} chips · {fmt(preview.totalValue)}
                                    </b>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="ev-wbright">
                        {!detail && <div className="ev-dim">Loading…</div>}
                        {detail && (
                            <>
                                <StackEditor
                                    stacks={stacks}
                                    setStacks={setStacks}
                                    chipValues={detail.chips.map((c) => c.value)}
                                    aiStacks={aiStacks}
                                    aiPrefill={seeded}
                                    crops={crops}
                                />

                                <div className="ev-rollup">
                                    <div className="ev-rollhead">Final count per denomination</div>
                                    <table className="ev-table">
                                        <tbody>
                                            {preview.denoms.map((d) => (
                                                <tr key={d.value}>
                                                    <td>{d.value.toLocaleString()}</td>
                                                    <td>{d.count}</td>
                                                    <td className="ev-dim">{(d.value * d.count).toLocaleString()}</td>
                                                </tr>
                                            ))}
                                            {!preview.denoms.length && <tr><td colSpan={3} className="ev-dim">No values set.</td></tr>}
                                        </tbody>
                                    </table>
                                    <div className="ev-rolltotals">
                                        <span>{preview.totalChips} chips</span>
                                        <b>{preview.totalValue.toLocaleString()}</b>
                                    </div>
                                </div>

                                {ignoring && (
                                    <div className="ev-ignorebox">
                                        <div className="ev-rollhead">Take this image out of the eval</div>
                                        {IGNORE_REASONS.map((r) => (
                                            <label key={r.id} className="ev-radio">
                                                <input type="radio" name="ignore-reason" value={r.id}
                                                    checked={ignoreReason === r.id}
                                                    onChange={() => setIgnoreReason(r.id)} />
                                                <span><b>{r.label}</b> <span className="ev-dim">— {r.hint}</span></span>
                                            </label>
                                        ))}
                                        <input className="ev-input" placeholder={ignoreReason === 'other' ? 'Note (required)' : 'Note (optional)'}
                                            value={ignoreNote} onChange={(e) => setIgnoreNote(e.target.value)} />
                                        <div className="ev-note ev-tinytext">
                                            There is no “too hard” option on purpose. A blurry, angled or glare-covered photo of real
                                            chips is exactly what this set is for — excluding those is how an accuracy number stops
                                            meaning anything.
                                        </div>
                                        <div className="ev-wbactions">
                                            <button className="ev-btn ev-sm" onClick={() => setIgnoring(false)}>Cancel</button>
                                            <button className="ev-btn ev-primary ev-sm" onClick={() => setIgnored(true)}
                                                disabled={busy !== null || (ignoreReason === 'other' && !ignoreNote.trim())}>
                                                {busy === 'ignore' ? '…' : 'Ignore & next'}
                                            </button>
                                        </div>
                                    </div>
                                )}

                                <div className="ev-wbactions">
                                    <span className="ev-dim ev-tinytext">← → skip without labelling · Enter to save and advance</span>
                                    {current.ignored ? (
                                        <button className="ev-btn ev-sm" onClick={() => setIgnored(false)} disabled={busy !== null}>
                                            Put back in the eval
                                        </button>
                                    ) : (
                                        <button className="ev-btn ev-sm" onClick={() => setIgnoring((v) => !v)} disabled={busy !== null}>
                                            Ignore…
                                        </button>
                                    )}
                                    <button className="ev-btn ev-sm" onClick={() => save(false)} disabled={busy !== null}>Save</button>
                                    <button className="ev-btn ev-primary" onClick={() => save(true)} disabled={busy !== null}>
                                        {busy === 'save' ? 'Saving…' : 'Save & next'}
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            {metrics && metrics.cases.ran > 0 && (
                <details className="ev-detailwrap">
                    <summary className="ev-dim ev-small">Overall score so far</summary>
                    <MetricGrid m={metrics} />
                </details>
            )}
        </>
    );
}

/**
 * One case's photo, with what the pipeline found drawn over it.
 *
 * The per-case list previously showed only numbers, so "why did this fail" meant
 * copying an id into a script. The photo answers most of those questions on
 * sight: a box round empty felt, a stack the framing missed, a chip face that is
 * plainly unreadable.
 *
 * `raw` is fetched for THIS CASE ONLY (`?caseId=&raw=1`). It is ~25KB a row and
 * the list deliberately does without it; pulling it for 258 rows to show one
 * image would be 6MB nobody asked for.
 */
function ResultPreview({
    api, runId, resultId, caseId, evalCase, score, index, total, onStep, onClose, onSaved,
}: {
    api: Api;
    runId: string;
    resultId: string;
    caseId: string;
    evalCase: EvalCase | undefined;
    score: CaseScore | null;
    index: number;
    total: number;
    onStep: (delta: number) => void;
    onClose: () => void;
    onSaved: (updatedCase: EvalCase, score: CaseScore | null) => void;
}) {
    const [raw, setRaw] = useState<PipelineResult | null>(null);
    const [chips, setChips] = useState<ChipRef[]>([]);
    const [err, setErr] = useState<string | null>(null);
    const [showBoxes, setShowBoxes] = useState(true);

    const [editing, setEditing] = useState(false);
    const [draftStacks, setDraftStacks] = useState<ExpectedStack[]>([]);
    const [busy, setBusy] = useState<string | null>(null);
    const [saveErr, setSaveErr] = useState<string | null>(null);
    const [ignoring, setIgnoring] = useState(false);
    const [ignoreReason, setIgnoreReason] = useState(IGNORE_REASONS[0].id);
    const [ignoreNote, setIgnoreNote] = useState('');

    const [framing, setFraming] = useState<{ valid: boolean; reason: string | null; stackCount: number; rawDetections: number } | null>(null);
    const [framingBusy, setFramingBusy] = useState(false);
    const [framingErr, setFramingErr] = useState<string | null>(null);

    // Same request the LabelQueue uses for its detail panel: raw pipeline
    // output, the case, AND that event's registered denominations in one round
    // trip — the dropdowns in the ground-truth editor need the denominations,
    // which the run-scoped `?caseId=&raw=1` fetch does not carry.
    useEffect(() => {
        let cancelled = false;
        // A fresh photo — any in-flight edit on the last one is stale, and
        // showing its editor or framing result over the new image would lie.
        setEditing(false); setIgnoring(false); setSaveErr(null);
        setFraming(null); setFramingErr(null);
        (async () => {
            try {
                const r = await api(`/api/eval/results/${resultId}`);
                const body = await r.json();
                if (cancelled) return;
                if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
                setRaw(body.result?.raw ?? null);
                setChips(body.chips ?? []);
            } catch (e) {
                if (!cancelled) setErr((e as Error).message);
            }
        })();
        return () => { cancelled = true; };
    }, [api, resultId]);

    // Escape closes; ← → step through the list — same keys as the Label
    // queue. Skipped while a form field has focus so editing a count with the
    // arrow keys, or typing a note, does not also flip the photo.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowRight') onStep(1);
            else if (e.key === 'ArrowLeft') onStep(-1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, onStep]);

    const img = raw?.image;
    const aiStacks = [...(raw?.debug ?? [])].sort((a, b) => (a.box?.x ?? 0) - (b.box?.x ?? 0));
    const expected = evalCase?.expectedStacks ?? null;
    /**
     * Ground truth is left-to-right and `debug` is in the detector's order, so
     * the two are only safely paired when framing found exactly the labelled
     * stacks. Otherwise the expected column is hidden rather than guessed — an
     * index-zip here is the same mistake that once invented a "tall stacks are
     * occluded" finding.
     */
    const alignable = !!expected && expected.length === aiStacks.length && score?.framing?.ok === true;

    function startEditing() {
        setDraftStacks(
            evalCase?.expectedStacks?.length
                ? evalCase.expectedStacks
                : aiStacks.map((s) => ({ value: s.value, count: s.count }))
        );
        setSaveErr(null);
        setEditing(true);
    }

    /** Save ground truth, then rescore only this result — same targeted path
     *  LabelQueue uses, so a hundred other stored results are not re-derived
     *  for one correction. */
    async function saveStacks() {
        if (!evalCase) return;
        setBusy('save'); setSaveErr(null);
        try {
            const unchanged = aiStacks.length === draftStacks.length
                && aiStacks.every((s, i) => s.value === draftStacks[i].value && s.count === draftStacks[i].count);

            const res = await api('/api/eval/cases', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: evalCase.id, stacks: draftStacks, labelSource: unchanged ? 'ai_confirmed' : 'ai_corrected' }),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);

            const rr = await api(`/api/eval/runs/${runId}?rescore=1&caseId=${evalCase.id}`, { method: 'PATCH' });
            const rd = await rr.json();
            if (!rr.ok) throw new Error(rd.error);
            const newScore = (rd.updated ?? []).find((u: { id: string; score: CaseScore | null }) => u.id === resultId)?.score ?? null;

            onSaved({ ...d.case, eventName: evalCase.eventName }, newScore);
            setEditing(false);
        } catch (e) { setSaveErr((e as Error).message); }
        finally { setBusy(null); }
    }

    /** Take this image out of the eval, or put it back — the same
     *  `ignored_at`/`ignore_reason` mechanism whether the reason is
     *  `illegal_layout` or anything else on the list. */
    async function setIgnored(on: boolean) {
        if (!evalCase) return;
        setBusy('ignore'); setSaveErr(null);
        try {
            const body = on
                ? { id: evalCase.id, ignore: { reason: ignoreReason, note: ignoreNote.trim() || null } }
                : { id: evalCase.id, ignore: false };
            const res = await api('/api/eval/cases', {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);

            const rr = await api(`/api/eval/runs/${runId}?rescore=1&caseId=${evalCase.id}`, { method: 'PATCH' });
            const rd = await rr.json();
            if (!rr.ok) throw new Error(rd.error);
            const newScore = (rd.updated ?? []).find((u: { id: string; score: CaseScore | null }) => u.id === resultId)?.score ?? null;

            onSaved({ ...d.case, eventName: evalCase.eventName }, newScore);
            setIgnoring(false); setIgnoreNote('');
        } catch (e) { setSaveErr((e as Error).message); }
        finally { setBusy(null); }
    }

    /** Just the framing decision, on demand — one inference, no segmentation,
     *  no Claude. Reproduces the exact strict-framing check `/api/v1/count`
     *  runs; see `/api/eval/framing`. */
    async function runFraming() {
        if (!evalCase?.imageUrl) return;
        setFramingBusy(true); setFramingErr(null);
        try {
            const res = await api('/api/eval/framing', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ imageUrl: evalCase.imageUrl }),
            });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error);
            setFraming(d);
        } catch (e) { setFramingErr((e as Error).message); }
        finally { setFramingBusy(false); }
    }

    return (
        <div className="ev-lightbox" onClick={onClose}>
            <div className="ev-lightinner" onClick={(e) => e.stopPropagation()}>
                <div className="ev-lighthead">
                    <button className="ev-btn ev-sm" onClick={() => onStep(-1)} disabled={index <= 0} title="Previous (←)">←</button>
                    <span className="ev-dim ev-small">{index + 1} / {total}</span>
                    <button className="ev-btn ev-sm" onClick={() => onStep(1)} disabled={index >= total - 1} title="Next (→)">→</button>
                    <b>{evalCase?.label || evalCase?.eventName || caseId.slice(0, 8)}</b>
                    {score && (
                        <span className={score.pass ? 'ev-pass' : 'ev-fail'}>{score.pass ? 'PASS' : 'FAIL'}</span>
                    )}
                    {score?.chips && (
                        <span className="ev-dim ev-small">
                            {pct(score.chips.endToEnd)} of {score.chips.expected} chips
                            {score.chips.under ? ` · −${score.chips.under}` : ''}
                            {score.chips.over ? ` · +${score.chips.over}` : ''}
                            {score.bucket && score.bucket !== 'clean' ? ` · ${score.bucket}` : ''}
                        </span>
                    )}
                    {evalCase?.ignored && (
                        <span className="ev-chip ev-regression">ignored · {evalCase.ignoreReason}</span>
                    )}
                    <span style={{ flex: 1 }} />
                    <label className="ev-small ev-dim" style={{ cursor: 'pointer' }}>
                        <input type="checkbox" checked={showBoxes} onChange={(e) => setShowBoxes(e.target.checked)} />{' '}
                        boxes
                    </label>
                    <button className="ev-btn ev-xs" onClick={runFraming} disabled={framingBusy || !evalCase?.imageUrl}>
                        {framingBusy ? 'running…' : 'Run framing'}
                    </button>
                    <button className="ev-btn" onClick={onClose}>close</button>
                </div>

                {framingErr && <div className="ev-err ev-small">{framingErr}</div>}
                {framing && (
                    <div className="ev-note ev-small">
                        Framing: <b className={framing.valid ? '' : 'ev-warn'}>{framing.valid ? 'VALID' : 'REJECTED'}</b>
                        {framing.reason ? ` — ${framing.reason}` : ''}
                        {' · '}{framing.stackCount} stack{framing.stackCount === 1 ? '' : 's'} of {framing.rawDetections} raw detection{framing.rawDetections === 1 ? '' : 's'}
                    </div>
                )}

                <div className="ev-lightbody">
                    <div className="ev-shotwrap">
                        {evalCase?.imageUrl
                            ? (
                                <div className="ev-shot">
                                    <img src={evalCase.imageUrl} alt={evalCase.label ?? caseId} />
                                    {showBoxes && img && aiStacks.map((d, i) => {
                                        // Boxes are in normalised UNPADDED image space, and the
                                        // browser bakes EXIF the same way normalizeForPipeline
                                        // does, so percentages line up with what is rendered.
                                        const L = ((d.box.x - d.box.width / 2) / img.width) * 100;
                                        const T = ((d.box.y - d.box.height / 2) / img.height) * 100;
                                        const W = (d.box.width / img.width) * 100;
                                        const H = (d.box.height / img.height) * 100;
                                        const exp = alignable ? expected![i] : null;
                                        const bad = exp != null && (exp.count !== d.count || Number(exp.value) !== Number(d.value));
                                        return (
                                            <div
                                                key={i}
                                                className={`ev-box ${bad ? 'ev-boxbad' : ''}`}
                                                style={{ left: `${L}%`, top: `${T}%`, width: `${W}%`, height: `${H}%` }}
                                            >
                                                <span className="ev-boxtag">
                                                    {d.count}× {d.value == null ? '—' : fmt(d.value)}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            )
                            : <div className="ev-dim">no image url on this case</div>}
                    </div>

                    <div className="ev-shotside">
                        {err && <div className="ev-bad ev-small">{err}</div>}
                        {!raw && !err && <div className="ev-dim ev-small">loading stacks…</div>}
                        {raw && !editing && (
                            <>
                                <div className="ev-rollhead">
                                    Stacks, left to right
                                    {evalCase && <button className="ev-btn ev-xs" onClick={startEditing}>Correct ground truth…</button>}
                                </div>
                                {!alignable && expected && (
                                    <div className="ev-dim ev-small" style={{ marginBottom: 6 }}>
                                        framing found {aiStacks.length} of {expected.length} — expected values hidden,
                                        the pairing would be a guess
                                    </div>
                                )}
                                <table className="ev-stacktbl">
                                    <thead>
                                        <tr>
                                            <th>#</th><th>got</th>{alignable && <th>truth</th>}<th>tier</th><th>read</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {aiStacks.map((d, i) => {
                                            const exp = alignable ? expected![i] : null;
                                            const countBad = exp != null && exp.count !== d.count;
                                            const valBad = exp != null && Number(exp.value) !== Number(d.value);
                                            return (
                                                <tr key={i}>
                                                    <td className="ev-dim">{i + 1}</td>
                                                    <td className={countBad || valBad ? 'ev-bad' : ''}>
                                                        {d.count}× {d.value == null ? '—' : fmt(d.value)}
                                                    </td>
                                                    {alignable && (
                                                        <td className="ev-dim">
                                                            {exp!.count}× {exp!.value == null ? '—' : fmt(Number(exp!.value))}
                                                        </td>
                                                    )}
                                                    <td className="ev-dim ev-small">
                                                        {d.source ?? '—'}
                                                        {d.ocrStatus && d.ocrStatus !== 'read' ? ` (${d.ocrStatus})` : ''}
                                                    </td>
                                                    <td className="ev-dim ev-small">
                                                        {d.colorName ?? '—'}
                                                        {d.rawValue != null ? ` · ${fmt(d.rawValue)}` : ''}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                                {raw.ocr && (raw.ocr.failed ?? 0) > 0 && (
                                    <div className="ev-flag ev-flagbad" style={{ marginTop: 8 }}>
                                        {raw.ocr.failed} of {raw.ocr.attempted} label reads lost to the gateway —
                                        denominations here fell to colour matching
                                    </div>
                                )}

                                {saveErr && <div className="ev-err ev-small">{saveErr}</div>}
                                <div className="ev-wbactions">
                                    {evalCase?.ignored ? (
                                        <button className="ev-btn ev-sm" onClick={() => setIgnored(false)} disabled={busy !== null}>
                                            Put back in the eval
                                        </button>
                                    ) : (
                                        <button className="ev-btn ev-sm" onClick={() => setIgnoring((v) => !v)} disabled={busy !== null || !evalCase}>
                                            Ignore…
                                        </button>
                                    )}
                                </div>

                                {ignoring && (
                                    <div className="ev-ignorebox">
                                        <div className="ev-rollhead">Take this image out of the eval</div>
                                        {IGNORE_REASONS.map((r) => (
                                            <label key={r.id} className="ev-radio">
                                                <input type="radio" name="preview-ignore" value={r.id}
                                                    checked={ignoreReason === r.id} onChange={() => setIgnoreReason(r.id)} />
                                                <span><b>{r.label}</b> <span className="ev-dim">— {r.hint}</span></span>
                                            </label>
                                        ))}
                                        <input className="ev-input" placeholder={ignoreReason === 'other' ? 'Note (required)' : 'Note (optional)'}
                                            value={ignoreNote} onChange={(e) => setIgnoreNote(e.target.value)} />
                                        <div className="ev-wbactions">
                                            <button className="ev-btn ev-sm" onClick={() => setIgnoring(false)}>Cancel</button>
                                            <button className="ev-btn ev-primary ev-sm" onClick={() => setIgnored(true)}
                                                disabled={busy !== null || (ignoreReason === 'other' && !ignoreNote.trim())}>
                                                {busy === 'ignore' ? '…' : 'Ignore'}
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </>
                        )}

                        {raw && editing && evalCase && (
                            <>
                                <StackEditor
                                    stacks={draftStacks}
                                    setStacks={setDraftStacks}
                                    chipValues={chips.map((c) => c.value)}
                                    aiStacks={aiStacks}
                                    aiPrefill={aiStacks.map((s) => ({ value: s.value, count: s.count }))}
                                />
                                {saveErr && <div className="ev-err ev-small">{saveErr}</div>}
                                <div className="ev-wbactions">
                                    <button className="ev-btn ev-sm" onClick={() => setEditing(false)} disabled={busy !== null}>Cancel</button>
                                    <button className="ev-btn ev-primary ev-sm" onClick={saveStacks} disabled={busy !== null || !draftStacks.length}>
                                        {busy === 'save' ? 'Saving…' : 'Save ground truth'}
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

function RunDetail({ api, runId }: { api: Api; runId: string }) {
    const [data, setData] = useState<{ run: RunSummary; results: { id: string; caseId: string; repeatIndex: number; ok: boolean; error: string | null; score: CaseScore | null }[] } | null>(null);
    const [cases, setCases] = useState<Record<string, EvalCase>>({});
    /** Index into `data.results` of the open photo. Null = list only. An index
     *  rather than the row's own id/caseId/score is what makes prev/next a
     *  clamped +-1 instead of a re-lookup. */
    const [previewIndex, setPreviewIndex] = useState<number | null>(null);

    /** A save inside the lightbox (ground truth, ignore state) lands here so the
     *  list behind it — score, PASS/FAIL, ignored badge — reflects it without a
     *  full reload. */
    const handleSaved = useCallback((updatedCase: EvalCase, score: CaseScore | null) => {
        setCases((p) => ({ ...p, [updatedCase.id]: updatedCase }));
        setData((p) => (p ? { ...p, results: p.results.map((r) => (r.caseId === updatedCase.id ? { ...r, score } : r)) } : p));
    }, []);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const [rd, cd] = await Promise.all([
                api(`/api/eval/runs/${runId}`).then((r) => r.json()),
                // include ignored: a result row still needs its case's name even
                // when that case has since been taken out of the eval.
                api('/api/eval/cases?ignored=include').then((r) => r.json()),
            ]);
            if (cancelled) return;
            setData(rd);
            const m: Record<string, EvalCase> = {};
            for (const c of cd.cases || []) m[c.id] = c;
            setCases(m);
        })().catch(() => {});
        return () => { cancelled = true; };
    }, [api, runId]);

    if (!data?.run?.metrics) return <div className="ev-dim" style={{ padding: 16 }}>Loading run…</div>;
    const m = data.run.metrics;

    return (
        <div className="ev-detail">
            <MetricGrid m={m} />

            <RunDiagnostics results={data.results} cases={cases} />

            <div className="ev-results">
                <div className="ev-rollhead">Per case</div>
                {data.results.map((r, i) => {
                    const c = cases[r.caseId];
                    return (
                        <div
                            key={i}
                            className="ev-resrow ev-resrow-click"
                            onClick={() => setPreviewIndex(i)}
                            title="open the photo"
                        >
                            {c?.imageUrl
                                ? <img className="ev-thumb" src={c.imageUrl} alt="" loading="lazy" />
                                : <span className="ev-thumb ev-thumbnone" />}
                            <span className={r.ok ? (r.score?.pass ? 'ev-pass' : 'ev-fail') : 'ev-fail'}>
                                {r.ok ? (r.score?.pass ? 'PASS' : 'FAIL') : 'ERROR'}
                            </span>
                            <span>{c?.label || c?.eventName || r.caseId.slice(0, 8)}</span>
                            {data.run.repeats > 1 && <span className="ev-dim ev-small">#{r.repeatIndex + 1}</span>}
                            {r.score?.chips && (
                                <span className="ev-dim ev-small">
                                    {pct(r.score.chips.endToEnd)} of {r.score.chips.expected} chips
                                    {r.score.chips.under ? ` · −${r.score.chips.under}` : ''}
                                    {r.score.chips.over ? ` · +${r.score.chips.over}` : ''}
                                    {r.score.bucket && r.score.bucket !== 'clean' ? ` · ${r.score.bucket}` : ''}
                                    {r.score.value.absError ? ` · off by ${fmt(r.score.value.absError)}` : ''}
                                </span>
                            )}
                            {r.score?.flags.silentCaseError && <span className="ev-flag ev-flagbad">silent</span>}
                            {r.error && <span className="ev-bad ev-small">{r.error.slice(0, 80)}</span>}
                        </div>
                    );
                })}
            </div>

            {previewIndex != null && (
                <ResultPreview
                    api={api}
                    runId={runId}
                    resultId={data.results[previewIndex].id}
                    caseId={data.results[previewIndex].caseId}
                    evalCase={cases[data.results[previewIndex].caseId]}
                    score={data.results[previewIndex].score}
                    index={previewIndex}
                    total={data.results.length}
                    onStep={(delta) => setPreviewIndex((i) => Math.max(0, Math.min(data.results.length - 1, (i ?? 0) + delta)))}
                    onClose={() => setPreviewIndex(null)}
                    onSaved={handleSaved}
                />
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------
// Run diagnostics — where the loss actually is
// ---------------------------------------------------------------------------

interface DiagBucket { id: string; lo: number; hi: number; stacks: number; exp: number; matched: number; under: number; over: number }

/**
 * Slice a run's per-stack comparisons into the cuts that have repeatedly turned
 * out to matter, so nobody has to write a throwaway script to find them again.
 *
 * Every headline rate is an average over wildly unequal populations. On this
 * pipeline the aggregate said 96% count recall while stacks of 1-2 chips sat at
 * 59.6% — the entire counting problem lived in one slice, invisible behind the
 * mean. A run view that only shows totals hides exactly the thing worth acting
 * on.
 *
 * All of it is derived from `score.stacks`, which the run detail already loads;
 * no extra request, no stored aggregates to keep in sync.
 */
function diagnose(
    results: { caseId: string; score: CaseScore | null }[]
) {
    const buckets: DiagBucket[] = [
        { id: '1–2', lo: 1, hi: 2, stacks: 0, exp: 0, matched: 0, under: 0, over: 0 },
        { id: '3–5', lo: 3, hi: 5, stacks: 0, exp: 0, matched: 0, under: 0, over: 0 },
        { id: '6–10', lo: 6, hi: 10, stacks: 0, exp: 0, matched: 0, under: 0, over: 0 },
        { id: '11–20', lo: 11, hi: 20, stacks: 0, exp: 0, matched: 0, under: 0, over: 0 },
        { id: '21+', lo: 21, hi: Infinity, stacks: 0, exp: 0, matched: 0, under: 0, over: 0 },
    ];
    const pos = {
        first: { exp: 0, matched: 0, stacks: 0 },
        interior: { exp: 0, matched: 0, stacks: 0 },
        last: { exp: 0, matched: 0, stacks: 0 },
    };
    const tiers: Record<string, { stacks: number; exp: number; matched: number }> = {};
    let zeroStacks = 0, zeroChips = 0, totalUnder = 0, totalOver = 0, totalExp = 0;
    const perImage: { caseId: string; under: number; over: number; exp: number; e2e: number | null }[] = [];

    for (const r of results) {
        const stacks = r.score?.stacks;
        if (!stacks?.length) continue;
        let iUnder = 0, iOver = 0, iExp = 0;

        stacks.forEach((s, i) => {
            const e = s.expected;
            const a = s.actual;
            if (!e) { if (a) iOver += a.count; return; }
            const m = a ? Math.min(e.count, a.count) : 0;
            const under = e.count - m;
            const over = a ? Math.max(0, a.count - e.count) : 0;
            iExp += e.count; iUnder += under; iOver += over;

            const b = buckets.find((b) => e.count >= b.lo && e.count <= b.hi);
            if (b) { b.stacks++; b.exp += e.count; b.matched += m; b.under += under; b.over += over; }

            if (a && a.count === 0 && e.count > 0) { zeroStacks++; zeroChips += e.count; }

            // Edge effects only mean something with more than one stack.
            if (stacks.length > 1) {
                const slot = i === 0 ? 'first' : i === stacks.length - 1 ? 'last' : 'interior';
                pos[slot].exp += e.count; pos[slot].matched += m; pos[slot].stacks++;
            }

            const tier = a?.source ?? 'unresolved';
            tiers[tier] ??= { stacks: 0, exp: 0, matched: 0 };
            tiers[tier].stacks++; tiers[tier].exp += e.count; tiers[tier].matched += m;
        });

        totalUnder += iUnder; totalOver += iOver; totalExp += iExp;
        perImage.push({ caseId: r.caseId, under: iUnder, over: iOver, exp: iExp, e2e: r.score?.chips?.endToEnd ?? null });
    }

    const totalLoss = totalUnder + totalOver;
    return { buckets, pos, tiers, zeroStacks, zeroChips, totalUnder, totalOver, totalExp, totalLoss, perImage };
}

function RunDiagnostics({ results, cases }: {
    results: { caseId: string; score: CaseScore | null }[];
    cases: Record<string, EvalCase>;
}) {
    const d = useMemo(() => diagnose(results), [results]);
    const [open, setOpen] = useState(true);
    if (!d.totalExp) return null;

    const worst = [...d.perImage]
        .filter((p) => p.under + p.over > 0)
        .sort((a, b) => (b.under + b.over) - (a.under + a.over))
        .slice(0, 8);
    const clean = d.perImage.filter((p) => p.under + p.over === 0).length;

    // Worst bucket by miss rate, among those carrying real volume — the line
    // worth reading first.
    const scored = d.buckets.filter((b) => b.exp >= 20);
    const worstBucket = scored.reduce<DiagBucket | null>(
        (a, b) => (a == null || (1 - b.matched / b.exp) > (1 - a.matched / a.exp) ? b : a), null);

    return (
        <div className="ev-tiers">
            <div className="ev-rollhead">
                Where the loss is
                <button className="ev-btn ev-xs" onClick={() => setOpen((v) => !v)}>{open ? 'hide' : 'show'}</button>
            </div>

            {worstBucket && (1 - worstBucket.matched / worstBucket.exp) > 0.05 && (
                <div className="ev-note ev-small">
                    Stacks of <b>{worstBucket.id} chips</b> recall {pct(worstBucket.matched / worstBucket.exp)} against{' '}
                    {pct(1 - d.totalUnder / d.totalExp)} overall, and carry{' '}
                    {pct((worstBucket.under + worstBucket.over) / Math.max(1, d.totalLoss))} of all chip error from{' '}
                    {pct(worstBucket.exp / d.totalExp)} of the chips. A headline rate averages this away.
                </div>
            )}

            {open && (
                <>
                    <table className="ev-table">
                        <thead>
                            <tr>
                                <th>Stack height</th><th>Stacks</th><th>Chips</th>
                                <th>Recall</th><th>−under</th><th>+over</th><th>Share of error</th><th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {d.buckets.filter((b) => b.stacks > 0).map((b) => {
                                const recall = b.exp ? b.matched / b.exp : null;
                                const share = d.totalLoss ? (b.under + b.over) / d.totalLoss : 0;
                                return (
                                    <tr key={b.id} className={recall != null && recall < 0.9 ? 'ev-badrow' : ''}>
                                        <td>{b.id}</td>
                                        <td>{b.stacks}</td>
                                        <td>{b.exp}</td>
                                        <td><b>{pct(recall)}</b></td>
                                        <td className={b.under ? 'ev-bad' : 'ev-dim'}>{b.under || '—'}</td>
                                        <td className={b.over ? 'ev-warn' : 'ev-dim'}>{b.over || '—'}</td>
                                        <td>{pct(share)}</td>
                                        <td className="ev-sharecell">
                                            <span className="ev-sharebar" style={{ width: `${Math.min(100, share * 100)}%` }} />
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>

                    <div className="ev-diagrow">
                        <div className="ev-diagcard">
                            <span className="ev-dim ev-small">Direction of error</span>
                            <b>{d.totalOver > d.totalUnder ? 'over-counting' : 'under-counting'}</b>
                            <span className="ev-dim ev-tinytext">
                                −{d.totalUnder} missed · +{d.totalOver} invented · net{' '}
                                {d.totalOver - d.totalUnder > 0 ? '+' : ''}{d.totalOver - d.totalUnder}.
                                {' '}Lowering the segmentation threshold moves this rightwards.
                            </span>
                        </div>
                        <div className="ev-diagcard">
                            <span className="ev-dim ev-small">Zero-chip stacks</span>
                            <b className={d.zeroStacks ? 'ev-bad' : ''}>{d.zeroStacks}</b>
                            <span className="ev-dim ev-tinytext">
                                {d.zeroChips} chips. A box was detected and then nothing counted inside it — the two
                                cannot both be right.
                            </span>
                        </div>
                        <div className="ev-diagcard">
                            <span className="ev-dim ev-small">By position</span>
                            <b>{pct(d.pos.first.exp ? d.pos.first.matched / d.pos.first.exp : null)} / {pct(d.pos.interior.exp ? d.pos.interior.matched / d.pos.interior.exp : null)} / {pct(d.pos.last.exp ? d.pos.last.matched / d.pos.last.exp : null)}</b>
                            <span className="ev-dim ev-tinytext">
                                leftmost / interior / rightmost recall, multi-stack images only.
                            </span>
                        </div>
                        <div className="ev-diagcard">
                            <span className="ev-dim ev-small">Perfect images</span>
                            <b>{clean}</b>
                            <span className="ev-dim ev-tinytext">of {d.perImage.length} with no chip error at all</span>
                        </div>
                    </div>

                    <div className="ev-rollhead" style={{ marginTop: 8 }}>Worst images by chips wrong</div>
                    <div className="ev-worst">
                        {worst.map((p) => {
                            const c = cases[p.caseId];
                            return (
                                <div key={p.caseId} className="ev-worstrow">
                                    {c?.imageUrl && (
                                        // eslint-disable-next-line @next/next/no-img-element -- Supabase Storage URL on an internal tool
                                        <img className="ev-worstimg" src={c.imageUrl} alt="" />
                                    )}
                                    <div className="ev-worstbody">
                                        <span>{c?.label || c?.eventName || p.caseId.slice(0, 8)}</span>
                                        <span className="ev-dim ev-tinytext">
                                            {p.exp} chips · {p.under ? `−${p.under} ` : ''}{p.over ? `+${p.over}` : ''}
                                            {p.e2e != null ? ` · ${pct(p.e2e)} end-to-end` : ''}
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                        {!worst.length && <div className="ev-dim ev-small">No chip errors in this run.</div>}
                    </div>
                </>
            )}
        </div>
    );
}

/** The overall score. Shared by the run detail and the label queue so the
 *  number you watch while labelling is literally the number the run reports. */
function MetricGrid({ m }: { m: RunMetrics }) {
    const partial = (m.labelCoverage ?? 1) < 1;
    const ignored = m.cases.ignored ?? 0;
    const reasons = Object.entries(m.ignoredByReason ?? {});
    // Independently labelled images are the honest headline; fall back to the
    // full set only when nothing has an independent label.
    //
    // The two warnings below branch on `excluded`, NOT on `independent.chips`
    // being present. When every label is self-graded there is no independent
    // subset to show, so `chips` is null — and testing it would suppress the
    // warning in exactly the run composition that most needs one.
    const headline = m.independent?.chips ?? m.chips ?? null;
    const excludedCount = m.independent?.excluded ?? 0;
    const hasIndependent = !!m.independent?.chips;
    const inflated = excludedCount > 0 && hasIndependent;
    const allSelfGraded = excludedCount > 0 && !hasIndependent;
    // Compare pooled against macro from the SAME population, or the difference
    // silently conflates pooling with which images were included.
    const macroEndToEnd = hasIndependent ? m.independent.macroEndToEnd : m.chipsMacro.endToEnd;
    const totalBuckets = Object.values(m.breakdown ?? {}).reduce((a, b) => a + b, 0);
    // Chip metrics only cover images with per-stack ground truth; denomination-
    // level labels contribute none, so this can be fewer than cases.ran.
    const chipImages = m.chipsMacro?.images ?? 0;
    const chipsCoverPartial = chipImages > 0 && chipImages < m.cases.ran;
    return (
        <div className="ev-detail">
            {partial && (
                <div className="ev-note ev-small">
                    {pct(m.labelCoverage)} of this run is labelled ({m.cases.ran} of {m.cases.ran + m.cases.unscored}).
                    Every figure below is over that subset — the unlabelled remainder is excluded rather than assumed
                    correct.
                </div>
            )}
            {ignored > 0 && (
                <div className="ev-note ev-small">
                    <b>{ignored} image{ignored === 1 ? '' : 's'} excluded from every figure below</b>
                    {reasons.length > 0 && <> — {reasons.map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`).join(', ')}</>}.
                    An exclusion shrinks the denominator, so it is reported here rather than left to be discovered.
                </div>
            )}
            {/* Chip-level first. Pass rate answers "how often is it perfect",
                which compounds across stacks and reads far worse than the
                pipeline behaves; these answer "how wrong is it when it isn't". */}
            {headline && (
                <>
                    {inflated && (
                        <div className="ev-note ev-small">
                            <b>Headline uses independently labelled images only</b> — {m.independent.images} of{' '}
                            {m.independent.images + m.independent.excluded}. The other {m.independent.excluded} were
                            saved unchanged from pipeline output, so their counting ground truth <i>is</i> the
                            pipeline&rsquo;s own count and cannot disagree with it. Including them reads{' '}
                            {pct(m.chips?.endToEnd)} end-to-end instead of {pct(headline.endToEnd)}.
                        </div>
                    )}
                    {allSelfGraded && (
                        <div className="ev-note ev-small ev-selfgraded">
                            <b className="ev-bad">Every figure below is self-graded.</b> All {excludedCount} labelled
                            image{excludedCount === 1 ? ' was' : 's were'} saved unchanged from pipeline output, so the
                            counting ground truth <i>is</i> the pipeline&rsquo;s own count and cannot disagree with it —
                            count recall is 100% by construction, not by measurement. Correct some labels by hand before
                            reading anything here as accuracy.
                        </div>
                    )}
                    {chipsCoverPartial && (
                        <div className="ev-note ev-small">
                            Chip figures cover the {chipImages} image{chipImages === 1 ? '' : 's'} with per-stack ground
                            truth, not all {m.cases.ran} scored. Denomination-level labels carry no per-stack
                            attribution, so they score pass/fail and totals but contribute no chips.
                        </div>
                    )}
                    <div className="ev-metrics ev-headline">
                        <Metric big label="End-to-end" value={pct(headline.endToEnd)}
                            hint={`${headline.denomCorrect.toLocaleString()} of ${headline.expected.toLocaleString()} chips counted AND valued right`} />
                        <Metric big label="Count recall" value={pct(headline.countRecall)}
                            hint={`${headline.under.toLocaleString()} chips missed · precision ${pct(headline.countPrecision)} (${headline.over.toLocaleString()} invented)`} />
                        <Metric big label="Denomination" value={pct(headline.denomGivenCounted)}
                            hint="of counted chips, given the right value" />
                        <Metric big label="Value accounted" value={pct(headline.valueAccuracy)}
                            bad={(headline.valueAccuracy ?? 1) < (headline.endToEnd ?? 1) - 0.02}
                            hint={`of ${headline.valueExpected.toLocaleString()} on the table — money-weighted`} />
                    </div>
                    <div className="ev-dim ev-tinytext" style={{ marginTop: -4 }}>
                        End-to-end = count recall × denomination, so a drop always decomposes into exactly one of them.
                        {macroEndToEnd != null && (
                            <>
                                {' '}Over the same images, per-image average {pct(macroEndToEnd)} vs{' '}
                                {pct(headline.endToEnd)} pooled
                                {Math.abs(macroEndToEnd - (headline.endToEnd ?? 0)) > 0.03
                                    ? ' — they differ, so image size predicts accuracy.'
                                    : ' — close, so image size is not skewing the pooled figure.'}
                            </>
                        )}
                    </div>
                </>
            )}

            <div className="ev-metrics">
                <Metric label="Pass rate" value={pct(m.passRate)}
                    hint={`images perfect in every stack · ${m.cases.ran} scored${ignored ? ` · ${ignored} ignored` : ''}`} />
                <Metric label="Silent errors" value={String(m.flags.silentCaseErrors)} bad={m.flags.silentCaseErrors > 0}
                    hint={`${pct(m.flags.silentCaseErrorRate)} wrong with nothing flagged for review`} />
                <Metric label="needsReview recall" value={pct(m.flags.recall)}
                    bad={(m.flags.recall ?? 1) < 0.9}
                    hint={`precision ${pct(m.flags.precision)}`} />
                <Metric label="Framing exact" value={pct(m.framing.rate)} hint={`+${m.framing.over} over · −${m.framing.under} under`} />
                <Metric label="Stack count exact" value={pct(m.counting.stackExactRate)} hint={`within ±1: ${pct(m.counting.stackWithin1Rate)} · MAE ${dec(m.counting.chipMae)}`} />
                <Metric label="Total value exact" value={pct(m.value.exactRate)} hint={`MAPE ${dec(m.value.mape, 1)}%`} />
                <Metric label="Unstable cases" value={String(m.stability.unstableCases)} bad={m.stability.unstableCases > 0}
                    hint={`of ${m.stability.repeatedCases} run more than once`} />
            </div>

            {totalBuckets > 0 && (
                <div className="ev-tiers">
                    <div className="ev-rollhead">What broke, per image</div>
                    <div className="ev-bucketbar">
                        {BUCKETS.map(({ id, label, cls }) => {
                            const n = m.breakdown[id] ?? 0;
                            if (!n) return null;
                            return (
                                <div key={id} className={`ev-bucket ${cls}`} style={{ flexGrow: n }}
                                    title={`${label}: ${n} (${pct(n / totalBuckets)})`}>
                                    <span>{n}</span>
                                </div>
                            );
                        })}
                    </div>
                    <div className="ev-bucketkey">
                        {BUCKETS.map(({ id, label, cls }) => (
                            <span key={id} className="ev-dim ev-tinytext">
                                <i className={`ev-dot ${cls}`} /> {label} {m.breakdown[id] ?? 0} ({pct((m.breakdown[id] ?? 0) / totalBuckets)})
                            </span>
                        ))}
                    </div>
                </div>
            )}

            <div className="ev-tiers">
                <div className="ev-rollhead">Denomination accuracy by resolution tier</div>
                <table className="ev-table">
                    <thead><tr><th>Tier</th><th>Stacks</th><th>Correct</th><th>Rate</th></tr></thead>
                    <tbody>
                        {(['ocr', 'colorName', 'colorMatch', 'unresolved'] as const).map((k) => (
                            <tr key={k}>
                                <td>{k}</td>
                                <td>{m.denomination.bySource[k].n}</td>
                                <td>{m.denomination.bySource[k].correct}</td>
                                <td>{pct(m.denomination.bySource[k].rate)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <div className="ev-dim ev-small">
                    OCR read a wrong number {m.denomination.ocrWrong}× · abstained {m.denomination.ocrAbstained}×.
                    An abstention falls through to a flagged fallback; a wrong read does not.
                </div>
            </div>
        </div>
    );
}

const BUCKETS: { id: FailureBucket; label: string; cls: string }[] = [
    { id: 'clean', label: 'clean', cls: 'b-clean' },
    { id: 'countOnly', label: 'counting only', cls: 'b-count' },
    { id: 'both', label: 'counting + denomination', cls: 'b-both' },
    { id: 'denomOnly', label: 'denomination only', cls: 'b-denom' },
    { id: 'framing', label: 'framing', cls: 'b-framing' },
];

function Metric({ label, value, hint, bad, big }: {
    label: string; value: string; hint?: string; bad?: boolean; big?: boolean;
}) {
    return (
        <div className={`ev-metric ${big ? 'ev-metricbig' : ''}`}>
            <span className="ev-dim ev-small">{label}</span>
            <b className={bad ? 'ev-bad' : ''}>{value}</b>
            {hint && <span className="ev-dim ev-tinytext">{hint}</span>}
        </div>
    );
}

// ---------------------------------------------------------------------------

function Styles() {
    return (
        <style>{`
*{box-sizing:border-box}
body{margin:0;background:${BG};color:${TEXT};font:14px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.ev-root{max-width:1400px;margin:0 auto;padding:20px}
.ev-gate{min-height:100vh;display:grid;place-items:center;background:${BG}}
.ev-gatebox{background:${SURFACE};border:1px solid ${BORDER};border-radius:14px;padding:28px;width:360px;display:flex;flex-direction:column;gap:12px}
.ev-gatebox h1{margin:0;font-size:20px}
.ev-head{display:flex;align-items:center;gap:16px;padding-bottom:14px;border-bottom:1px solid ${BORDER};margin-bottom:18px}
.ev-head h1{margin:0;font-size:20px;color:${ACCENT}}
.ev-tabs{display:flex;gap:4px}
.ev-tab{background:none;border:1px solid transparent;color:${DIM};padding:6px 14px;border-radius:8px;cursor:pointer;font-size:13px}
.ev-tab.on{background:${SURFACE};border-color:${BORDER};color:${TEXT}}
.ev-link{margin-left:auto;color:${DIM};font-size:12px;text-decoration:none}
.ev-link:hover{color:${TEXT}}
.ev-body{display:flex;flex-direction:column;gap:14px}
.ev-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ev-dim{color:${DIM}}
.ev-small{font-size:12px}
.ev-tinytext{font-size:11px}
.ev-bad{color:${RED}}
.ev-warn{color:${AMBER}}
.ev-pass{color:${GOOD}}
.ev-fail{color:${RED}}
.ev-err{background:#2a1618;border:1px solid #5a2b2f;color:#ffb4b4;padding:10px 12px;border-radius:8px;font-size:13px}
.ev-note{background:${SURFACE};border:1px solid ${BORDER};border-left:3px solid ${AMBER};padding:10px 12px;border-radius:8px;color:${DIM};font-size:12px}
.ev-btn{background:${SURFACE};border:1px solid ${BORDER};color:${TEXT};padding:8px 14px;border-radius:8px;cursor:pointer;font-size:13px}
.ev-btn:hover:not(:disabled){border-color:${DIM}}
.ev-btn:disabled{opacity:.45;cursor:default}
.ev-primary{background:${ACCENT};color:#111;border-color:${ACCENT};font-weight:600}
.ev-sm{padding:6px 10px;font-size:12px}
.ev-xs{padding:3px 8px;font-size:11px}
.ev-input{background:${BG};border:1px solid ${BORDER};color:${TEXT};padding:8px 10px;border-radius:8px;font-size:13px;font-family:inherit;width:100%}
.ev-input.ev-xs{padding:4px 8px;font-size:12px;width:auto}
.ev-tiny{width:60px;padding:4px 6px}
.ev-seg{display:flex;border:1px solid ${BORDER};border-radius:8px;overflow:hidden}
.ev-fullseg{width:100%}
.ev-fullseg .ev-segbtn{flex:1}
.ev-segbtn{background:${SURFACE};border:none;border-right:1px solid ${BORDER};color:${DIM};padding:6px 12px;cursor:pointer;font-size:12px}
.ev-segbtn:last-child{border-right:none}
.ev-segbtn.on{background:${ACCENT};color:#111;font-weight:600}
.ev-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.ev-card{display:flex;gap:10px;background:${SURFACE};border:1px solid ${BORDER};border-radius:10px;padding:10px}
.ev-thumb{width:90px;height:90px;object-fit:cover;border-radius:6px;cursor:pointer;background:${BG}}
.ev-cardbody{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.ev-cardhead{display:flex;align-items:center;gap:8px;justify-content:space-between}
.ev-cardactions{margin-top:auto;display:flex;gap:6px}
.ev-chip{font-size:10px;padding:2px 7px;border-radius:99px;border:1px solid ${BORDER};color:${DIM}}
.ev-regression{border-color:#4a3a1e;color:${AMBER}}
.ev-representative{border-color:#1e4a2e;color:${GOOD}}
.ev-holdout{border-color:#3a2a4a;color:#c4a3e8}
.ev-overlay{position:fixed;inset:0;background:rgba(0,0,0,.72);display:grid;place-items:center;padding:20px;z-index:50}
.ev-modal{background:${SURFACE};border:1px solid ${BORDER};border-radius:14px;width:100%;max-width:1180px;max-height:92vh;display:flex;flex-direction:column;overflow:hidden}
.ev-modalhead{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid ${BORDER}}
.ev-x{background:none;border:none;color:${DIM};font-size:18px;cursor:pointer}
.ev-wb{display:grid;grid-template-columns:1fr 1fr;gap:18px;padding:18px;overflow:auto}
.ev-wbleft,.ev-wbright{display:flex;flex-direction:column;gap:10px;min-width:0}
.ev-row{display:flex;gap:8px;align-items:center}
.ev-drop{border:1px dashed ${BORDER};border-radius:10px;padding:40px 16px;text-align:center;cursor:pointer;color:${DIM}}
.ev-drop:hover{border-color:${DIM}}
.ev-imgwrap{position:relative;line-height:0;border-radius:10px;overflow:hidden;background:${BG}}
.ev-img{width:100%;height:auto;display:block}
.ev-box{position:absolute;border:2px solid ${ACCENT};border-radius:3px}
.ev-box.flagged{border-color:${AMBER}}
.ev-boxlabel{position:absolute;top:-18px;left:0;font-size:10px;line-height:1.4;background:${ACCENT};color:#111;padding:0 4px;border-radius:3px;white-space:nowrap}
.ev-box.flagged .ev-boxlabel{background:${AMBER}}
.ev-aibox{background:${BG};border:1px solid ${BORDER};border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:4px}
.ev-airow{display:flex;justify-content:space-between;align-items:baseline}
.ev-stacks{display:flex;flex-direction:column;gap:8px}
.ev-rollhead{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:${DIM};text-transform:uppercase;letter-spacing:.04em}
.ev-stackrow{display:grid;grid-template-columns:56px 1fr;grid-template-rows:auto auto;gap:4px 10px;align-items:center;background:${BG};border:1px solid ${BORDER};border-radius:8px;padding:8px}
.ev-stackrow.edited{border-color:${ACCENT}}
.ev-face{grid-row:1/3;width:56px;height:56px;object-fit:cover;border-radius:5px;background:${SURFACE}}
.ev-facenone{display:grid;place-items:center;color:${DIM};border:1px dashed ${BORDER}}
.ev-stackfields{display:flex;gap:8px;align-items:center}
.ev-counter{display:flex;align-items:center;border:1px solid ${BORDER};border-radius:8px;overflow:hidden}
.ev-step{background:${SURFACE};border:none;color:${TEXT};width:28px;height:30px;cursor:pointer;font-size:15px}
.ev-step:hover{background:${BORDER}}
.ev-countin{background:${BG};border:none;border-left:1px solid ${BORDER};border-right:1px solid ${BORDER};color:${TEXT};width:56px;height:30px;text-align:center;font-size:13px;font-variant-numeric:tabular-nums}
.ev-aihint{display:flex;gap:8px;align-items:center;font-size:11px}
.ev-tier{padding:1px 6px;border-radius:99px;border:1px solid ${BORDER};color:${DIM};font-size:10px}
.ev-tier-ocr{color:${GOOD};border-color:#1e4a2e}
.ev-tier-colorName{color:${AMBER};border-color:#4a3a1e}
.ev-tier-colorMatch{color:${AMBER};border-color:#4a3a1e}
.ev-tier-none{color:${RED};border-color:#5a2b2f}
.ev-flag{font-size:10px;padding:1px 6px;border-radius:99px;background:#4a3a1e;color:${AMBER}}
.ev-flagbad{background:#5a2b2f;color:${RED}}
.ev-denomrow{display:flex;gap:8px;align-items:center;background:${BG};border:1px solid ${BORDER};border-radius:8px;padding:6px 8px}
.ev-rollup{background:${BG};border:1px solid ${BORDER};border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.ev-rolltotals{display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid ${BORDER};padding-top:6px;font-size:13px}
.ev-table{width:100%;border-collapse:collapse;font-size:12px}
.ev-table th{text-align:left;color:${DIM};font-weight:500;padding:4px 6px;border-bottom:1px solid ${BORDER}}
.ev-table td{padding:3px 6px;font-variant-numeric:tabular-nums}
.ev-meta{display:flex;flex-direction:column;gap:8px}
.ev-wbactions{display:flex;gap:8px;align-items:center;justify-content:flex-end;border-top:1px solid ${BORDER};padding-top:12px}
.ev-runs{width:100%;border-collapse:collapse;font-size:13px}
.ev-runs th{text-align:left;color:${DIM};font-weight:500;padding:8px;border-bottom:1px solid ${BORDER};font-size:12px}
.ev-runs td{padding:8px;border-bottom:1px solid ${BORDER};font-variant-numeric:tabular-nums}
.ev-runs tbody tr{cursor:pointer}
.ev-runs tbody tr:hover{background:${SURFACE}}
.ev-runs tbody tr.on{background:${SURFACE}}
.ev-detail{display:flex;flex-direction:column;gap:16px;background:${SURFACE};border:1px solid ${BORDER};border-radius:10px;padding:16px}
.ev-metrics{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}
.ev-metric{background:${BG};border:1px solid ${BORDER};border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:2px}
.ev-metric b{font-size:20px;font-variant-numeric:tabular-nums}
.ev-headline{grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.ev-metricbig{border-color:${DIM}}
.ev-metricbig b{font-size:30px;color:${ACCENT}}
.ev-metricbig b.ev-bad{color:${RED}}
.ev-selfgraded{border-left-color:${RED}}
.ev-zoombtn{position:relative;display:block;padding:0;border:1px solid ${BORDER};border-radius:10px;overflow:hidden;background:${BG};cursor:zoom-in;width:100%;line-height:0}
.ev-zoombtn:hover{border-color:${DIM}}
.ev-zoomhint{position:absolute;right:8px;bottom:8px;background:rgba(0,0,0,.66);color:${TEXT};font-size:10px;line-height:1.6;padding:1px 7px;border-radius:99px}
.ev-zoomwrap{cursor:zoom-out;overflow:auto;align-items:flex-start}
.ev-zoomimg{max-width:none;width:auto;height:auto;display:block;margin:auto;cursor:default;border-radius:6px}
.ev-badrow td{color:${AMBER}}
.ev-sharecell{width:120px}
.ev-sharebar{display:block;height:8px;background:${ACCENT};border-radius:2px;min-width:2px}
.ev-diagrow{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-top:10px}
.ev-diagcard{background:${BG};border:1px solid ${BORDER};border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:3px}
.ev-diagcard b{font-size:17px;font-variant-numeric:tabular-nums}
.ev-worst{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px}
.ev-worstrow{display:flex;gap:8px;align-items:center;background:${BG};border:1px solid ${BORDER};border-radius:8px;padding:6px}
.ev-worstimg{width:52px;height:52px;object-fit:cover;border-radius:5px;flex-shrink:0}
.ev-worstbody{display:flex;flex-direction:column;min-width:0;font-size:12px}
.ev-worstbody>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ev-bucketbar{display:flex;height:22px;border-radius:6px;overflow:hidden;gap:2px}
.ev-bucket{display:grid;place-items:center;min-width:24px;font-size:10px;color:#111;font-weight:600}
.ev-bucketkey{display:flex;flex-wrap:wrap;gap:12px}
.ev-dot{width:8px;height:8px;border-radius:2px;display:inline-block}
.b-clean{background:${GOOD}}
.b-count{background:${ACCENT}}
.b-both{background:${AMBER}}
.b-denom{background:#e88b4e}
.b-framing{background:${RED}}
.ev-tiers{display:flex;flex-direction:column;gap:6px}
.ev-results{display:flex;flex-direction:column;gap:4px}
.ev-resrow{display:flex;gap:10px;align-items:baseline;padding:5px 8px;background:${BG};border:1px solid ${BORDER};border-radius:6px;font-size:12px}
.ev-resrow>span.ev-pass,.ev-resrow>span.ev-fail{width:46px;font-weight:600;flex-shrink:0}
.ev-resrow-click{cursor:pointer}
.ev-resrow-click:hover{border-color:${ACCENT}}
.ev-thumb{width:38px;height:28px;object-fit:cover;border-radius:3px;flex-shrink:0;background:${SURFACE};border:1px solid ${BORDER}}
.ev-thumbnone{display:inline-block}
.ev-lightbox{position:fixed;inset:0;background:#000c;display:grid;place-items:center;z-index:50;padding:24px}
.ev-lightinner{background:${SURFACE};border:1px solid ${BORDER};border-radius:10px;max-width:1200px;width:100%;max-height:92vh;display:flex;flex-direction:column;overflow:hidden}
.ev-lighthead{display:flex;gap:10px;align-items:center;padding:10px 14px;border-bottom:1px solid ${BORDER};font-size:12px}
.ev-lightbody{display:flex;gap:14px;padding:14px;overflow:auto}
.ev-shotwrap{flex:2;min-width:0}
.ev-shot{position:relative;display:inline-block;max-width:100%}
.ev-shot img{max-width:100%;max-height:74vh;display:block;border-radius:6px}
.ev-box{position:absolute;border:2px solid ${ACCENT};border-radius:3px;box-shadow:0 0 0 1px #0008}
.ev-boxbad{border-color:${RED}}
.ev-boxtag{position:absolute;top:-17px;left:-2px;background:${ACCENT};color:#111;font-size:10px;font-weight:600;padding:1px 4px;border-radius:3px;white-space:nowrap}
.ev-boxbad .ev-boxtag{background:${RED};color:#fff}
.ev-shotside{flex:1;min-width:260px}
.ev-stacktbl{width:100%;border-collapse:collapse;font-size:12px}
.ev-stacktbl th{text-align:left;font-weight:500;color:${DIM};font-size:10px;text-transform:uppercase;letter-spacing:.04em;padding:2px 6px 4px 0}
.ev-stacktbl td{padding:3px 6px 3px 0;border-top:1px solid ${BORDER}}
.ev-queue{display:grid;grid-template-columns:1.15fr 1fr;gap:18px;background:${SURFACE};border:1px solid ${BORDER};border-radius:10px;padding:16px}
.ev-qhead{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ev-progress{flex:1;max-width:280px;height:6px;background:${BORDER};border-radius:99px;overflow:hidden}
.ev-progressfill{height:100%;background:${ACCENT};transition:width .2s}
.ev-passnum{color:${ACCENT};font-size:15px}
.ev-ignorebox{background:${BG};border:1px solid ${BORDER};border-left:3px solid ${AMBER};border-radius:8px;padding:12px;display:flex;flex-direction:column;gap:8px}
.ev-radio{display:flex;gap:8px;align-items:flex-start;font-size:12px;cursor:pointer}
.ev-radio input{margin-top:3px;accent-color:${ACCENT}}
.ev-detailwrap{background:${SURFACE};border:1px solid ${BORDER};border-radius:10px;padding:12px 16px}
.ev-detailwrap summary{cursor:pointer}
.ev-detailwrap .ev-detail{border:none;padding:12px 0 0;background:none}
code{background:${BG};border:1px solid ${BORDER};border-radius:4px;padding:1px 5px;font-size:11px}
@media(max-width:900px){.ev-wb,.ev-queue{grid-template-columns:1fr}}
        `}</style>
    );
}
