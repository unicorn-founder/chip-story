'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';

const ACCENT = '#D4E815', BG = '#111412', SURFACE = '#1c1f1c', BORDER = '#2a2e2a';
const TEXT = '#eef0ee', DIM = '#8a918a', RED = '#ff6b6b', AMBER = '#E8B84E', GOOD = '#4ade80';

interface Correction { value: number; ai_count: number; final_count: number; needs_review?: boolean; }
interface Snapshot {
    id: string; eventName: string | null; eventId: string; createdAt: string; photoUrl: string | null;
    finalTotal: number | null; aiTotal: number | null; countCorrect: boolean | null;
    corrections: Correction[]; aiChipCounts: { value: number; count: number }[];
    chipCounts: { value: number; count: number }[]; roboflowUploadedAt: string | null; ignoredAt: string | null;
}
interface EventOpt { id: string; name: string; }
interface TestCase { id: string; eventId: string; eventName: string | null; imageUrl: string; label: string | null; expected: { totalChips?: number; totalValue?: number; denoms?: { value: number; count: number }[] }; createdAt: string; }
type Cmp = { pass: boolean; totalChips: { exp: number; act: number; ok: boolean } | null; totalValue: { exp: number; act: number; ok: boolean } | null; denoms: { value: number; exp: number; act: number; ok: boolean }[] };
type Api = (p: string, i?: RequestInit) => Promise<Response>;
interface FeaturedClip {
    id: string; filmedAt: string | null; featureOkAt: string; durationS: number | null; bytes: number | null;
    watchUrl: string | null; downloadUrl: string | null;
    cards: { near: (string | null)[] | null; far: (string | null)[] | null; board: (string | null)[] | null } | null;
}

const fmt = (n: number | null) => (n == null ? '—' : n.toLocaleString());

function compareCase(tc: TestCase, data: any): Cmp {
    const exp = tc.expected || {};
    const act = new Map<number, number>();
    for (const d of data.denominations || []) act.set(d.value, d.count);
    const denoms = (exp.denoms || []).map((d) => ({ value: d.value, exp: d.count, act: act.get(d.value) ?? 0, ok: (act.get(d.value) ?? 0) === d.count }));
    for (const [v, c] of act) if (!(exp.denoms || []).some((d) => d.value === v)) denoms.push({ value: v, exp: 0, act: c, ok: c === 0 });
    denoms.sort((a, b) => b.value - a.value);
    const totalChips = exp.totalChips != null ? { exp: exp.totalChips, act: data.count, ok: data.count === exp.totalChips } : null;
    const totalValue = exp.totalValue != null ? { exp: exp.totalValue, act: data.total, ok: data.total === exp.totalValue } : null;
    const pass = (!totalChips || totalChips.ok) && (!totalValue || totalValue.ok) && denoms.every((r) => r.ok);
    return { pass, totalChips, totalValue, denoms };
}

export default function ReviewPage() {
    const [mounted, setMounted] = useState(false);
    const [key, setKey] = useState('');
    const [authed, setAuthed] = useState(false);
    const [view, setView] = useState<'review' | 'tests' | 'clips'>('review');
    const [filter, setFilter] = useState<'all' | 'incorrect' | 'pending' | 'ignored'>('all');
    const [snaps, setSnaps] = useState<Snapshot[]>([]);
    const [events, setEvents] = useState<EventOpt[]>([]);
    const [loading, setLoading] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [cursor, setCursor] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [selected, setSelected] = useState<Snapshot | null>(null);
    const [showTest, setShowTest] = useState(false);
    const cursorRef = useRef<string | null>(null);

    useEffect(() => { setMounted(true); }, []);

    useEffect(() => {
        const saved = typeof window !== 'undefined' ? localStorage.getItem('reviewKey') : null;
        if (saved) { setKey(saved); setAuthed(true); }
    }, []);

    const api: Api = useCallback(async (path, init) => {
        const res = await fetch(path, { ...init, headers: { 'x-review-key': key, ...(init?.headers || {}) } });
        if (res.status === 401) { setAuthed(false); localStorage.removeItem('reviewKey'); throw new Error('Bad key'); }
        return res;
    }, [key]);

    const fetchPage = useCallback(async (append: boolean) => {
        append ? setLoadingMore(true) : setLoading(true);
        setErr(null);
        try {
            const before = append && cursorRef.current ? `&before=${encodeURIComponent(cursorRef.current)}` : '';
            const res = await api(`/api/review/snapshots?filter=${filter}&limit=40${before}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed');
            setSnaps((prev) => (append ? [...prev, ...data.snapshots] : data.snapshots));
            cursorRef.current = data.nextBefore;
            setCursor(data.nextBefore);
        } catch (e: any) { setErr(e.message); }
        finally { append ? setLoadingMore(false) : setLoading(false); }
    }, [api, filter]);

    const load = useCallback(() => fetchPage(false), [fetchPage]);
    const loadMore = useCallback(() => fetchPage(true), [fetchPage]);

    useEffect(() => { if (authed) load(); }, [authed, filter, load]);
    useEffect(() => {
        if (!authed) return;
        api('/api/review/events').then((r) => r.json()).then((d) => setEvents(d.events || [])).catch(() => {});
    }, [authed, api]);

    const ignore = useCallback(async (id: string, ignored: boolean) => {
        setSnaps((prev) => prev.filter((s) => s.id !== id));
        setSelected(null);
        try { await api('/api/review/ignore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ snapshotId: id, ignored }) }); }
        catch { load(); }
    }, [api, load]);

    if (!mounted) return null;

    if (!authed) {
        const unlock = () => { if (!key) return; localStorage.setItem('reviewKey', key); setAuthed(true); };
        return (
            <div className="rv-gate"><style>{CSS}</style>
                <div className="rv-card" style={{ maxWidth: 360, gap: 14 }}>
                    <h1 className="rv-h1">Chip Review</h1>
                    <input className="rv-input" type="password" placeholder="Review key" value={key} suppressHydrationWarning
                           onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && unlock()} />
                    <button className="rv-btn rv-primary" onClick={unlock}>Unlock</button>
                </div>
            </div>
        );
    }

    return (
        <div className="rv-root"><style>{CSS}</style>
            <div className="rv-bar">
                <h1 className="rv-h1">Chip Review</h1>
                <div className="rv-seg">
                    <button className={`rv-segbtn ${view === 'review' ? 'on' : ''}`} onClick={() => setView('review')}>Review</button>
                    <button className={`rv-segbtn ${view === 'tests' ? 'on' : ''}`} onClick={() => setView('tests')}>Tests</button>
                    <button className={`rv-segbtn ${view === 'clips' ? 'on' : ''}`} onClick={() => setView('clips')}>Clips</button>
                </div>
                {view === 'review' && <div className="rv-tabs">
                    {(['all', 'incorrect', 'pending', 'ignored'] as const).map((f) => (
                        <button key={f} className={`rv-tab ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
                            {f === 'all' ? 'All' : f === 'incorrect' ? 'Misses' : f === 'pending' ? 'To upload' : 'Ignored'}
                        </button>
                    ))}
                </div>}
                {view === 'review' && <button className="rv-btn rv-primary" onClick={() => setShowTest(true)}>Test a count</button>}
                {view === 'review' && <button className="rv-btn" onClick={load} disabled={loading}>{loading ? '…' : 'Refresh'}</button>}
            </div>

            {err && <div className="rv-err">{err}</div>}

            {view === 'review' ? (
                <>
                    <div className="rv-grid">
                        {snaps.map((s) => {
                            const off = s.aiTotal != null && s.finalTotal != null ? s.finalTotal - s.aiTotal : null;
                            const status = s.countCorrect == null ? 'manual' : s.countCorrect ? 'correct' : 'off';
                            return (
                                <div key={s.id} className="rv-tile">
                                    <div className="rv-thumbwrap" onClick={() => setSelected(s)}>
                                        {s.photoUrl ? <img className="rv-thumb" src={s.photoUrl} alt="" loading="lazy" /> : <div className="rv-thumb rv-noimg">no photo</div>}
                                        <span className={`rv-badge rv-${status}`}>{status === 'correct' ? '✓' : status === 'off' ? `off ${off! > 0 ? '+' : ''}${off}` : 'manual'}</span>
                                        {s.roboflowUploadedAt && <span className="rv-badge rv-sent">sent</span>}
                                    </div>
                                    <div className="rv-meta">
                                        <div className="rv-row" onClick={() => setSelected(s)}><span>{s.eventName ?? 'Event'}</span><span className="rv-dim">{new Date(s.createdAt).toLocaleDateString()}</span></div>
                                        <div className="rv-totals">
                                            <span className="rv-dim">AI {fmt(s.aiTotal)} → {fmt(s.finalTotal)}</span>
                                            <button className="rv-link" onClick={() => ignore(s.id, !s.ignoredAt)}>{s.ignoredAt ? 'restore' : 'ignore'}</button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                        {!loading && snaps.length === 0 && <div className="rv-dim" style={{ padding: 24 }}>Nothing here.</div>}
                    </div>
                    {cursor && (
                        <div className="rv-more">
                            <button className="rv-btn" onClick={loadMore} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load more'}</button>
                        </div>
                    )}
                </>
            ) : view === 'tests' ? (
                <TestSuite api={api} events={events} />
            ) : (
                <Clips api={api} />
            )}

            {selected && <Detail snap={selected} api={api} onClose={() => setSelected(null)} onUploaded={load} onIgnore={ignore} />}
            {showTest && <TestCount api={api} events={events} onClose={() => setShowTest(false)} />}
        </div>
    );
}

function BoxOverlay({ photoUrl, result }: { photoUrl: string | null; result: any }) {
    const vpRef = useRef<HTMLDivElement>(null);
    const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
    const [vp, setVp] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
    const [t, setT] = useState({ s: 1, x: 0, y: 0 });
    const [boxesOn, setBoxesOn] = useState(true);
    const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);
    const tRef = useRef(t); tRef.current = t;
    const natRef = useRef(nat); natRef.current = nat;
    const vpRefSize = useRef(vp); vpRefSize.current = vp;

    const fitScale = (n: { w: number; h: number }, v: { w: number; h: number }) => (v.w && v.h ? Math.min(v.w / n.w, v.h / n.h) : 1);

    const fit = useCallback(() => {
        const n = natRef.current, v = vpRefSize.current;
        if (!n || !v.w || !v.h) return;
        const s = fitScale(n, v);
        setT({ s, x: (v.w - n.w * s) / 2, y: (v.h - n.h * s) / 2 });
    }, []);

    useEffect(() => {
        const el = vpRef.current; if (!el) return;
        const measure = () => { const r = el.getBoundingClientRect(); setVp({ w: r.width, h: r.height }); };
        measure();
        const ro = new ResizeObserver(measure); ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useEffect(() => { setNat(null); setT({ s: 1, x: 0, y: 0 }); }, [photoUrl]);
    useEffect(() => { if (nat && vp.w && vp.h) fit(); }, [nat, vp.w, vp.h, fit]);

    useEffect(() => {
        const el = vpRef.current; if (!el) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const n = natRef.current; if (!n) return;
            const rect = el.getBoundingClientRect();
            const px = e.clientX - rect.left, py = e.clientY - rect.top;
            const prev = tRef.current;
            const min = fitScale(n, vpRefSize.current) * 0.5;
            const ns = Math.min(14, Math.max(min, prev.s * Math.exp(-e.deltaY * 0.0025)));
            const k = ns / prev.s;
            setT({ s: ns, x: px - (px - prev.x) * k, y: py - (py - prev.y) * k });
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, []);

    const zoomCenter = (f: number) => {
        const v = vpRefSize.current, n = natRef.current;
        const cx = v.w / 2, cy = v.h / 2;
        setT(prev => {
            const min = n ? fitScale(n, v) * 0.5 : 0.1;
            const ns = Math.min(14, Math.max(min, prev.s * f));
            const k = ns / prev.s;
            return { s: ns, x: cx - (cx - prev.x) * k, y: cy - (cy - prev.y) * k };
        });
    };
    const onDown = (e: React.MouseEvent) => { drag.current = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y, moved: false }; };
    const onMove = (e: React.MouseEvent) => {
        if (!drag.current) return;
        const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
        setT(p => ({ ...p, x: drag.current!.tx + dx, y: drag.current!.ty + dy }));
    };
    const onUp = () => { drag.current = null; };

    const hasBoxes = !!result?.chips?.length && !!result?.image;
    const pct = nat ? Math.round((t.s / fitScale(nat, vp)) * 100) : 100;

    return (
        <div ref={vpRef} className="rv-viewport"
             onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp} onDoubleClick={fit}
             style={{ cursor: drag.current?.moved ? 'grabbing' : 'grab' }}>
            {photoUrl && nat && (
                <div className="rv-zlayer" style={{ width: nat.w, height: nat.h, transform: `translate(${t.x}px,${t.y}px) scale(${t.s})`, transformOrigin: '0 0' }}>
                    <img src={photoUrl} alt="" draggable={false} style={{ width: '100%', height: '100%', display: 'block' }} />
                    {hasBoxes && result.chips.map((c: any, i: number) => (
                        <div key={i} className="rv-box" style={{
                            left: `${(c.center.x - c.bbox.width / 2) / result.image.width * 100}%`,
                            top: `${(c.center.y - c.bbox.height / 2) / result.image.height * 100}%`,
                            width: `${c.bbox.width / result.image.width * 100}%`,
                            height: `${c.bbox.height / result.image.height * 100}%`,
                            borderColor: c.match?.color ?? '#fff',
                            borderWidth: `${1.5 / t.s}px`,
                            opacity: boxesOn ? 1 : 0,
                        }} title={c.match ? `${c.match.value} (score ${c.match.score})` : 'no match'} />
                    ))}
                </div>
            )}
            {photoUrl && !nat && <img src={photoUrl} alt="" style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />}
            {!photoUrl && <div className="rv-dim rv-vpempty">No image yet</div>}

            <div className="rv-toolbar" onMouseDown={(e) => e.stopPropagation()}>
                <button className="rv-tbtn" onClick={() => zoomCenter(1.25)} title="Zoom in">+</button>
                <button className="rv-tbtn" onClick={() => zoomCenter(1 / 1.25)} title="Zoom out">–</button>
                <button className="rv-tbtn" onClick={fit} title="Fit to view">⤢</button>
                {hasBoxes && <button className={`rv-tbtn ${boxesOn ? 'on' : ''}`} onClick={() => setBoxesOn(b => !b)} title="Toggle annotations">▦</button>}
                <div className="rv-tpct">{pct}%</div>
            </div>
        </div>
    );
}

function Denoms({ result }: { result: any }) {
    if (!result?.denominations) return null;
    return (
        <table className="rv-table">
            <thead><tr><th>Denom</th><th>Count</th><th></th></tr></thead>
            <tbody>
            {result.denominations.map((d: any) => (
                <tr key={d.value} className={d.needsReview ? 'rv-diff' : ''}>
                    <td><span className="rv-dot" style={{ background: d.color || '#888' }} />{d.value.toLocaleString()}</td>
                    <td>{d.count}</td><td className="rv-dim">{d.needsReview ? 'review' : ''}</td>
                </tr>
            ))}
            </tbody>
        </table>
    );
}

function Detail({ snap, api, onClose, onUploaded, onIgnore }: { snap: Snapshot; api: Api; onClose: () => void; onUploaded: () => void; onIgnore: (id: string, v: boolean) => void; }) {
    const [uploadState, setUploadState] = useState<'idle' | 'busy' | 'done' | 'dupe' | 'err'>(snap.roboflowUploadedAt ? 'done' : 'idle');
    const [live, setLive] = useState<any | null>(null);
    const [liveBusy, setLiveBusy] = useState(false);
    const [tcState, setTcState] = useState<'idle' | 'busy' | 'done' | 'err'>('idle');

    const denoms = new Map<number, { ai: number; final: number }>();
    for (const a of snap.aiChipCounts) denoms.set(a.value, { ai: a.count, final: 0 });
    for (const c of snap.chipCounts) { const e = denoms.get(c.value) || { ai: 0, final: 0 }; e.final = c.count; denoms.set(c.value, e); }
    const rows = [...denoms.entries()].sort((a, b) => b[0] - a[0]);

    async function upload() {
        setUploadState('busy');
        try {
            const res = await api('/api/review/roboflow-upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ snapshotId: snap.id }) });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error || 'failed');
            setUploadState(d.duplicate ? 'dupe' : 'done'); onUploaded();
        } catch { setUploadState('err'); }
    }
    async function runLive() {
        if (!snap.photoUrl) return;
        setLiveBusy(true);
        try {
            const res = await fetch('/api/chips/count?debug=true', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageUrl: snap.photoUrl, eventId: snap.eventId }) });
            setLive(await res.json());
        } catch {} finally { setLiveBusy(false); }
    }
    async function saveAsTestCase() {
        if (!snap.photoUrl) return;
        setTcState('busy');
        try {
            const totalChips = snap.chipCounts.reduce((s, c) => s + (c.count || 0), 0);
            const expected: any = { denoms: snap.chipCounts.map((c) => ({ value: c.value, count: c.count })) };
            if (totalChips) expected.totalChips = totalChips;
            if (snap.finalTotal != null) expected.totalValue = snap.finalTotal;
            const res = await api('/api/review/test-cases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventId: snap.eventId, imageUrl: snap.photoUrl, label: snap.eventName, expected }) });
            if (!res.ok) throw new Error();
            setTcState('done');
        } catch { setTcState('err'); }
    }

    return (
        <div className="rv-overlay" onClick={onClose}>
            <div className="rv-modal" onClick={(e) => e.stopPropagation()}>
                <div className="rv-modalhead">
                    <span>{snap.eventName ?? 'Event'} · {new Date(snap.createdAt).toLocaleString()}</span>
                    <button className="rv-x" onClick={onClose}>✕</button>
                </div>
                <div className="rv-modalbody">
                    <div className="rv-imgcol">
                        <BoxOverlay photoUrl={snap.photoUrl} result={live} />
                    </div>
                    <div className="rv-info">
                        <div className="rv-accuracy">
                            <div><span className="rv-dim">AI total</span><b>{fmt(snap.aiTotal)}</b></div>
                            <div><span className="rv-dim">Confirmed</span><b>{fmt(snap.finalTotal)}</b></div>
                            <div><span className="rv-dim">Delta</span>
                                <b style={{ color: snap.aiTotal != null && snap.finalTotal != null ? (snap.finalTotal === snap.aiTotal ? GOOD : RED) : DIM }}>
                                    {snap.aiTotal != null && snap.finalTotal != null ? (snap.finalTotal - snap.aiTotal) : '—'}
                                </b>
                            </div>
                        </div>

                        <table className="rv-table">
                            <thead><tr><th>Denom</th><th>AI</th><th>Final</th></tr></thead>
                            <tbody>{rows.map(([v, d]) => (<tr key={v} className={d.ai !== d.final ? 'rv-diff' : ''}><td>{v.toLocaleString()}</td><td>{d.ai}</td><td>{d.final}</td></tr>))}</tbody>
                        </table>

                        <div className="rv-actions">
                            <button className="rv-btn rv-primary" onClick={upload} disabled={uploadState === 'busy' || uploadState === 'done' || !snap.photoUrl}>
                                {uploadState === 'busy' ? 'Uploading…' : uploadState === 'done' ? 'In Roboflow ✓' : uploadState === 'dupe' ? 'Already in dataset' : uploadState === 'err' ? 'Failed — retry' : 'Add to Roboflow'}
                            </button>
                            <button className="rv-btn" onClick={() => onIgnore(snap.id, !snap.ignoredAt)}>{snap.ignoredAt ? 'Restore' : 'Ignore'}</button>
                        </div>

                        <button className="rv-btn" style={{ width: '100%' }} onClick={runLive} disabled={liveBusy}>
                            {liveBusy ? 'Analyzing…' : live ? 'Re-run analysis' : 'Run live count (overlay)'}
                        </button>
                        <button className="rv-btn" style={{ width: '100%' }} onClick={saveAsTestCase} disabled={tcState === 'busy' || tcState === 'done' || !snap.photoUrl || !snap.chipCounts.length}>
                            {tcState === 'busy' ? 'Saving…' : tcState === 'done' ? 'Saved as test case ✓' : tcState === 'err' ? 'Failed — retry' : 'Save as test case'}
                        </button>
                        {live && <div className="rv-dim" style={{ fontSize: 12 }}>Live: {live.count} chips · {live.stackCount} stacks · total {fmt(live.total)}</div>}
                        {live?.denominations && <Denoms result={live} />}
                    </div>
                </div>
            </div>
        </div>
    );
}

function TestCount({ api, events, onClose }: { api: Api; events: EventOpt[]; onClose: () => void; }) {
    const [eventId, setEventId] = useState(events[0]?.id ?? '');
    const [file, setFile] = useState<File | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [result, setResult] = useState<any | null>(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    async function run() {
        if (!file || !eventId) { setErr('Pick an event and an image.'); return; }
        setBusy(true); setErr(null); setResult(null);
        try {
            const fd = new FormData(); fd.append('file', file);
            const up = await api('/api/review/test-upload', { method: 'POST', body: fd });
            const upd = await up.json();
            if (!up.ok) throw new Error(upd.error || 'upload failed');
            setPreviewUrl(upd.imageUrl);
            const res = await fetch('/api/chips/count', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageUrl: upd.imageUrl, eventId }) });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'count failed');
            setResult(data);
        } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
    }

    return (
        <div className="rv-overlay" onClick={onClose}>
            <div className="rv-modal" onClick={(e) => e.stopPropagation()}>
                <div className="rv-modalhead"><span>Test a count</span><button className="rv-x" onClick={onClose}>✕</button></div>
                <div className="rv-modalbody">
                    <div className="rv-imgcol">
                        <BoxOverlay photoUrl={previewUrl} result={result} />
                    </div>
                    <div className="rv-info">
                        <div className="rv-formrow"><label className="rv-dim">Event (references)</label>
                            <select className="rv-input" value={eventId} onChange={(e) => setEventId(e.target.value)}>
                                {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                            </select>
                        </div>
                        <div className="rv-formrow"><label className="rv-dim">Image</label>
                            <input className="rv-input" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                        </div>
                        {err && <div className="rv-err">{err}</div>}
                        <button className="rv-btn rv-primary" onClick={run} disabled={busy}>{busy ? 'Counting…' : 'Run count'}</button>
                        {result && <div className="rv-dim" style={{ fontSize: 12 }}>{result.count} chips · {result.stackCount} stacks · total {fmt(result.total)}</div>}
                        {result?.denominations && <Denoms result={result} />}
                    </div>
                </div>
            </div>
        </div>
    );
}

/** Hand clips users have let us feature in marketing (the Ready sheet's switch in the app), to watch and download. */
function Clips({ api }: { api: Api }) {
    const [clips, setClips] = useState<FeaturedClip[]>([]);
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true); setErr(null);
        try { const res = await api('/api/review/clips'); const d = await res.json(); if (!res.ok) throw new Error(d.error); setClips(d.clips || []); }
        catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        finally { setLoading(false); }
    }, [api]);
    useEffect(() => { load(); }, [load]);

    const cardsOf = (xs: (string | null)[] | null | undefined) => (xs ?? []).map((x) => x ?? '?').join(' ');
    return (
        <div className="rv-tests">
            {err && <div className="rv-err">{err}</div>}
            <div className="rv-testshead">
                <button className="rv-btn" onClick={load} disabled={loading}>{loading ? '…' : 'Refresh'}</button>
                <span className="rv-dim" style={{ marginLeft: 'auto' }}>{clips.length} clip{clips.length === 1 ? '' : 's'} users let us feature · links last an hour</span>
            </div>
            <div className="rv-clips">
                {clips.map((c) => (
                    <div key={c.id} className="rv-clip">
                        {c.watchUrl ? <video className="rv-clipvid" src={c.watchUrl} controls preload="metadata" playsInline /> : <div className="rv-clipvid" />}
                        {c.cards && <div style={{ fontSize: 13 }}>{cardsOf(c.cards.near)} vs {cardsOf(c.cards.far)} · {cardsOf(c.cards.board)}</div>}
                        <div className="rv-dim" style={{ fontSize: 12 }}>
                            {c.filmedAt ? new Date(c.filmedAt).toLocaleDateString() : '—'}
                            {c.durationS ? ` · ${Math.round(c.durationS)} s` : ''}
                            {c.bytes ? ` · ${(c.bytes / 1e6).toFixed(0)} MB` : ''}
                        </div>
                        <div className="rv-dim" style={{ fontSize: 12 }}>Allowed {new Date(c.featureOkAt).toLocaleString()}</div>
                        {c.downloadUrl && <a className="rv-btn" href={c.downloadUrl}>Download</a>}
                    </div>
                ))}
            </div>
        </div>
    );
}

function TestSuite({ api, events }: { api: Api; events: EventOpt[] }) {
    const [cases, setCases] = useState<TestCase[]>([]);
    const [results, setResults] = useState<Record<string, { cmp: Cmp; raw: any } | { error: true }>>({});
    const [running, setRunning] = useState<string | null>(null);
    const [showForm, setShowForm] = useState(false);
    const [viewer, setViewer] = useState<{ tc: TestCase; raw: any } | null>(null);
    const [err, setErr] = useState<string | null>(null);

    const load = useCallback(async () => {
        try { const res = await api('/api/review/test-cases'); const d = await res.json(); if (!res.ok) throw new Error(d.error); setCases(d.cases || []); }
        catch (e: any) { setErr(e.message); }
    }, [api]);
    useEffect(() => { load(); }, [load]);

    async function runOne(tc: TestCase) {
        setRunning(tc.id);
        try {
            const res = await fetch('/api/chips/count', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageUrl: tc.imageUrl, eventId: tc.eventId }) });
            const data = await res.json();
            if (!res.ok) throw new Error();
            setResults((p) => ({ ...p, [tc.id]: { cmp: compareCase(tc, data), raw: data } }));
        } catch { setResults((p) => ({ ...p, [tc.id]: { error: true } })); }
        finally { setRunning(null); }
    }
    async function runAll() {
        setRunning('all');
        for (const tc of cases) {
            try {
                const res = await fetch('/api/chips/count', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageUrl: tc.imageUrl, eventId: tc.eventId }) });
                const data = await res.json();
                setResults((p) => ({ ...p, [tc.id]: res.ok ? { cmp: compareCase(tc, data), raw: data } : { error: true } }));
            } catch { setResults((p) => ({ ...p, [tc.id]: { error: true } })); }
        }
        setRunning(null);
    }
    async function del(id: string) {
        setCases((p) => p.filter((c) => c.id !== id));
        await api(`/api/review/test-cases?id=${id}`, { method: 'DELETE' }).catch(() => load());
    }

    const passCount = cases.filter((c) => { const r = results[c.id]; return r && !('error' in r) && r.cmp.pass; }).length;
    const ranCount = cases.filter((c) => results[c.id]).length;

    return (
        <div className="rv-tests">
            {err && <div className="rv-err">{err}</div>}
            <div className="rv-testshead">
                <button className="rv-btn rv-primary" onClick={() => setShowForm(true)}>New test case</button>
                <button className="rv-btn" onClick={runAll} disabled={!cases.length || running !== null}>{running === 'all' ? 'Running…' : 'Run all'}</button>
                {ranCount > 0 && <span className="rv-dim">{passCount}/{ranCount} passing</span>}
                <span className="rv-dim" style={{ marginLeft: 'auto' }}>{cases.length} case{cases.length === 1 ? '' : 's'}</span>
            </div>

            {cases.map((tc) => {
                const r = results[tc.id];
                const exp = tc.expected || {};
                return (
                    <div key={tc.id} className="rv-tc">
                        <img className="rv-tcimg" src={tc.imageUrl} alt="" onClick={() => r && !('error' in r) && setViewer({ tc, raw: r.raw })} title={r && !('error' in r) ? 'View overlay' : ''} />
                        <div className="rv-tcbody">
                            <div className="rv-tchead">
                                <b>{tc.label || tc.eventName || 'Test case'}
                                    {r && ('error' in r ? <span className="rv-fail"> · ERROR</span> : <span className={r.cmp.pass ? 'rv-pass' : 'rv-fail'}> · {r.cmp.pass ? 'PASS' : 'FAIL'}</span>)}
                                </b>
                                <div className="rv-tcactions">
                                    <button className="rv-btn" onClick={() => runOne(tc)} disabled={running !== null}>{running === tc.id ? '…' : 'Run'}</button>
                                    <button className="rv-btn" onClick={() => del(tc.id)}>Delete</button>
                                </div>
                            </div>
                            <div className="rv-dim" style={{ fontSize: 12 }}>
                                {tc.eventName ?? 'event'} · expects{exp.totalChips != null ? ` ${exp.totalChips} chips` : ''}{exp.totalValue != null ? ` · ${exp.totalValue.toLocaleString()} value` : ''}{exp.denoms?.length ? ` · ${exp.denoms.length} denom(s)` : ''}
                            </div>
                            {r && !('error' in r) && (
                                <table className="rv-table">
                                    <thead><tr><th></th><th>Expected</th><th>Actual</th></tr></thead>
                                    <tbody>
                                    {r.cmp.totalChips && <tr className={r.cmp.totalChips.ok ? 'rv-okrow' : 'rv-badrow'}><td>Total chips</td><td>{r.cmp.totalChips.exp}</td><td>{r.cmp.totalChips.act}</td></tr>}
                                    {r.cmp.totalValue && <tr className={r.cmp.totalValue.ok ? 'rv-okrow' : 'rv-badrow'}><td>Total value</td><td>{r.cmp.totalValue.exp.toLocaleString()}</td><td>{r.cmp.totalValue.act.toLocaleString()}</td></tr>}
                                    {r.cmp.denoms.map((d) => <tr key={d.value} className={d.ok ? 'rv-okrow' : 'rv-badrow'}><td>{d.value.toLocaleString()}</td><td>{d.exp}</td><td>{d.act}</td></tr>)}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                );
            })}
            {!cases.length && <div className="rv-dim" style={{ padding: 16 }}>No test cases yet. Create one, or use “Save as test case” on a confirmed snapshot.</div>}

            {showForm && <TestCaseForm api={api} events={events} onClose={() => setShowForm(false)} onSaved={load} />}
            {viewer && (
                <div className="rv-overlay" onClick={() => setViewer(null)}>
                    <div className="rv-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="rv-modalhead"><span>{viewer.tc.label || viewer.tc.eventName || 'Test case'}</span><button className="rv-x" onClick={() => setViewer(null)}>✕</button></div>
                        <div className="rv-modalbody">
                            <div className="rv-imgcol"><BoxOverlay photoUrl={viewer.tc.imageUrl} result={viewer.raw} /></div>
                            <div className="rv-info"><div className="rv-dim" style={{ fontSize: 12 }}>{viewer.raw.count} chips · total {fmt(viewer.raw.total)}</div><Denoms result={viewer.raw} /></div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function TestCaseForm({ api, events, onClose, onSaved }: { api: Api; events: EventOpt[]; onClose: () => void; onSaved: () => void; }) {
    const [eventId, setEventId] = useState(events[0]?.id ?? '');
    const [file, setFile] = useState<File | null>(null);
    const [label, setLabel] = useState('');
    const [totalChips, setTotalChips] = useState('');
    const [totalValue, setTotalValue] = useState('');
    const [denoms, setDenoms] = useState<{ value: string; count: string }[]>([{ value: '', count: '' }]);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    const setDenom = (i: number, k: 'value' | 'count', v: string) => setDenoms((p) => p.map((d, j) => (j === i ? { ...d, [k]: v } : d)));

    async function save() {
        if (!file || !eventId) { setErr('Pick an event and image.'); return; }
        setBusy(true); setErr(null);
        try {
            const fd = new FormData(); fd.append('file', file);
            const up = await api('/api/review/test-upload', { method: 'POST', body: fd });
            const upd = await up.json(); if (!up.ok) throw new Error(upd.error || 'upload failed');
            const expected: any = {};
            if (totalChips !== '') expected.totalChips = Number(totalChips);
            if (totalValue !== '') expected.totalValue = Number(totalValue);
            const dl = denoms.filter((d) => d.value !== '' && d.count !== '').map((d) => ({ value: Number(d.value), count: Number(d.count) }));
            if (dl.length) expected.denoms = dl;
            const res = await api('/api/review/test-cases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventId, imageUrl: upd.imageUrl, label: label || null, expected }) });
            const d = await res.json(); if (!res.ok) throw new Error(d.error || 'save failed');
            onSaved(); onClose();
        } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
    }

    return (
        <div className="rv-overlay" onClick={onClose}>
            <div className="rv-modal sm" onClick={(e) => e.stopPropagation()}>
                <div className="rv-modalhead"><span>New test case</span><button className="rv-x" onClick={onClose}>✕</button></div>
                <div className="rv-formbody">
                    <div className="rv-formrow"><label className="rv-dim">Event (references)</label>
                        <select className="rv-input" value={eventId} onChange={(e) => setEventId(e.target.value)}>{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
                    </div>
                    <div className="rv-formrow"><label className="rv-dim">Image</label><input className="rv-input" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
                    <div className="rv-formrow"><label className="rv-dim">Label (optional)</label><input className="rv-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Aria 3 stacks" /></div>
                    <div className="rv-formgrid">
                        <div className="rv-formrow" style={{ flex: 1 }}><label className="rv-dim">Expected total chips</label><input className="rv-input" type="number" value={totalChips} onChange={(e) => setTotalChips(e.target.value)} /></div>
                        <div className="rv-formrow" style={{ flex: 1 }}><label className="rv-dim">Expected total value</label><input className="rv-input" type="number" value={totalValue} onChange={(e) => setTotalValue(e.target.value)} /></div>
                    </div>
                    <div className="rv-formrow">
                        <label className="rv-dim">Expected per denomination</label>
                        {denoms.map((d, i) => (
                            <div key={i} className="rv-denrow">
                                <input className="rv-input" type="number" placeholder="denom" value={d.value} onChange={(e) => setDenom(i, 'value', e.target.value)} />
                                <input className="rv-input" type="number" placeholder="count" value={d.count} onChange={(e) => setDenom(i, 'count', e.target.value)} />
                                <button className="rv-btn" onClick={() => setDenoms((p) => p.filter((_, j) => j !== i))}>✕</button>
                            </div>
                        ))}
                        <button className="rv-btn" onClick={() => setDenoms((p) => [...p, { value: '', count: '' }])}>+ denom</button>
                    </div>
                    {err && <div className="rv-err">{err}</div>}
                    <button className="rv-btn rv-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save test case'}</button>
                </div>
            </div>
        </div>
    );
}

const CSS = `
.rv-root{min-height:100vh;background:${BG};color:${TEXT};font-family:-apple-system,system-ui,sans-serif;padding:16px}
.rv-gate{min-height:100vh;background:${BG};display:flex;align-items:center;justify-content:center}
.rv-card{background:${SURFACE};border:1px solid ${BORDER};border-radius:14px;padding:24px;display:flex;flex-direction:column}
.rv-h1{font-size:18px;font-weight:800;margin:0;color:${TEXT}}
.rv-input{background:${BG};border:1px solid ${BORDER};border-radius:8px;padding:10px 12px;color:${TEXT};font-size:14px;width:100%}
.rv-bar{display:flex;align-items:center;gap:10px;margin-bottom:16px;flex-wrap:wrap}
.rv-seg{display:flex;gap:4px;background:${SURFACE};border:1px solid ${BORDER};border-radius:9px;padding:3px}
.rv-segbtn{background:none;border:none;color:${DIM};border-radius:7px;padding:5px 12px;font-size:13px;font-weight:600;cursor:pointer}
.rv-segbtn.on{background:${ACCENT};color:${BG}}
.rv-tabs{display:flex;gap:6px;margin-left:auto}
.rv-tab{background:${SURFACE};border:1px solid ${BORDER};color:${DIM};border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer}
.rv-tab.on{color:${BG};background:${ACCENT};border-color:${ACCENT};font-weight:700}
.rv-btn{background:${SURFACE};border:1px solid ${BORDER};color:${TEXT};border-radius:8px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer}
.rv-btn:disabled{opacity:.5;cursor:default}
.rv-primary{background:${ACCENT};color:${BG};border-color:${ACCENT};font-weight:700}
.rv-link{background:none;border:none;color:${DIM};font-size:12px;cursor:pointer;text-decoration:underline;padding:0}
.rv-err{background:#ff6b6b22;border:1px solid #ff6b6b55;color:${RED};padding:10px;border-radius:8px;margin-bottom:12px;font-size:13px}
.rv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
.rv-tile{background:${SURFACE};border:1px solid ${BORDER};border-radius:12px;overflow:hidden}
.rv-tile:hover{border-color:${ACCENT}66}
.rv-thumbwrap{position:relative;aspect-ratio:1;background:#000;cursor:pointer}
.rv-thumb{width:100%;height:100%;object-fit:cover;display:block}
.rv-noimg{display:flex;align-items:center;justify-content:center;color:${DIM};font-size:12px}
.rv-badge{position:absolute;top:8px;left:8px;font-size:11px;font-weight:700;padding:3px 7px;border-radius:6px;background:#000a;color:#fff}
.rv-correct{color:${GOOD}}.rv-off{color:${RED}}.rv-manual{color:${DIM}}
.rv-sent{left:auto;right:8px;background:${ACCENT};color:${BG}}
.rv-meta{padding:10px}
.rv-row{display:flex;justify-content:space-between;font-size:13px;font-weight:600;gap:8px;cursor:pointer}
.rv-totals{display:flex;justify-content:space-between;align-items:center;font-size:13px;margin-top:4px}
.rv-dim{color:${DIM}}
.rv-more{display:flex;justify-content:center;padding:20px}
.rv-overlay{position:fixed;inset:0;background:#000c;display:flex;align-items:center;justify-content:center;padding:16px;z-index:50}
.rv-modal{background:${SURFACE};border:1px solid ${BORDER};border-radius:16px;width:96vw;max-width:1600px;height:94vh;display:flex;flex-direction:column;overflow:hidden}
.rv-modal.sm{width:auto;max-width:540px;height:auto;max-height:90vh}
.rv-modalhead{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid ${BORDER};font-size:13px;color:${DIM};flex:none}
.rv-x{background:none;border:none;color:${TEXT};font-size:16px;cursor:pointer}
.rv-modalbody{display:grid;grid-template-columns:1fr 360px;gap:18px;padding:18px;flex:1;min-height:0}
.rv-formbody{padding:18px;display:flex;flex-direction:column;gap:14px;overflow:auto}
.rv-imgcol{display:flex;min-width:0;min-height:0}
.rv-viewport{position:relative;flex:1;min-width:0;min-height:0;background:#000;border-radius:10px;overflow:hidden;user-select:none;touch-action:none}
.rv-vpempty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
.rv-zlayer{position:absolute;top:0;left:0;will-change:transform}
.rv-box{position:absolute;border:1.5px solid #fff;border-radius:3px;box-sizing:border-box;pointer-events:none;transition:opacity .12s}
.rv-toolbar{position:absolute;left:12px;bottom:12px;display:flex;align-items:center;gap:6px;background:#000b;border:1px solid ${BORDER};border-radius:10px;padding:6px;backdrop-filter:blur(8px)}
.rv-tbtn{width:30px;height:30px;display:flex;align-items:center;justify-content:center;background:${SURFACE};border:1px solid ${BORDER};color:${TEXT};border-radius:7px;font-size:15px;font-weight:700;cursor:pointer;line-height:1}
.rv-tbtn:hover{border-color:${ACCENT}66}
.rv-tbtn.on{background:${ACCENT};color:${BG};border-color:${ACCENT}}
.rv-tpct{color:${DIM};font-size:12px;padding:0 8px;min-width:46px;text-align:center}
.rv-info{display:flex;flex-direction:column;gap:14px;overflow:auto}
.rv-formrow{display:flex;flex-direction:column;gap:6px;font-size:12px}
.rv-formgrid{display:flex;gap:10px}
.rv-denrow{display:flex;gap:6px;align-items:center}
.rv-denrow .rv-input{padding:6px 8px}
.rv-accuracy{display:flex;gap:14px}
.rv-accuracy>div{display:flex;flex-direction:column;font-size:12px}.rv-accuracy b{font-size:18px}
.rv-table{width:100%;border-collapse:collapse;font-size:13px}
.rv-table th{text-align:left;color:${DIM};font-weight:600;padding:6px;border-bottom:1px solid ${BORDER}}
.rv-table td{padding:6px;border-bottom:1px solid ${BORDER}22}
.rv-dot{display:inline-block;width:10px;height:10px;border-radius:5px;margin-right:6px;vertical-align:middle}
.rv-diff{color:${AMBER}}
.rv-actions{display:flex;gap:8px}.rv-actions .rv-btn{flex:1}
.rv-tests{display:flex;flex-direction:column;gap:12px}
.rv-testshead{display:flex;align-items:center;gap:10px}
.rv-tc{display:flex;gap:14px;background:${SURFACE};border:1px solid ${BORDER};border-radius:12px;padding:12px}
.rv-clips{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.rv-clip{display:flex;flex-direction:column;gap:6px;background:${SURFACE};border:1px solid ${BORDER};border-radius:12px;padding:10px}
.rv-clipvid{width:100%;aspect-ratio:9/16;background:#000;border-radius:8px;object-fit:contain}
.rv-clip .rv-btn{text-align:center;text-decoration:none}
.rv-tcimg{width:120px;height:120px;object-fit:cover;border-radius:8px;background:#000;cursor:pointer;flex:none}
.rv-tcbody{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}
.rv-tchead{display:flex;justify-content:space-between;align-items:center;gap:8px}
.rv-tchead b{font-size:14px}
.rv-tcactions{display:flex;gap:6px}
.rv-pass{color:${GOOD}}.rv-fail{color:${RED}}
.rv-okrow td{color:${GOOD}}.rv-badrow td{color:${RED}}
@media(max-width:720px){.rv-modalbody{grid-template-columns:1fr;grid-template-rows:60vh auto;overflow:auto}.rv-tc{flex-direction:column}.rv-tcimg{width:100%;height:160px}}
`;