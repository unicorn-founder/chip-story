// components/timeline/build.ts
//
// One event's timeline, newest first: stack updates (with the blinds going up
// between them), photos and notes (services/moments.ts), hand reels filmed at
// it (lib/hand/store.ts), table replays told from it (lib/replay/store.ts),
// and where it started and finished. Live and Event detail render it with
// components/timeline/timeline.tsx.

import type { EventWithSnapshots, Snapshot } from '@/services/events';
import type { Moment } from '@/services/moments';
import { layersOf, type HandDraft } from '@/lib/hand/store';
import type { ReplayReel } from '@/lib/replay/store';
import type { CardCode } from '@/lib/hand/cards';
import { t } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';

export type TimelineEntry =
    | { kind: 'stack'; id: string; at: number; snap: Snapshot; delta: number | null }
    | { kind: 'blinds'; id: string; at: number; bigBlind: number }
    | { kind: 'photo'; id: string; at: number; moment: Moment }
    | { kind: 'note'; id: string; at: number; moment: Moment }
    | { kind: 'reel'; id: string; at: number; draft: HandDraft }
    | { kind: 'replay'; id: string; at: number; replay: ReplayReel }
    | { kind: 'start'; id: string; at: number; stack: number | null }
    | { kind: 'finish'; id: string; at: number };

export type TimelineFilter = 'all' | 'stacks' | 'photos' | 'reels' | 'notes';

export const TIMELINE_FILTERS: { key: TimelineFilter; label: string }[] = [
    { key: 'all', get label() { return t.chips.timeline.filters.all; } },
    { key: 'stacks', get label() { return t.chips.timeline.filters.stacks; } },
    { key: 'photos', get label() { return t.chips.timeline.filters.photos; } },
    { key: 'reels', get label() { return t.chips.timeline.filters.reels; } },
    { key: 'notes', get label() { return t.chips.timeline.filters.notes; } },
];

const ms = (iso: string) => new Date(iso).getTime();

/** The newest photo on an event's timeline, a moment or a scan: its cover on Events and Event detail. */
export function eventCover(e: EventWithSnapshots, moments: Moment[]): string | null {
    const shots = [
        ...moments.filter((m) => m.event_id === e.id && m.photo_url).map((m) => ({ at: ms(m.created_at), uri: m.photo_url! })),
        ...e.stack_snapshots.filter((x) => x.photo_url).map((x) => ({ at: ms(x.created_at), uri: x.photo_url! })),
    ].sort((a, b) => b.at - a.at);
    return shots[0]?.uri ?? null;
}

const MATCH_SLACK_MS = 6 * 3_600_000;

/**
 * Hand reels filmed at this event: linked by id, or — for drafts made before the
 * link existed — by name, if filmed while the event ran. Names repeat (a weekly
 * game), so a name alone would pull last week's hands in.
 */
export function draftsForEvent(drafts: HandDraft[], event: EventWithSnapshots): HandDraft[] {
    const from = Math.min(ms(event.created_at), ...event.stack_snapshots.map((s) => ms(s.created_at))) - MATCH_SLACK_MS;
    const to = (event.finished_at ? ms(event.finished_at) : Date.now()) + MATCH_SLACK_MS;
    return drafts.filter((d) => {
        if (d.event?.id) return d.event.id === event.id;
        const at = reelTime(d);
        return d.event?.name === event.name && at >= from && at <= to;
    });
}

export function reelTime(d: HandDraft): number {
    return d.clip.createdAt ?? d.updatedAt ?? 0;
}

export function buildTimeline(event: EventWithSnapshots, moments: Moment[], drafts: HandDraft[], replays: ReplayReel[] = []): TimelineEntry[] {
    const out: TimelineEntry[] = [];
    const snaps = event.stack_snapshots;
    let bb: number | null = null;
    snaps.forEach((snap, i) => {
        const at = ms(snap.created_at);
        if (snap.big_blind && bb && snap.big_blind !== bb) {
            // Just before the stack that first showed them.
            out.push({ kind: 'blinds', id: `blinds-${snap.id}`, at: at - 1, bigBlind: snap.big_blind });
        }
        if (snap.big_blind) bb = snap.big_blind;
        out.push({ kind: 'stack', id: snap.id, at, snap, delta: i > 0 ? snap.total_value - snaps[i - 1].total_value : null });
    });
    for (const m of moments) {
        if (m.event_id !== event.id) continue;
        out.push(m.kind === 'photo'
            ? { kind: 'photo', id: m.id, at: ms(m.created_at), moment: m }
            : { kind: 'note', id: m.id, at: ms(m.created_at), moment: m });
    }
    for (const d of draftsForEvent(drafts, event)) out.push({ kind: 'reel', id: d.id, at: reelTime(d), draft: d });
    for (const r of replays) if (r.eventId === event.id) out.push({ kind: 'replay', id: r.id, at: r.createdAt, replay: r });
    // The start mark, unless the first stack update already says the same thing.
    if (snaps[0]?.total_value !== event.starting_stack) {
        const firstAt = Math.min(ms(event.created_at), ...out.map((e) => e.at));
        out.push({ kind: 'start', id: 'start', at: firstAt - 2, stack: event.starting_stack });
    }
    if (event.finished_at) out.push({ kind: 'finish', id: 'finish', at: Math.max(ms(event.finished_at), ...out.map((e) => e.at + 1)) });
    return out.sort((a, b) => b.at - a.at);
}

export function filterTimeline(entries: TimelineEntry[], f: TimelineFilter): TimelineEntry[] {
    switch (f) {
        case 'all': return entries;
        case 'stacks': return entries.filter((e) => e.kind === 'stack' || e.kind === 'blinds' || e.kind === 'start' || e.kind === 'finish');
        case 'photos': return entries.filter((e) => e.kind === 'photo' || (e.kind === 'stack' && !!e.snap.photo_url));
        case 'reels': return entries.filter((e) => e.kind === 'reel' || e.kind === 'replay');
        case 'notes': return entries.filter((e) => e.kind === 'note' || (e.kind === 'stack' && !!e.snap.notes));
    }
}

/** How many of each kind, for the segment count and the summary strip on Stats. */
export function timelineCounts(entries: TimelineEntry[]) {
    const n = (k: TimelineEntry['kind']) => entries.filter((e) => e.kind === k).length;
    return { stacks: n('stack'), photos: n('photo'), reels: n('reel'), notes: n('note'), all: entries.filter((e) => e.kind !== 'start').length };
}

export interface ReelSummary {
    me: [CardCode | null, CardCode | null] | null;
    them: [CardCode | null, CardCode | null] | null;
    title: string;
    /** Your share at the street the clip starts on, and theirs, in whole percent. */
    equity: [number, number] | null;
    outcome: 'won' | 'lost' | 'split' | null;
    reading: boolean;
    failed: boolean;
}

/**
 * What a reel's timeline card shows: the hands from the draft, the equity and
 * result from the read. The read's numbers are the server's; working preflop
 * equity out here enumerates every board and would stall the screen.
 */
export function reelSummary(d: HandDraft): ReelSummary {
    const me = d.players.find((p) => p.me) ?? null;
    const them = d.players.find((p) => !p.me && !p.unknown) ?? null;
    const hook = layersOf(d).find((l) => l.kind === 'text');
    const step = d.read.step;
    const eq = d.read.result?.equity ?? null;
    // Seat 0, "me", is the reader's near hand.
    const street = eq?.streets.find((s) => s.street === (d.clipStartsOnFlop ? 'flop' : 'preflop')) ?? eq?.streets[0];
    const equity: ReelSummary['equity'] = street ? [Math.round(street.near), Math.round(street.far)] : null;
    const outcome: ReelSummary['outcome'] = !eq ? null : eq.winner === 'near' ? 'won' : eq.winner === 'far' ? 'lost' : 'split';
    return {
        me: me?.cards ?? null,
        them: them?.cards ?? null,
        title: hook?.kind === 'text' && hook.text.trim() ? hook.text : d.kind === 'allin' ? poker.allIn : t.chips.timeline.hand,
        equity,
        outcome,
        reading: step !== 'done' && step !== 'error',
        failed: step === 'error',
    };
}
