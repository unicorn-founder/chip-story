// src/lib/events.ts
//
// Events, their stacks and the numbers derived from them. Ported from the
// mobile app's apps/mobile/services/events.ts, which is the source of truth:
// the same tables, columns and rules (what counts as live, how lifetime net and
// ROI are summed), so a player sees the same numbers on the phone and here.
//
// Reads take the caller's server client, which carries the user's session;
// RLS scopes every row to its owner. Writes live in app/(app)/actions.ts.

import type { SupabaseClient } from '@supabase/supabase-js';

export type GameType = 'tournament' | 'cash' | 'home';
export type EventResult = 'busted' | 'cashed' | 'won';

export const GAME_LABEL: Record<GameType, string> = { tournament: 'Tournament', cash: 'Cash game', home: 'Home game' };
export const RESULT_LABEL: Record<EventResult, string> = { busted: 'Busted', cashed: 'Cashed', won: 'Won' };

export interface Snapshot {
    id: string;
    event_id: string;
    total_value: number;
    big_blind: number | null;
    players_remaining: number | null;
    total_players: number | null;
    notes: string | null;
    photo_url: string | null;
    source: 'scan' | 'typed' | null;
    created_at: string;
}

export interface EventRow {
    id: string;
    name: string;
    location: string | null;
    date: string | null;
    buy_in: number | null;
    starting_stack: number | null;
    currency: string;
    created_at: string;
    game_type: GameType;
    field_size: number | null;
    result: EventResult | null;
    finish_place: number | null;
    payout: number | null;
    finished_at: string | null;
}

export interface EventWithSnapshots extends EventRow {
    stack_snapshots: Snapshot[];
}

const EVENT_COLUMNS = 'id, name, location, date, buy_in, starting_stack, currency, created_at, game_type, field_size, result, finish_place, payout, finished_at';
const SNAPSHOT_COLUMNS = 'id, event_id, total_value, big_blind, players_remaining, total_players, notes, photo_url, source, created_at';

/** All of the user's events, newest first, each with its snapshots oldest → newest. */
export async function fetchEventsWithSnapshots(supabase: SupabaseClient): Promise<EventWithSnapshots[]> {
    const { data, error } = await supabase
        .from('events')
        .select(`${EVENT_COLUMNS}, stack_snapshots(${SNAPSHOT_COLUMNS})`)
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .order('created_at', { referencedTable: 'stack_snapshots', ascending: true });
    if (error) throw error;
    return (data ?? []) as unknown as EventWithSnapshots[];
}

export async function fetchEvent(supabase: SupabaseClient, id: string): Promise<EventWithSnapshots | null> {
    const { data, error } = await supabase
        .from('events')
        .select(`${EVENT_COLUMNS}, stack_snapshots(${SNAPSHOT_COLUMNS})`)
        .eq('id', id)
        .order('created_at', { referencedTable: 'stack_snapshots', ascending: true })
        .maybeSingle();
    if (error) throw error;
    return data as unknown as EventWithSnapshots | null;
}

/** An unfinished event counts as live while it has had activity in the last 48 hours. */
const LIVE_WINDOW_MS = 48 * 3_600_000;

export function lastActivity(e: EventWithSnapshots): number {
    const last = e.stack_snapshots[e.stack_snapshots.length - 1];
    return new Date(last?.created_at ?? e.created_at).getTime();
}

export function isLive(e: EventWithSnapshots, now = Date.now()): boolean {
    return !e.result && now - lastActivity(e) < LIVE_WINDOW_MS;
}

/** The event Live shows: the most recently active unfinished one, if any is live. */
export function pickLiveEvent(events: EventWithSnapshots[]): EventWithSnapshots | null {
    const live = events.filter((e) => isLive(e)).sort((a, b) => lastActivity(b) - lastActivity(a));
    return live[0] ?? null;
}

export function latestSnapshot(e: EventWithSnapshots): Snapshot | null {
    return e.stack_snapshots[e.stack_snapshots.length - 1] ?? null;
}

/** Net result in the event's currency; null while it is still running or the buy-in is unknown. */
export function netResult(e: EventRow): number | null {
    if (!e.result || e.buy_in == null) return null;
    return (e.payout ?? 0) - e.buy_in;
}

/** The numbers under an event's stack: big blinds, average stack, the field. */
export function stackStats(e: EventWithSnapshots) {
    const snaps = e.stack_snapshots;
    const last = snaps[snaps.length - 1] ?? null;
    const prev = snaps[snaps.length - 2] ?? null;
    const stack = last?.total_value ?? e.starting_stack ?? 0;
    const players = last?.players_remaining ?? null;
    const field = last?.total_players ?? e.field_size ?? null;
    return {
        last,
        prev,
        stack,
        bigBlind: last?.big_blind ?? null,
        players,
        field,
        avg: players && field && e.starting_stack ? (field * e.starting_stack) / players : null,
        delta: last && prev ? last.total_value - prev.total_value : null,
        /** For the chart: the starting stack, then every logged stack. */
        series: [e.starting_stack ?? snaps[0]?.total_value ?? 0, ...snaps.map((x) => x.total_value)],
    };
}

export interface LifetimeStats {
    events: number;
    finished: number;
    cashes: number;
    buyIns: number;
    net: number;
    roi: number | null;
    currency: string;
    /** Net per finished event, oldest → newest. */
    perEvent: number[];
    bestStack: number;
}

/**
 * Lifetime numbers across finished events. Mixed currencies are not converted:
 * the totals use the most common currency and skip events in others.
 */
export function lifetimeStats(events: EventWithSnapshots[]): LifetimeStats {
    const counts = new Map<string, number>();
    for (const e of events) counts.set(e.currency, (counts.get(e.currency) ?? 0) + 1);
    const currency = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'USD';
    const finished = events
        .filter((e) => e.result && e.currency === currency && e.buy_in != null)
        .sort((a, b) => new Date(a.finished_at ?? a.created_at).getTime() - new Date(b.finished_at ?? b.created_at).getTime());
    const buyIns = finished.reduce((s, e) => s + (e.buy_in ?? 0), 0);
    const net = finished.reduce((s, e) => s + (netResult(e) ?? 0), 0);
    const bestStack = Math.max(0, ...events.flatMap((e) => e.stack_snapshots.map((s) => s.total_value)));
    return {
        events: events.length,
        finished: finished.length,
        cashes: finished.filter((e) => e.result === 'cashed' || e.result === 'won').length,
        buyIns,
        net,
        roi: buyIns > 0 ? (net / buyIns) * 100 : null,
        currency,
        perEvent: finished.map((e) => netResult(e) ?? 0),
        bestStack,
    };
}
