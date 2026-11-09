// services/events.ts
//
// Data access for the redesigned screens: events with their results, the
// running ("live") event, stack snapshots typed by hand or edited later, and
// the lifetime numbers on Events and You. Reads and writes go through the
// signed-in user's Supabase session, so row-level security scopes everything
// to their own rows.
//
// The result columns (game_type, field_size, result, finish_place, payout,
// finished_at) and snapshots' source/updated_at come from
// supabase/app/migrations/20261104090000_results_and_stack_edits.sql.

import { formatNumber, t } from '@/lib/i18n';
import { supabase } from '@/services/supabase';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { demoEventsWithSnapshots } from '@/services/screenshot-fixtures';

export type GameType = 'tournament' | 'cash' | 'home';
export type EventResult = 'busted' | 'cashed' | 'won';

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
    /** The event's denominations, for Live's chips card. */
    event_chips?: { value: number; color: string | null }[];
}

const EVENT_COLUMNS = 'id, name, location, date, buy_in, starting_stack, currency, created_at, game_type, field_size, result, finish_place, payout, finished_at';
const SNAPSHOT_COLUMNS = 'id, event_id, total_value, big_blind, players_remaining, total_players, notes, photo_url, source, created_at';
const CHIP_COLUMNS = 'value, color';

/** All of the user's events, newest first, each with its snapshots oldest → newest. */
export async function fetchEventsWithSnapshots(): Promise<EventWithSnapshots[]> {
    if (SCREENSHOT_MODE) return demoEventsWithSnapshots();
    const { data, error } = await supabase
        .from('events')
        .select(`${EVENT_COLUMNS}, stack_snapshots(${SNAPSHOT_COLUMNS}), event_chips(${CHIP_COLUMNS})`)
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .order('created_at', { referencedTable: 'stack_snapshots', ascending: true });
    if (error) throw error;
    return (data ?? []) as unknown as EventWithSnapshots[];
}

export async function fetchEvent(id: string): Promise<EventWithSnapshots | null> {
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

export interface LifetimeStats {
    events: number;
    finished: number;
    cashes: number;
    buyIns: number;
    net: number;
    roi: number | null;
    currency: string;
    /** Net per finished event, oldest → newest, for the bar strip. */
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

export async function insertTypedSnapshot(input: {
    eventId: string;
    total: number;
    bigBlind?: number | null;
    playersRemaining?: number | null;
    totalPlayers?: number | null;
    notes?: string | null;
}): Promise<void> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error(t.events.shared.notSignedIn);
    const { error } = await supabase.from('stack_snapshots').insert({
        event_id: input.eventId,
        user_id: user.id,
        total_value: input.total,
        chip_counts: [],
        big_blind: input.bigBlind ?? null,
        players_remaining: input.playersRemaining ?? null,
        total_players: input.totalPlayers ?? null,
        notes: input.notes || null,
        source: 'typed',
    });
    if (error) throw error;
}

export async function updateSnapshot(id: string, patch: {
    total: number;
    bigBlind: number | null;
    playersRemaining: number | null;
    totalPlayers: number | null;
    notes: string | null;
}): Promise<void> {
    const { error } = await supabase
        .from('stack_snapshots')
        .update({
            total_value: patch.total,
            big_blind: patch.bigBlind,
            players_remaining: patch.playersRemaining,
            total_players: patch.totalPlayers,
            notes: patch.notes || null,
            updated_at: new Date().toISOString(),
        })
        .eq('id', id);
    if (error) throw error;
}

export async function deleteSnapshot(id: string): Promise<void> {
    const { error } = await supabase.from('stack_snapshots').delete().eq('id', id);
    if (error) throw error;
}

export async function finishEvent(eventId: string, input: {
    result: EventResult;
    finishPlace: number | null;
    payout: number;
    fieldSize: number | null;
}): Promise<void> {
    const { error } = await supabase
        .from('events')
        .update({
            result: input.result,
            finish_place: input.finishPlace,
            payout: input.payout,
            field_size: input.fieldSize,
            finished_at: new Date().toISOString(),
        })
        .eq('id', eventId);
    if (error) throw error;
}

/** "€1,150" / "+$1,690" / "−€50", grouped in the app's locale ("€1.150"). */
export function money(n: number, currency: string, signed = false): string {
    const sym: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', CHF: 'CHF ', CAD: 'C$', AUD: 'A$', JPY: '¥' };
    const s = sym[currency] ?? `${currency} `;
    const body = `${s}${formatNumber(Math.abs(Math.round(n)))}`;
    if (!signed) return n < 0 ? `−${body}` : body;
    return n > 0 ? `+${body}` : n < 0 ? `−${body}` : body;
}

/** A finish place in the app's language: "3rd", "3.", "3.º", "3e". */
export function ordinal(n: number): string {
    return t.events.format.ordinal(n, formatNumber(n));
}

export const GAME_LABEL: Record<GameType, string> = t.events.gameType;
