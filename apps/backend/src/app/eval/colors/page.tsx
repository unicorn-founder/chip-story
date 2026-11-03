'use client';
//
// /eval/colors — review and correct the registered chip colours.
//
// WHY A PAGE. Correcting a colour name is a judgement call on a photograph: is
// this chip the one a person would call red, or is the one beside it? No script
// can answer that, and the two attempts to automate it both produced changes that
// needed human review anyway. So the photo, the registered name and the failure
// reason go side by side, and the edit is one keystroke away.
//
// WHY IT MATTERS. `snapByColorName` accepts the label model's read colour name
// only when it identifies exactly ONE denomination in the event. On the first
// clean-gateway run that tier scored 91.1% against colour matching's 64.6%, and
// colour matching no longer sets a value at all — so a chip whose name cannot
// match has no usable prior left. 39 chips currently share a name with another
// denomination and are worth nothing as they stand.
//
// The hex swatch is shown next to the photo on purpose. `event_chips.color` is
// sampled from the reference photo's pixels under table lighting and is often
// plainly wrong — a light blue chip under a warm lamp samples as #f3c17d. Seeing
// the two disagree is the point; it is why names beat matching by 27 points.

import React, { useCallback, useEffect, useMemo, useState } from 'react';

const ACCENT = '#D4E815', BG = '#111412', SURFACE = '#1c1f1c', BORDER = '#2a2e2a';
const TEXT = '#eef0ee', DIM = '#8a918a', RED = '#ff6b6b', AMBER = '#E8B84E', GOOD = '#4ade80';

/** Same storage slot the /eval page uses, so one key entry serves both. */
const KEY_STORAGE = 'eval:key';

interface Chip {
    id: string;
    value: number;
    color: string | null;
    colorName: string | null;
    photoUrl: string | null;
    collides: boolean;
    unmatchable: boolean;
    blank: boolean;
}
interface EventGroup { eventId: string; eventName: string | null; chips: Chip[] }

type Filter = 'all' | 'collides' | 'unmatchable' | 'noPhoto';

const fmt = (v: number) => v.toLocaleString('en-US');

export default function ChipColorsPage() {
    const [key, setKeyState] = useState<string | null>(null);
    const [events, setEvents] = useState<EventGroup[]>([]);
    const [vocabulary, setVocabulary] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>('collides');
    const [draft, setDraft] = useState<Record<string, { colorName: string; color: string }>>({});
    const [saving, setSaving] = useState<Record<string, boolean>>({});
    const [note, setNote] = useState<Record<string, { kind: 'ok' | 'warn' | 'err'; text: string }>>({});

    useEffect(() => { setKeyState(localStorage.getItem(KEY_STORAGE)); }, []);

    const api = useCallback(
        (path: string, init?: RequestInit) =>
            fetch(path, {
                ...init,
                headers: {
                    'x-eval-key': key ?? '',
                    ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
                    ...(init?.headers || {}),
                },
            }),
        [key]
    );

    const load = useCallback(async () => {
        if (!key) return;
        setLoading(true);
        setError(null);
        try {
            const res = await api('/api/eval/chip-colors');
            const body = await res.json();
            if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
            setEvents(body.events ?? []);
            setVocabulary(body.vocabulary ?? []);
            // Drafts start from what is stored, so an untouched field saves as-is.
            const d: Record<string, { colorName: string; color: string }> = {};
            for (const ev of body.events ?? []) {
                for (const c of ev.chips) d[c.id] = { colorName: c.colorName ?? '', color: c.color ?? '' };
            }
            setDraft(d);
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setLoading(false);
        }
    }, [api, key]);

    useEffect(() => { void load(); }, [load]);

    const save = useCallback(
        async (chip: Chip) => {
            const d = draft[chip.id];
            if (!d) return;
            setSaving((s) => ({ ...s, [chip.id]: true }));
            setNote((n) => { const c = { ...n }; delete c[chip.id]; return c; });
            try {
                const res = await api('/api/eval/chip-colors', {
                    method: 'PATCH',
                    body: JSON.stringify({ id: chip.id, colorName: d.colorName, color: d.color || null }),
                });
                const body = await res.json();
                if (!res.ok) {
                    setNote((n) => ({ ...n, [chip.id]: { kind: 'err', text: body.error ?? `HTTP ${res.status}` } }));
                    return;
                }
                setNote((n) => ({
                    ...n,
                    [chip.id]: body.warnings?.length
                        ? { kind: 'warn', text: body.warnings.join(' ') }
                        : { kind: 'ok', text: 'Saved.' },
                }));
                // Reload so the collision flags recompute across the whole event —
                // a rename can fix or create one on a sibling, not just here.
                await load();
            } catch (e) {
                setNote((n) => ({ ...n, [chip.id]: { kind: 'err', text: (e as Error).message } }));
            } finally {
                setSaving((s) => ({ ...s, [chip.id]: false }));
            }
        },
        [api, draft, load]
    );

    const counts = useMemo(() => {
        const all = events.flatMap((e) => e.chips);
        return {
            all: all.length,
            collides: all.filter((c) => c.collides).length,
            unmatchable: all.filter((c) => c.unmatchable || c.blank).length,
            noPhoto: all.filter((c) => !c.photoUrl).length,
        };
    }, [events]);

    const shown = useMemo(() => {
        const keep = (c: Chip) =>
            filter === 'all' ? true
            : filter === 'collides' ? c.collides
            : filter === 'unmatchable' ? c.unmatchable || c.blank
            : !c.photoUrl;
        return events
            .map((e) => ({ ...e, chips: e.chips.filter(keep) }))
            .filter((e) => e.chips.length > 0);
    }, [events, filter]);

    if (!key) {
        return (
            <main style={{ background: BG, color: TEXT, minHeight: '100vh', padding: 32, fontFamily: 'ui-sans-serif, system-ui' }}>
                <h1 style={{ fontSize: 18 }}>Chip colours</h1>
                <p style={{ color: DIM }}>Enter the eval key. It is stored locally and shared with /eval.</p>
                <input
                    type="password"
                    placeholder="eval key"
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            const v = (e.target as HTMLInputElement).value;
                            localStorage.setItem(KEY_STORAGE, v);
                            setKeyState(v);
                        }
                    }}
                    style={{ background: SURFACE, color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 6, padding: '8px 12px', width: 320 }}
                />
            </main>
        );
    }

    return (
        <main style={{ background: BG, color: TEXT, minHeight: '100vh', padding: 24, fontFamily: 'ui-sans-serif, system-ui' }}>
            <h1 style={{ fontSize: 18, margin: '0 0 4px' }}>Chip colours</h1>
            <p style={{ color: DIM, margin: '0 0 6px', maxWidth: 760, fontSize: 13 }}>
                A name is only usable when the label model would say it AND it points at exactly one
                denomination in its event. Colour matching no longer sets a value, so a chip whose name
                cannot match has no prior left at all.
            </p>
            <p style={{ color: DIM, margin: '0 0 16px', maxWidth: 760, fontSize: 12 }}>
                Expect the hex swatch to disagree with the photo — it is sampled from the photo&apos;s pixels
                under table lighting. Judge the chip, not the swatch.
            </p>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18, alignItems: 'center' }}>
                {([
                    ['collides', `Collision ${counts.collides}`],
                    ['unmatchable', `Unmatchable ${counts.unmatchable}`],
                    ['noPhoto', `No photo ${counts.noPhoto}`],
                    ['all', `All ${counts.all}`],
                ] as [Filter, string][]).map(([f, label]) => (
                    <button
                        key={f}
                        onClick={() => setFilter(f)}
                        style={{
                            font: 'inherit', fontSize: 13, padding: '6px 13px', borderRadius: 999, cursor: 'pointer',
                            background: filter === f ? ACCENT : SURFACE,
                            color: filter === f ? '#111' : TEXT,
                            border: `1px solid ${filter === f ? ACCENT : BORDER}`,
                        }}
                    >{label}</button>
                ))}
                <button
                    onClick={() => void load()}
                    style={{ font: 'inherit', fontSize: 13, padding: '6px 13px', borderRadius: 999, cursor: 'pointer', background: SURFACE, color: DIM, border: `1px solid ${BORDER}` }}
                >{loading ? 'Loading…' : 'Reload'}</button>
                <span style={{ color: DIM, fontSize: 12, marginLeft: 4 }}>
                    vocabulary: {vocabulary.join(', ')}
                </span>
            </div>

            {error && <p style={{ color: RED }}>{error}</p>}

            {shown.map((ev) => (
                <section key={ev.eventId} style={{ marginBottom: 26 }}>
                    <h2 style={{ fontSize: 14, margin: '0 0 10px', color: TEXT }}>
                        {ev.eventName ?? ev.eventId.slice(0, 8)}
                        <span style={{ color: DIM, fontWeight: 400, marginLeft: 8, fontSize: 12 }}>
                            {ev.chips.length} chip{ev.chips.length === 1 ? '' : 's'}
                        </span>
                    </h2>
                    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))' }}>
                        {ev.chips.map((c) => {
                            const d = draft[c.id] ?? { colorName: '', color: '' };
                            const n = note[c.id];
                            const dirty = (c.colorName ?? '') !== d.colorName || (c.color ?? '') !== d.color;
                            return (
                                <div key={c.id} style={{
                                    background: SURFACE, border: `1px solid ${c.collides ? RED : BORDER}`,
                                    borderRadius: 10, overflow: 'hidden', display: 'flex', flexDirection: 'column',
                                }}>
                                    {c.photoUrl
                                        ? <img src={c.photoUrl} alt={`reference for ${fmt(c.value)}`} loading="lazy"
                                               style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block' }} />
                                        : <div style={{ aspectRatio: '4 / 3', display: 'grid', placeItems: 'center', color: DIM, fontSize: 12 }}>
                                              no reference photo
                                          </div>}
                                    <div style={{ padding: '10px 12px 12px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                            <strong style={{ fontSize: 16 }}>{fmt(c.value)}</strong>
                                            <span style={{ display: 'flex', gap: 5 }}>
                                                {c.collides && <Tag color={RED}>collision</Tag>}
                                                {c.unmatchable && <Tag color={AMBER}>unmatchable</Tag>}
                                                {c.blank && <Tag color={AMBER}>blank</Tag>}
                                            </span>
                                        </div>

                                        <label style={{ display: 'block', color: DIM, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em', margin: '10px 0 3px' }}>
                                            colour name
                                        </label>
                                        <input
                                            list="chip-vocab"
                                            value={d.colorName}
                                            onChange={(e) => setDraft((s) => ({ ...s, [c.id]: { ...d, colorName: e.target.value } }))}
                                            onKeyDown={(e) => { if (e.key === 'Enter') void save(c); }}
                                            style={{ width: '100%', background: BG, color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 6, padding: '6px 9px', font: 'inherit', fontSize: 13 }}
                                        />

                                        <label style={{ display: 'block', color: DIM, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em', margin: '10px 0 3px' }}>
                                            hex <span style={{ textTransform: 'none', letterSpacing: 0 }}>(colour-match only, advisory)</span>
                                        </label>
                                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                            <input
                                                value={d.color}
                                                placeholder="#rrggbb"
                                                onChange={(e) => setDraft((s) => ({ ...s, [c.id]: { ...d, color: e.target.value } }))}
                                                onKeyDown={(e) => { if (e.key === 'Enter') void save(c); }}
                                                style={{ flex: 1, background: BG, color: TEXT, border: `1px solid ${BORDER}`, borderRadius: 6, padding: '6px 9px', font: 'ui-monospace, monospace', fontSize: 12 }}
                                            />
                                            <span style={{
                                                width: 26, height: 26, borderRadius: 5, flex: 'none',
                                                border: `1px solid ${BORDER}`,
                                                background: /^#[0-9a-fA-F]{6}$/.test(d.color) ? d.color : 'transparent',
                                            }} />
                                        </div>

                                        <button
                                            onClick={() => void save(c)}
                                            disabled={!dirty || saving[c.id]}
                                            style={{
                                                marginTop: 10, width: '100%', font: 'inherit', fontSize: 13,
                                                padding: '7px 0', borderRadius: 6, cursor: dirty ? 'pointer' : 'default',
                                                background: dirty ? ACCENT : SURFACE, color: dirty ? '#111' : DIM,
                                                border: `1px solid ${dirty ? ACCENT : BORDER}`,
                                            }}
                                        >{saving[c.id] ? 'Saving…' : dirty ? 'Save' : 'No change'}</button>

                                        {n && (
                                            <p style={{
                                                margin: '8px 0 0', fontSize: 12,
                                                color: n.kind === 'err' ? RED : n.kind === 'warn' ? AMBER : GOOD,
                                            }}>{n.text}</p>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>
            ))}

            {!loading && shown.length === 0 && (
                <p style={{ color: DIM }}>Nothing matches this filter.</p>
            )}

            <datalist id="chip-vocab">
                {vocabulary.map((v) => <option key={v} value={v} />)}
            </datalist>
        </main>
    );
}

function Tag({ color, children }: { color: string; children: React.ReactNode }) {
    return (
        <span style={{
            fontSize: 10, padding: '2px 7px', borderRadius: 999, textTransform: 'uppercase',
            letterSpacing: '.04em', color, border: `1px solid ${color}55`, background: `${color}18`,
        }}>{children}</span>
    );
}
