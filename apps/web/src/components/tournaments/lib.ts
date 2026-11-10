// src/components/tournaments/lib.ts
//
// The Tournaments pages' own derivations, on top of lib/events.ts: which day
// and blind level an event is on, how long it has been played, how a result
// reads in a row, chip colours for the dots, and the curve the charts draw.
// Pure functions, safe on the server and in the browser.
//
// There is no "level" column anywhere: a level here is a big blind. A new big
// blind on a logged stack starts a new level, and it is shown as the blind
// ("BB 2,000"), never as a numbered level we would be guessing at.

import { abbreviate, formatNumber, ordinal } from '@/lib/format';
import { lastActivity, netResult, type EventWithSnapshots, type Snapshot } from '@/lib/events';

/** An event_chips row. */
export interface EventChip {
    id: string;
    value: number;
    color: string | null;
    color_name: string | null;
    photo_url: string | null;
}

/** An event_moments row (supabase/app/migrations/20261105180000_event_moments.sql). */
export interface Moment {
    id: string;
    event_id: string;
    kind: 'photo' | 'note';
    photo_url: string | null;
    body: string | null;
    created_at: string;
}

/** A gap this long between two stacks is a night's break: the next stack is a new day. */
const NEW_DAY_GAP_MS = 8 * 3_600_000;

/** Day 1, Day 2…: one more for every overnight gap between logged stacks. */
export function dayOf(e: EventWithSnapshots): number {
    const t = e.stack_snapshots.map((s) => new Date(s.created_at).getTime());
    let day = 1;
    for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > NEW_DAY_GAP_MS) day++;
    return day;
}

/** The big blind in force at each stack, carried forward from the last one logged. */
export function blindsOf(snaps: Snapshot[]): (number | null)[] {
    let bb: number | null = null;
    return snaps.map((s) => (bb = s.big_blind ?? bb));
}

/** "BB 2,000", or null while no big blind has been logged. */
export function blindLabel(bb: number | null): string | null {
    return bb ? `BB ${formatNumber(bb)}` : null;
}

/** Time at the table: first stack to now while it runs, to the last stack once it's over. */
export function playedMs(e: EventWithSnapshots, live: boolean, now = Date.now()): number | null {
    const first = e.stack_snapshots[0];
    if (!first) return null;
    const end = live ? now : lastActivity(e);
    return Math.max(0, end - new Date(first.created_at).getTime());
}

/** "9 h 40 m", "35 m". */
export function formatDuration(ms: number): string {
    const minutes = Math.round(ms / 60_000);
    const h = Math.floor(minutes / 60);
    return h > 0 ? `${h} h ${minutes % 60} m` : `${minutes} m`;
}

/** "Nov 9" for an event's calendar date, with the year when it isn't this year's. */
export function shortDay(isoDate: string, thisYear = new Date().getUTCFullYear()): string {
    const d = new Date(`${isoDate}T12:00:00Z`);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getUTCFullYear() !== thisYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
}

/** The event's calendar date, or the day it was created when none was set. */
export function eventDay(e: { date: string | null; created_at: string }): string {
    return e.date ?? e.created_at.slice(0, 10);
}

/** How a result reads in the Finish column: "3rd of 212", "Out 41st of 600", "Cash · up 185". */
export function finishLabel(e: EventWithSnapshots, live: boolean): { text: string; tone: 'strong' | 'muted' | 'plain' } {
    if (!e.result) return live ? { text: `Playing · Day ${dayOf(e)}`, tone: 'plain' } : { text: 'Not finished', tone: 'muted' };
    if (e.game_type !== 'tournament') {
        const net = netResult(e);
        if (net == null) return { text: e.payout ? `Cashed out ${formatNumber(e.payout)}` : 'Busted', tone: 'plain' };
        return { text: net > 0 ? `Cash · up ${formatNumber(net)}` : net < 0 ? `Cash · down ${formatNumber(-net)}` : 'Cash · even', tone: 'plain' };
    }
    const of = e.field_size ? ` of ${formatNumber(e.field_size)}` : '';
    if (e.result === 'busted') return { text: e.finish_place ? `Out ${ordinal(e.finish_place)}${of}` : 'Busted', tone: 'muted' };
    if (e.result === 'won') return { text: `Won${e.field_size ? ` · 1st${of}` : ''}`, tone: 'strong' };
    return { text: e.finish_place ? `${ordinal(e.finish_place)}${of}` : 'Cashed', tone: 'strong' };
}

/**
 * The stack line: the starting stack, then every logged stack. The start is
 * left out when the first stack logged is the starting stack itself ("I'm
 * playing it now" logs one), so the line doesn't open on a flat step.
 */
export function stackSeries(e: EventWithSnapshots): number[] {
    const logged = e.stack_snapshots.map((s) => s.total_value);
    if (e.starting_stack != null && logged[0] !== e.starting_stack) return [e.starting_stack, ...logged];
    return logged;
}

/** "3 reels", "1 photo". */
export function plural(n: number, one: string, many = `${one}s`): string {
    return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

/** Chips counted in a scan, from its chip_counts. */
export function chipsIn(counts: { count: number }[] | null | undefined): number {
    return (counts ?? []).reduce((s, c) => s + (Number(c.count) || 0), 0);
}

// ---- Chip colours ---------------------------------------------------------------

/**
 * The colour names the phone offers (apps/mobile/lib/i18n/events/en.ts
 * chipColors), with a swatch for each. The name is what event_chips.color_name
 * stores and the count pipeline matches on, in English; the swatch is only for
 * showing the chip. event_chips.color is the backend's own photo-derived match
 * colour and is left for it to fill.
 */
export const CHIP_COLORS: Record<string, string> = {
    'White': '#F4F1EA', 'Red': '#D63B3B', 'Blue': '#2F6FDB', 'Green': '#1F9D55', 'Black': '#1D1D22',
    'Purple': '#7B4BD8', 'Yellow': '#F2C94C', 'Orange': '#F07A1A', 'Pink': '#F06BA8', 'Gray': '#9AA0A6',
    'Grey': '#9AA0A6', 'Brown': '#8B5A2B', 'Gold': '#D4A72C', 'Teal': '#14A3A3', 'Navy': '#1F2F6B',
    'Maroon': '#7A1F2B', 'Lime': '#9BD13A', 'Cyan': '#2CC3E0', 'Silver': '#C0C4CC', 'Beige': '#E8DCC0',
    'Violet': '#8B5CF6', 'Magenta': '#D63AAF', 'Turquoise': '#33C9B5', 'Cream': '#F5EBD3',
    'Light blue': '#8EC5F2', 'Dark blue': '#1E3A8A', 'Light green': '#8FD694', 'Dark green': '#14532D',
};

/** A known name typed in any case comes back as the phone spells it ("light blue" → "Light blue"). */
export function normalizeColorName(typed: string): string {
    const t = typed.trim();
    return Object.keys(CHIP_COLORS).find((k) => k.toLowerCase() === t.toLowerCase()) ?? t;
}

/** What to paint a chip: its photo-derived colour, else its name's swatch, else neutral. */
export function chipHex(color: string | null | undefined, colorName: string | null | undefined): string {
    if (color && /^#[0-9a-f]{3,8}$/i.test(color)) return color;
    if (colorName) {
        const hit = Object.entries(CHIP_COLORS).find(([k]) => k.toLowerCase() === colorName.trim().toLowerCase());
        if (hit) return hit[1];
    }
    return '#C9CBD4';
}

/** Light chips get dark edge marks so they don't vanish on white. */
export function isLight(hex: string): boolean {
    const h = hex.replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    return 0.299 * r + 0.587 * g + 0.114 * b > 186;
}

/** "25K" under a chip. */
export const chipValueLabel = (v: number) => abbreviate(v);

// ---- Curves ---------------------------------------------------------------------

export type Pt = [number, number];

/** A Catmull-Rom curve through the points, as cubic Béziers (the mobile app's stack chart shape). */
export function smoothPath(pts: Pt[]): string {
    if (pts.length === 0) return '';
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const [c1, c2] = controls(pts, i);
        d += ` C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${pts[i + 1][0]} ${pts[i + 1][1]}`;
    }
    return d;
}

function controls(pts: Pt[], i: number): [Pt, Pt] {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    return [
        [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
        [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
    ];
}

/** The point on smoothPath(pts) at fractional index `f` (2.5 is halfway between the third and fourth points). */
export function pointOnCurve(pts: Pt[], f: number): Pt {
    if (pts.length === 1) return pts[0];
    const i = Math.min(Math.max(Math.floor(f), 0), pts.length - 2);
    const u = Math.min(Math.max(f - i, 0), 1);
    const [c1, c2] = controls(pts, i);
    const p1 = pts[i], p2 = pts[i + 1];
    const k = (a: number, b: number, c: number, d: number) => (1 - u) ** 3 * a + 3 * (1 - u) ** 2 * u * b + 3 * (1 - u) * u ** 2 * c + u ** 3 * d;
    return [k(p1[0], c1[0], c2[0], p2[0]), k(p1[1], c1[1], c2[1], p2[1])];
}

/** A y-scale for the values with 10% headroom either side; a flat run sits in the middle. */
export function yScale(values: number[], top: number, bottom: number, extra: number[] = []) {
    const all = [...values, ...extra];
    const lo = Math.min(...all), hi = Math.max(...all);
    const span = hi - lo || Math.max(hi, 1);
    return (v: number) => (hi === lo ? (top + bottom) / 2 : top + (1 - (v - lo + span * 0.1) / (span * 1.2)) * (bottom - top));
}
