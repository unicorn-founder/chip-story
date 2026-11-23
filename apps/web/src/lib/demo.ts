// src/lib/demo.ts
//
// Demo mode: `WEB_DEMO=1 npm run dev` renders every page with the fixtures
// below and no sign-in, like the mobile app's screenshot mode
// (apps/mobile/services/screenshot-mode.ts). It exists so the UI can be checked
// in a browser, and screenshotted, without an account on the production
// Supabase project. It is impossible in a production build: isDemo() is false
// unless NODE_ENV is development.

import type { EventWithSnapshots } from './events';
import type { ReadResult, ReelDraft } from './reel/types';
import type { EndCardDesign } from './reel/end-card';
import { firstDoc, captionsFor } from './reel/hand';
import { newReplay, replayReelDoc } from './reel/replay-doc';
import { replayLength, type Coach, type ToldHand } from './reel/replay';

export function isDemo(): boolean {
    return process.env.NODE_ENV === 'development' && process.env.WEB_DEMO === '1';
}

export const DEMO_USER = { id: '00000000-0000-4000-8000-000000000001', email: 'felix@example.com', name: 'Felix', provider: 'apple' as const };

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

export const DEMO_READ: ReadResult = {
    near: ['Ah', 'Kh'], far: ['Qc', 'Qs'], board: ['9h', '4h', '2c', 'Js', 'Kc'],
    sure: { near: [true, true], far: [true, true], board: [true, true, true, true, false] },
    reveals: { flop: { frame: 36, t: 6 }, turn: { frame: 66, t: 11 }, river: { frame: 90, t: 15 } },
    startStreet: 'preflop',
    shown: { near: { frame: 0, t: 0 }, far: { frame: 0, t: 0 } },
    others: [], hero: true, flags: [],
    equity: {
        streets: [
            { street: 'preflop', near: 46, far: 54, others: [] },
            { street: 'flop', near: 54, far: 46, others: [] },
            { street: 'turn', near: 34, far: 66, others: [] },
            { street: 'river', near: 100, far: 0, others: [] },
        ],
        winner: 'near', nearHand: 'Pair of kings', farHand: 'Pair of queens',
    },
};

/**
 * The demo creator's end card (Brand kit → End card editor, every reel's last
 * seconds): each part coming in its own way, a line of text on top, drifting
 * with embers, Neon Nights fading out and a whoosh as it lands. Works over any
 * layout.
 */
export const DEMO_END_CARD: EndCardDesign = {
    duration: 4,
    kitId: null,
    anims: {
        avatar: { in: 'pop', out: 'none', loop: 'none', at: 0, speed: 0.45 },
        handle: { in: 'slide', out: 'none', loop: 'none', at: 0.2, speed: 0.4 },
        cta: { in: 'bounce', out: 'none', loop: 'pulse', at: 0.5, speed: 0.6 },
        line: { in: 'fade', out: 'none', loop: 'none', at: 0.7, speed: 0.4 },
    },
    extras: [{ id: 'demo-run-it-back', kind: 'text', text: 'Run it back?', x: 0.5, y: 0.19, scale: 1.2, color: '#FFFFFF', anim: { in: 'pop', out: 'none', loop: 'float', at: 0.9, speed: 0.4 } }],
    music: { id: 'neon-nights', name: 'Neon Nights', volume: 0.8, fadeOut: true },
    sounds: [{ id: 'demo-whoosh', fx: 'whoosh', name: 'Whoosh', at: 0, volume: 0.9 }],
    overlay: null,
    places: {},
    hidden: [],
    bg: { move: 'drift', fx: ['embers'], strength: 0.6, video: null },
    art: null,
};

function reel(id: string, title: string, hours: number, extra: Partial<ReelDraft> = {}): ReelDraft {
    const doc = firstDoc(DEMO_READ, 20);
    const base: ReelDraft = {
        id, title, status: 'ready', eventId: 'demo-wsop', clipPath: null, clipDuration: 24, clipWidth: 1080, clipHeight: 1920,
        read: DEMO_READ, readError: null, doc, captions: {}, exportPath: null, exportedAt: null, posts: {},
        createdAt: hoursAgo(hours + 1), updatedAt: hoursAgo(hours),
    };
    const r = { ...base, ...extra };
    return { ...r, captions: Object.keys(r.captions).length ? r.captions : captionsFor(r) };
}

/** The example hand "Tell the hand" reads in demo mode, as the backend reads it. */
export const DEMO_TOLD: ToldHand = {
    text: 'Tournament hand: HJ opens at 15bb effective and I call 66 in the BB. Flop A72 rainbow, I check, HJ bets 3/4 pot, I call. Turn J, I check, HJ jams and I call. River is Q.',
    game: 'tournament', tableSize: null, blinds: { sb: null, bb: null, ante: null }, effectiveBb: 15,
    hero: { position: 'BB', cards: '66', stackBb: null },
    villains: [{ position: 'HJ', name: null, stackBb: null, cards: null }],
    preflop: [{ who: 'HJ', move: 'raise' }, { who: 'hero', move: 'call' }],
    flop: { cards: 'A72', texture: 'rainbow', actions: [{ who: 'hero', move: 'check' }, { who: 'HJ', move: 'bet', size: { kind: 'pot', value: 0.75 } }, { who: 'hero', move: 'call' }] },
    turn: { card: 'J', actions: [{ who: 'hero', move: 'check' }, { who: 'HJ', move: 'allin' }, { who: 'hero', move: 'call' }] },
    river: { card: 'Q', actions: [] },
};
export const DEMO_REPLAY_ID = 'demo-replay';
/** What the coach said about the example hand (backend hand/coach, 2026-11-23), for demo mode. */
export const DEMO_COACH: Coach = {
    at: '2026-11-23T15:40:00.000Z',
    lesson: 'A small pair with two outs can’t call a jam on an ace-high board: fold the turn.',
    streets: [
        { street: 'preflop', verdict: 'good', label: 'CALL OK', note: 'Getting 18% in the BB against a 2bb open, 66 has 41% against his range. An easy call: you close the action and flop sets or take pots with a pair.', short: 'Easy call, closing the action.', need: 18.2, have: 41.4, on: true },
        { street: 'flop', verdict: 'mistake', label: 'FOLD', note: 'On A72 he keeps betting aces and a few pairs. You need 30% and have 21%, mostly from his bluffs and two outs. Calling is loose here.', short: 'Behind aces and pairs: let it go.', need: 30, have: 20.9, on: true },
        { street: 'turn', verdict: 'mistake', label: 'FOLD', note: 'His jam on the J is mostly aces and sets, with a few busted draws. You need 26% and have only 14%. With two outs, this is a fold.', short: 'The jam is mostly aces and sets. Fold.', need: 25.8, have: 14.4, on: true },
    ],
};
const demoReplay = newReplay(DEMO_TOLD);

export const DEMO_REELS: ReelDraft[] = [
    reel(DEMO_REPLAY_ID, '66 in the BB', 0.02, { read: null, clipDuration: replayLength(demoReplay), clipWidth: null, clipHeight: null, eventId: null, doc: replayReelDoc(demoReplay) }),
    reel('demo-1', 'AK vs QQ on the bubble', 1, { exportPath: 'demo/demo-1.mp4', exportedAt: hoursAgo(1), posts: { tiktok: { status: 'sent', at: hoursAgo(1) }, youtube: { status: 'posted', at: hoursAgo(1) } } }),
    reel('demo-2', 'Hero call, Day 2', 2),
    reel('demo-3', 'WSOP Circuit Day 1 recap', 20, { exportPath: 'demo/demo-3.mp4', exportedAt: hoursAgo(20) }),
    reel('demo-4', 'Set over set', 30, { posts: { instagram: { status: 'posted', at: hoursAgo(30) } }, exportPath: 'demo/demo-4.mp4' }),
    reel('demo-5', 'Stack climb, Main Event', 40),
    reel('demo-6', 'Rivered a set, Day 2', 0.3, { status: 'needs_check' }),
    reel('demo-7', 'Hero call vs the chip leader', 0.05, { status: 'reading', read: null }),
    reel('demo-8', 'Aces cracked on the river', 170),
    reel('demo-9', 'Quads, Aces High Weekly', 180, { exportPath: 'demo/demo-9.mp4', posts: { youtube: { status: 'posted', at: hoursAgo(180) } } }),
];

const snap = (id: string, total: number, h: number, bb: number | null, left: number | null, notes: string | null = null, source: 'scan' | 'typed' = 'typed') =>
    ({ id, event_id: 'demo-wsop', total_value: total, big_blind: bb, players_remaining: left, total_players: 1850, notes, photo_url: null, source, created_at: hoursAgo(h) });

export const DEMO_EVENTS: EventWithSnapshots[] = [
    {
        id: 'demo-wsop', name: 'WSOP Circuit Main Event', location: 'Horseshoe Las Vegas', date: new Date().toISOString().slice(0, 10), buy_in: 1700, starting_stack: 60000,
        currency: 'USD', created_at: hoursAgo(10), game_type: 'tournament', field_size: 1850, result: null, finish_place: null, payout: null, finished_at: null,
        stack_snapshots: [snap('s1', 60000, 9.5, 200, 1850, 'Starting stack'), snap('s2', 63500, 8, 300, 1790), snap('s3', 52300, 6.5, 500, 1600), snap('s4', 41500, 4, 800, 1420), snap('s5', 81500, 1.5, 1200, 1300), snap('s6', 68200, 0.3, 2000, 1210, null, 'scan')],
    },
    { id: 'demo-aces', name: 'Aces High Weekly', location: 'Bellagio', date: '2026-11-03', buy_in: 220, starting_stack: 20000, currency: 'USD', created_at: hoursAgo(170), game_type: 'tournament', field_size: 212, result: 'cashed', finish_place: 3, payout: 4120, finished_at: hoursAgo(165), stack_snapshots: [] },
    { id: 'demo-home', name: 'Friday Home Game', location: 'at Marco’s', date: '2026-10-31', buy_in: 50, starting_stack: null, currency: 'USD', created_at: hoursAgo(240), game_type: 'home', field_size: null, result: 'cashed', finish_place: null, payout: 235, finished_at: hoursAgo(236), stack_snapshots: [] },
    { id: 'demo-kings', name: 'King’s Deepstack', location: 'King’s Resort Rozvadov', date: '2026-10-24', buy_in: 330, starting_stack: 40000, currency: 'USD', created_at: hoursAgo(400), game_type: 'tournament', field_size: 600, result: 'busted', finish_place: 41, payout: 0, finished_at: hoursAgo(396), stack_snapshots: [] },
    { id: 'demo-venetian', name: 'Venetian DeepStack', location: 'The Venetian', date: '2026-10-12', buy_in: 600, starting_stack: 30000, currency: 'USD', created_at: hoursAgo(700), game_type: 'tournament', field_size: 1122, result: 'cashed', finish_place: 12, payout: 2080, finished_at: hoursAgo(690), stack_snapshots: [] },
];

/** The live demo event's chip set and timeline moments (Tournaments → event detail). */
export const DEMO_EVENT_CHIPS = [
    { id: 'chip-100', event_id: 'demo-wsop', value: 100, color: null, color_name: 'White', photo_url: null },
    { id: 'chip-500', event_id: 'demo-wsop', value: 500, color: null, color_name: 'Red', photo_url: null },
    { id: 'chip-1k', event_id: 'demo-wsop', value: 1000, color: null, color_name: 'Green', photo_url: null },
    { id: 'chip-5k', event_id: 'demo-wsop', value: 5000, color: null, color_name: 'Black', photo_url: null },
    { id: 'chip-25k', event_id: 'demo-wsop', value: 25000, color: null, color_name: 'Purple', photo_url: null },
];

export const DEMO_MOMENTS: { id: string; event_id: string; kind: 'photo' | 'note'; photo_url: string | null; body: string | null; created_at: string }[] = [
    { id: 'm1', event_id: 'demo-wsop', kind: 'note', photo_url: null, body: 'Moved tables. Two pros on my left.', created_at: hoursAgo(5) },
];
