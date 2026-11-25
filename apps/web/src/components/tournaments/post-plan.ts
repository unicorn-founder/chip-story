// src/components/tournaments/post-plan.ts
//
// What a tournament's Post from today card lists (Figma 372:6227, the rules in
// 375:5995): things that can be made from it today, picked from its timeline by
// fixed rules, each one either still to post or done. No AI call and no
// montage renderer; the Day recap and vlog stay off.
//
//   1. Hand reels on the tournament that are read but never exported. Labelled
//      by what the read says happened (a comeback, a bad beat); the reel's
//      first draft already opens on a hook from the read, so the row shows it.
//   2. The Stack story poster, once three stack values are in.
//   3. A Stack update (9:16) for the newest stack.
//   4. Reels already exported or posted, and stills made since the newest
//      stack (event_stills), stay on the card, ticked.
//
// With nothing to list yet, the card shows what to capture instead. Pure, so
// the page computes it on the server and the card only renders it. Home's live
// tournament card reads the same plan for its strip (app/(studio)/page.tsx).

import { blindLabel, blindsOf, dayOf, eventDay, finishLabel, shortDay, stackSeries } from './lib';
import type { StoryData } from './StackStory';
import type { UpdateData } from './StackUpdate';
import { abbreviate, formatNumber, inBlinds, money } from '@/lib/format';
import { RESULT_LABEL, isLive, netResult, stackStats, type EventWithSnapshots } from '@/lib/events';
import { hookOf } from '@/lib/reel/hand';
import { reelState, type ReadResult, type ReelDraft } from '@/lib/reel/types';
import type { Still } from '@/lib/stills';

interface RowBase {
    key: string;
    done: boolean;
    /** Over the title, in mono capitals: "Hand reel · Comeback". */
    meta: string;
    title: string;
    /** Why it's here, from the timeline; for a done row, where it went. */
    why: string;
}

export type PostRow =
    | (RowBase & { kind: 'hand'; href: string; action: 'Open' | 'Check'; poster: string | null })
    | (RowBase & { kind: 'story'; story: StoryData; snapshotId: string | null })
    | (RowBase & { kind: 'update'; update: UpdateData; snapshotId: string; photo: string | null; stack: number });

export interface CaptureStep {
    key: 'start' | 'photo' | 'clip' | 'end';
    title: string;
    line: string;
    done: boolean;
}

export interface PostPlan {
    /** "Post from Day 1"; `from` is the part after "Post from". */
    title: string;
    from: string;
    /** To-dos first, then done, each in the order of the rules above. */
    rows: PostRow[];
    /** Set only when there's nothing to list. */
    capture: CaptureStep[] | null;
    /** The line over the capture list. */
    captureLede: string;
}

const POSTED_AS: Record<string, string> = { tiktok: 'TikTok', youtube: 'Shorts', instagram: 'Reels' };

/** What happened in the hand, from the filmer's side, when the read is clear about it. */
export function handStory(read: ReadResult | null): 'Comeback' | 'Bad beat' | null {
    const streets = read?.equity?.streets ?? [];
    const winner = read?.equity?.winner;
    if (streets.length < 2 || !winner) return null;
    const beforeRiver = streets.slice(0, -1);
    if (winner === 'near' && beforeRiver.some((s) => s.near < 50)) return 'Comeback';
    if (winner === 'far' && (streets.at(-2)?.near ?? 0) >= 70) return 'Bad beat';
    return null;
}

const quote = (s: string, max = 44) => `“${s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s}”`;

function handRow(r: ReelDraft): PostRow | null {
    const state = reelState(r);
    if (state === 'draft' && r.status !== 'ready' && r.status !== 'needs_check') return null; // still being read, or failed
    const story = handStory(r.read);
    const meta = story ? `Hand reel · ${story}` : 'Hand reel';
    const base = { key: `hand:${r.id}`, kind: 'hand' as const, meta, title: r.title, href: `/reels/${r.id}/edit`, poster: r.doc.poster ?? null };
    if (state !== 'draft') {
        const posted = Object.entries(r.posts).filter(([, p]) => p?.status === 'posted' || p?.status === 'sent').map(([k]) => POSTED_AS[k] ?? k);
        return { ...base, done: true, action: 'Open', why: posted.length ? `Posted to ${posted.join(' and ')}` : 'Exported' };
    }
    if (r.status === 'needs_check') return { ...base, done: false, action: 'Check', why: 'One card to check, then it’s ready.' };
    const hook = hookOf(r.doc);
    return { ...base, done: false, action: 'Open', why: hook ? `Read and ready. Opens on ${quote(hook)}` : 'Read and ready, never exported.' };
}

function storyWhy(e: EventWithSnapshots): string {
    const values = stackSeries(e);
    const parts: string[] = [];
    const start = e.starting_stack;
    const now = values.at(-1) ?? 0;
    if (start) {
        const pct = Math.round(((now - start) / start) * 100);
        parts.push(pct === 0 ? 'Level with the start' : `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% on the start`);
    }
    // The biggest move between two logged stacks, by the blind it landed on.
    const snaps = e.stack_snapshots;
    const blinds = blindsOf(snaps);
    let at = -1, biggest = 0;
    for (let i = 1; i < snaps.length; i++) {
        const d = Math.abs(snaps[i].total_value - snaps[i - 1].total_value);
        if (d > biggest) { biggest = d; at = i; }
    }
    const where = at > 0 ? blindLabel(blinds[at]) : null;
    if (where) parts.push(`biggest swing at ${where}`);
    if (!parts.length) return `Your stack over ${formatNumber(values.length)} counts.`;
    const line = parts.join(', ');
    return `${line[0].toUpperCase()}${line.slice(1)}.`;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tournament';

/** What the Stack story poster draws for an event. */
export function storyData(e: EventWithSnapshots): StoryData {
    const s = stackStats(e);
    const values = stackSeries(e);
    const peak = values.length ? Math.max(...values) : null;
    const finish = e.result ? finishLabel(e, false) : null;
    const net = netResult(e);
    const placed = e.game_type === 'tournament' && !!e.finish_place && e.result !== 'busted';
    const headline = e.result
        ? (placed ? finish!.text : net != null ? money(net, e.currency, true) : RESULT_LABEL[e.result])
        : formatNumber(s.stack);
    const sub = e.result
        ? [RESULT_LABEL[e.result], placed && net != null ? money(net, e.currency, true) : null].filter(Boolean).join(' · ')
        : [isLive(e) ? 'Stack right now' : 'Last stack', s.bigBlind ? `${inBlinds(s.stack, s.bigBlind)} BB` : null].filter(Boolean).join(' · ');
    return {
        name: e.name,
        where: [e.location, shortDay(eventDay(e))].filter(Boolean).join(' · '),
        headline,
        sub,
        values,
        start: e.starting_stack,
        facts: [
            { label: 'Start', value: e.starting_stack != null ? abbreviate(e.starting_stack) : '—' },
            { label: 'Peak', value: peak != null ? abbreviate(peak) : '—' },
            { label: e.result ? 'Stacks' : 'Players left', value: e.result || !s.players ? formatNumber(e.stack_snapshots.length) : formatNumber(s.players) },
        ],
        fileName: `${slug(e.name)}-stack-story.png`,
    };
}

/** `reels` and `stills` are the event's own. */
export function postPlan(e: EventWithSnapshots, reels: ReelDraft[], stills: Still[]): PostPlan {
    const tournament = e.game_type === 'tournament';
    const from = tournament && !e.result ? `Day ${dayOf(e)}` : `this ${tournament ? 'tournament' : 'session'}`;
    const title = `Post from ${from}`;
    const snaps = e.stack_snapshots;
    const newest = snaps.at(-1) ?? null;
    const madeFor = (kind: Still['kind']) => !!newest && stills.some((s) => s.kind === kind && s.snapshot_id === newest.id);
    const madeEarlier = (kind: Still['kind']) => stills.some((s) => s.kind === kind);

    // Hands newest first, the ones waiting on a check ahead of the rest.
    const hands = [...reels]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(handRow)
        .filter((r): r is PostRow => r !== null)
        .sort((a, b) => Number(b.kind === 'hand' && b.action === 'Check') - Number(a.kind === 'hand' && a.action === 'Check'));
    /** The Stack story and Stack update rows. */
    const rows: PostRow[] = [];

    if (stackSeries(e).length >= 3) {
        const done = madeFor('stack_story');
        rows.push({
            key: 'story', kind: 'story', done, meta: 'Poster · 4:5', title: 'Stack story', story: storyData(e), snapshotId: newest?.id ?? null,
            why: done ? 'Made after your newest stack' : `${madeEarlier('stack_story') ? 'Your stack moved since the last one. ' : ''}${storyWhy(e)}`,
        });
    }

    if (newest) {
        const blinds = blindsOf(snaps);
        const bb = blinds.at(-1) ?? null;
        const field = newest.total_players ?? e.field_size;
        const left = newest.players_remaining ? `${formatNumber(newest.players_remaining)}${field ? ` / ${formatNumber(field)}` : ''} left` : null;
        const pct = e.starting_stack ? Math.round(((newest.total_value - e.starting_stack) / e.starting_stack) * 100) : null;
        const done = madeFor('stack_update');
        rows.push({
            key: `update:${newest.id}`, kind: 'update', done, meta: 'Stack update · 9:16',
            title: [formatNumber(newest.total_value), blindLabel(bb)].filter(Boolean).join(' · '),
            why: done ? 'Made for your newest stack' : [newest.source === 'scan' ? 'Counted from a photo' : 'Your newest stack', bb ? `${inBlinds(newest.total_value, bb)} BB` : null, newest.players_remaining ? `${formatNumber(newest.players_remaining)} left` : null].filter(Boolean).join(' · '),
            snapshotId: newest.id,
            photo: newest.photo_url,
            stack: newest.total_value,
            update: {
                name: e.name,
                where: [tournament && !e.result ? `Day ${dayOf(e)}` : null, blindLabel(bb)].filter(Boolean).join(' · '),
                headline: formatNumber(newest.total_value),
                sub: [bb ? `${inBlinds(newest.total_value, bb)} BB` : null, left].filter(Boolean).join(' · '),
                change: pct == null ? null : pct === 0 ? 'Level with the start' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)}% on the start`,
                photoUrl: newest.photo_url,
                fileName: `${slug(e.name)}-stack-update-${newest.total_value}.png`,
            },
        });
    }

    // To-dos: two hands, then the stills, then the other hands, so a day with
    // many clips still shows its poster and update before "Show all". Done after.
    const todoHands = hands.filter((r) => !r.done);
    const ordered = [
        ...todoHands.slice(0, 2), ...rows.filter((r) => !r.done), ...todoHands.slice(2),
        ...hands.filter((r) => r.done), ...rows.filter((r) => r.done),
    ];
    const captureLede = e.result
        ? 'Nothing to post from this one yet. Add a stack or a hand clip and it shows up here.'
        : 'Log these as you play and posts line up here.';
    if (ordered.length) return { title, from, rows: ordered, capture: null, captureLede };

    return {
        title,
        from,
        rows: [],
        captureLede,
        capture: [
            { key: 'start', done: e.starting_stack != null, title: 'Your starting stack', line: e.starting_stack != null ? `${formatNumber(e.starting_stack)} · logged` : 'So the chart knows where you began' },
            { key: 'photo', done: snaps.some((s) => s.source === 'scan'), title: 'A stack photo each break', line: 'Each one becomes a stack update' },
            { key: 'clip', done: reels.length > 0, title: 'Clips of big hands', line: reels.length > 0 ? 'Being read now' : 'We read the cards and pick the hook' },
            { key: 'end', done: !!e.result, title: tournament ? 'Your count at the end' : 'How it ended', line: tournament ? 'Bagged, or where you finished' : 'Your cash-out' },
        ],
    };
}
