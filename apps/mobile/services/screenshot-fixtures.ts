// services/screenshot-fixtures.ts
//
// Demo data for App Store screenshot builds (EXPO_PUBLIC_SCREENSHOT_MODE=1, see
// services/screenshot-mode.ts). Screens that read Supabase swap in these rows
// when SCREENSHOT_MODE is on, so a screenshot run needs no account and never
// touches real data. Shapes match the columns the screens select.
//
// Times are relative to app launch, so the "live" events always look live.

import { Image } from 'react-native';
import type { EventWithSnapshots } from '@/services/events';
import type { Moment } from '@/services/moments';

const STACK_PHOTO_URI = Image.resolveAssetSource(require('../assets/images/onboarding-stacks.jpg')).uri;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = Date.now();
/** Today at hh:mm local time, minus `daysAgo` days. */
function at(daysAgo: number, hh: number, mm: number): string {
    const d = new Date(now - daysAgo * DAY);
    d.setHours(hh, mm, 0, 0);
    return d.toISOString();
}
const isoDate = (iso: string) => iso.slice(0, 10);

export const DEMO_CHIP_HEX = {
    white: '#EDEBE4',
    red: '#D9443B',
    blue: '#2F6FE0',
    green: '#2E9E5B',
    black: '#26272A',
    yellow: '#F2C230',
} as const;

export interface DemoChip { id: string; value: number; color: string; color_name: string; photo_url: string | null }
export interface DemoChipCount { chip_id: string; value: number; count: number; subtotal: number }
export interface DemoSnapshot {
    id: string;
    event_id: string;
    total_value: number;
    chip_counts: DemoChipCount[];
    created_at: string;
    photo_url: string;
    big_blind: number | null;
    players_remaining: number | null;
    total_players: number | null;
    notes: string | null;
}
export interface DemoEvent {
    id: string;
    name: string;
    location: string | null;
    date: string;
    buy_in: number;
    starting_stack: number;
    currency: string;
    created_at: string;
    archived_at: null;
    event_chips: DemoChip[];
}

function chips(eventId: string, spec: [number, keyof typeof DEMO_CHIP_HEX][]): DemoChip[] {
    return spec.map(([value, name], i) => ({
        id: `${eventId}-chip-${i}`,
        value,
        color: DEMO_CHIP_HEX[name],
        color_name: name[0].toUpperCase() + name.slice(1),
        photo_url: null,
    }));
}

const WSOP_CHIPS = chips('demo-wsop', [[100, 'white'], [500, 'red'], [1000, 'green'], [5000, 'black'], [25000, 'yellow']]);

/**
 * Chip counts that add up to `total`: a share of the stack in each denomination,
 * largest first, with the smallest chip taking the remainder.
 */
function countsFor(total: number, set: DemoChip[]): DemoChipCount[] {
    const share: Record<number, number> = { 25000: 0, 5000: 0.45, 1000: 0.35, 500: 0.12 };
    let left = total;
    const sorted = [...set].sort((a, b) => b.value - a.value);
    const out = sorted.map((c, i) => {
        const last = i === sorted.length - 1;
        const n = last ? Math.floor(left / c.value) : Math.floor((total * (share[c.value] ?? 0.2)) / c.value);
        left -= n * c.value;
        return { chip_id: c.id, value: c.value, count: n, subtotal: n * c.value };
    });
    return out.reverse();
}

// WSOP Main Event: one day of play today, the stack climbs to 68,200 by the last
// update. All of it today, so Live's "Played" reads a day's play (about 9 hours),
// not the time since yesterday's first stack.
const WSOP_VALUES: [number, number, number][] = [
    // [value, daysAgo, hour]
    [55_300, 0, 12], [58_100, 0, 13], [66_900, 0, 14], [61_200, 0, 15],
    [52_400, 0, 16], [59_900, 0, 17], [71_300, 0, 18], [64_800, 0, 20], [68_200, 0, 21],
];
const WSOP_MINUTES = [5, 20, 40, 10, 40, 31, 15, 35, 42];
// Field of 1,850; by the last update the 68,200 stack sits just above the
// average (60,000 × 1,850 / 1,640 ≈ 67.7K).
const WSOP_PLAYERS_LEFT = [1_850, 1_838, 1_822, 1_810, 1_771, 1_734, 1_702, 1_668, 1_640];

export const DEMO_SNAPSHOTS: DemoSnapshot[] = WSOP_VALUES.map(([value, daysAgo, hour], i) => ({
    id: `demo-wsop-snap-${i + 1}`,
    event_id: 'demo-wsop',
    total_value: value,
    chip_counts: countsFor(value, WSOP_CHIPS),
    created_at: at(daysAgo, hour, WSOP_MINUTES[i]),
    photo_url: STACK_PHOTO_URI,
    big_blind: i < 4 ? 300 : 400,
    players_remaining: WSOP_PLAYERS_LEFT[i],
    total_players: 1_850,
    notes: i === 8 ? 'Doubled through with AK vs QQ. Table is soft, keep pressure on the button.' : null,
}));

export const DEMO_EVENTS: DemoEvent[] = [
    {
        id: 'demo-home',
        name: 'Friday Home Game',
        location: 'Berlin, Germany',
        date: isoDate(at(0, 12, 0)),
        buy_in: 50,
        starting_stack: 10_000,
        currency: 'EUR',
        created_at: at(0, 18, 0),
        archived_at: null,
        event_chips: chips('demo-home', [[25, 'white'], [100, 'red'], [500, 'blue'], [1000, 'black']]),
    },
    {
        id: 'demo-wsop',
        name: 'WSOP Main Event',
        location: 'Las Vegas, United States',
        date: isoDate(at(0, 12, 0)),
        buy_in: 10_000,
        starting_stack: 60_000,
        currency: 'USD',
        created_at: at(0, 11, 0),
        archived_at: null,
        event_chips: WSOP_CHIPS,
    },
    {
        id: 'demo-ept',
        name: 'EPT Barcelona',
        location: 'Barcelona, Spain',
        date: '2026-08-21',
        buy_in: 1_100,
        starting_stack: 30_000,
        currency: 'EUR',
        created_at: '2026-08-21T09:00:00.000Z',
        archived_at: null,
        event_chips: chips('demo-ept', [[100, 'white'], [500, 'blue'], [1000, 'green'], [5000, 'black']]),
    },
    {
        id: 'demo-irish',
        name: 'Irish Open · Day 1B',
        location: 'Dublin, Ireland',
        date: '2026-04-04',
        buy_in: 1_150,
        starting_stack: 40_000,
        currency: 'EUR',
        created_at: '2026-04-04T09:00:00.000Z',
        archived_at: null,
        event_chips: chips('demo-irish', [[100, 'white'], [500, 'red'], [1000, 'yellow']]),
    },
];

/** Latest stack per event, for the events list. */
export const DEMO_LATEST: Record<string, { total_value: number; created_at: string }> = {
    'demo-home': { total_value: 13_450, created_at: at(0, 21, 10) },
    'demo-wsop': { total_value: 68_200, created_at: DEMO_SNAPSHOTS[DEMO_SNAPSHOTS.length - 1].created_at },
    'demo-ept': { total_value: 0, created_at: '2026-08-22T01:30:00.000Z' },
    'demo-irish': { total_value: 112_500, created_at: '2026-04-04T22:15:00.000Z' },
};

export function demoEvent(id: string | undefined): DemoEvent {
    return DEMO_EVENTS.find((e) => e.id === id) ?? DEMO_EVENTS[1];
}

export function demoSnapshotsFor(eventId: string | undefined): DemoSnapshot[] {
    return eventId === 'demo-wsop' || !eventId ? DEMO_SNAPSHOTS : [];
}

export function demoSnapshot(id: string | undefined): DemoSnapshot {
    return DEMO_SNAPSHOTS.find((s) => s.id === id) ?? DEMO_SNAPSHOTS[DEMO_SNAPSHOTS.length - 1];
}

/** Results of the finished demo events; WSOP is the one running (Live). */
const DEMO_RESULTS: Record<string, Pick<EventWithSnapshots, 'result' | 'finish_place' | 'field_size' | 'payout' | 'finished_at'>> = {
    'demo-home': { result: 'cashed', finish_place: 2, field_size: 9, payout: 140, finished_at: at(2, 23, 30) },
    'demo-ept': { result: 'busted', finish_place: 412, field_size: 1_288, payout: 0, finished_at: '2026-08-22T01:30:00.000Z' },
    'demo-irish': { result: 'cashed', finish_place: 3, field_size: 640, payout: 18_400, finished_at: '2026-04-05T23:10:00.000Z' },
};

/** The demo events as fetchEventsWithSnapshots returns them, newest first. */
export function demoEventsWithSnapshots(): EventWithSnapshots[] {
    return DEMO_EVENTS.map((e): EventWithSnapshots => ({
        id: e.id, name: e.name, location: e.location, date: e.id === 'demo-home' ? isoDate(at(2, 12, 0)) : e.date,
        buy_in: e.buy_in, starting_stack: e.starting_stack, currency: e.currency,
        created_at: e.id === 'demo-home' ? at(2, 18, 0) : e.created_at,
        game_type: e.id === 'demo-home' ? 'home' : 'tournament',
        ...(DEMO_RESULTS[e.id] ?? { result: null, finish_place: null, field_size: 1_850, payout: null, finished_at: null }),
        stack_snapshots: demoSnapshotsFor(e.id).map((x) => ({
            id: x.id, event_id: x.event_id, total_value: x.total_value, big_blind: x.big_blind,
            players_remaining: x.players_remaining, total_players: x.total_players, notes: x.notes,
            photo_url: x.photo_url, source: 'scan' as const, created_at: x.created_at,
        })),
        event_chips: e.event_chips.map((c) => ({ value: c.value, color: c.color })),
    })).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** A photo and a note on the WSOP timeline. */
export const DEMO_MOMENTS: Moment[] = [
    { id: 'demo-moment-photo', event_id: 'demo-wsop', kind: 'photo', photo_url: STACK_PHOTO_URI, body: 'Feature table. Bubble in about an hour.', created_at: at(0, 19, 5) },
    { id: 'demo-moment-note', event_id: 'demo-wsop', kind: 'note', photo_url: null, body: 'Seat 4 limps every button. Re-raise wide from the cutoff.', created_at: at(0, 16, 2) },
];

/** What the AI count returns for the demo photo: one denomination it was unsure of. */
export const DEMO_AI_COUNT = {
    total: 24_500,
    denominations: [
        { value: 100, count: 25, color: DEMO_CHIP_HEX.white, needsReview: false },
        { value: 500, count: 12, color: DEMO_CHIP_HEX.red, needsReview: false },
        { value: 1000, count: 11, color: DEMO_CHIP_HEX.green, needsReview: true },
        { value: 5000, count: 1, color: DEMO_CHIP_HEX.black, needsReview: false },
        { value: 25000, count: 0, color: DEMO_CHIP_HEX.yellow, needsReview: false },
    ],
};

export const DEMO_PHOTO_URI = STACK_PHOTO_URI;
export const DEMO_USER_EMAIL = 'felix@chipsstory.com';
