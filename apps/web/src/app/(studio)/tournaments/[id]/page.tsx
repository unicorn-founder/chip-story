// src/app/(studio)/tournaments/[id]/page.tsx
//
// A tournament (Figma 254:4646): where it stands, the stack chart with its
// hand reels on it, the timeline of stacks, reels, photos and notes, what to
// make from it, the numbers, and the chips in play. Add stack and Finish are
// their own pages; counting a photo and editing chips are dialogs
// (components/tournaments/TournamentDialogs.tsx), and ?count=1 opens the count
// straight away for Snap stack on Tournaments.

import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getEvent } from '@/lib/data/events';
import { listReels } from '@/lib/data/reels';
import { isEnabled } from '@/lib/flags';
import { RESULT_LABEL, isLive, netResult, stackStats, type EventWithSnapshots } from '@/lib/events';
import { abbreviate, formatNumber, inBlinds, money } from '@/lib/format';
import type { ReelDraft } from '@/lib/reel/types';
import { Icon } from '@/components/ui/Icon';
import { ChipDisc } from '@/components/tournaments/ChipDisc';
import { EventChart, type ChartPoint } from '@/components/tournaments/EventChart';
import { Timeline, type TimelineItem } from '@/components/tournaments/Timeline';
import { OpenDialog, TournamentDialogs } from '@/components/tournaments/TournamentDialogs';
import { StackStory, type StoryData } from '@/components/tournaments/StackStory';
import { Sparkline } from '@/components/tournaments/Sparkline';
import {
    blindLabel, blindsOf, dayOf, eventDay, finishLabel, formatDuration, playedMs, shortDay, stackSeries,
    type EventChip, type Moment,
} from '@/components/tournaments/lib';
import { getChipsCounted, getEventChips, getMoments } from '../data';
import styles from './page.module.css';

export async function generateMetadata({ params }: PageProps<'/tournaments/[id]'>): Promise<Metadata> {
    const event = await getEvent((await params).id);
    return { title: event?.name ?? 'Tournament' };
}

const POSTED_AS: Record<string, string> = { tiktok: 'TikTok', youtube: 'Shorts', instagram: 'Reels' };

export default async function TournamentPage({ params, searchParams }: PageProps<'/tournaments/[id]'>) {
    const [{ id }, sp] = await Promise.all([params, searchParams]);
    const event = await getEvent(id);
    if (!event) notFound();

    const [{ reels }, chips, moments, counted] = await Promise.all([
        listReels({ eventId: event.id }),
        getEventChips(event.id),
        getMoments([event.id]),
        getChipsCounted(event.id),
    ]);

    const live = isLive(event);
    const stats = stackStats(event);
    const blinds = blindsOf(event.stack_snapshots);
    const played = playedMs(event, live);
    const tournament = event.game_type === 'tournament';
    const where = [
        event.location,
        shortDay(eventDay(event)),
        event.buy_in != null ? `${money(event.buy_in, event.currency)} buy-in` : null,
        event.field_size ? `${formatNumber(event.field_size)} entries` : null,
    ].filter(Boolean).join(' · ');
    const status = [
        event.result ? null : `Day ${dayOf(event)}`,
        blindLabel(stats.bigBlind),
        played ? `${formatDuration(played)} played` : null,
    ].filter(Boolean).join(' · ');

    return (
        <TournamentDialogs
            eventId={event.id}
            chips={chips}
            last={{ bigBlind: stats.last?.big_blind ?? null, playersRemaining: stats.last?.players_remaining ?? null, totalPlayers: stats.field }}
            tournament={tournament}
            autoCount={sp.count === '1'}
        >
            <div className="stack gap-16">
                <Link href="/tournaments" className={styles.back}><Icon name="chevron-left" size={16} /> Tournaments</Link>
                <header className="page-head">
                    <div className="titles">
                        <div className="row gap-8">
                            {live ? <span className="badge live">LIVE</span> : <span className="overline muted">{event.result ? 'Finished' : 'Not finished'}</span>}
                            {status ? <span className="overline muted">{event.result || !live ? `· ${status}` : status}</span> : null}
                        </div>
                        <h1 className="h-1">{event.name}</h1>
                        {where ? <p className={styles.lede}>{where}</p> : null}
                    </div>
                    <Link href={`/tournaments/${event.id}/stack`} className={`btn btn-secondary ${styles.headBtn}`}><Icon name="plus" /> Add stack</Link>
                    <OpenDialog which="count" className={`btn btn-secondary ${styles.headBtn}`}><Icon name="camera" /> Count a stack photo</OpenDialog>
                    {event.result ? (
                        <Result event={event} />
                    ) : (
                        <Link href={`/tournaments/${event.id}/finish`} className={`btn btn-primary ${styles.headBtn}`}>{tournament ? 'Finish tournament' : 'Finish session'}</Link>
                    )}
                </header>
            </div>

            <div className={styles.columns}>
                <div className="stack gap-24">
                    <EventChart points={chartPoints(event, blinds)} start={event.starting_stack} reels={reels.map((r) => ({ id: r.id, title: r.title, at: r.createdAt }))} />
                    <Timeline eventId={event.id} items={timeline(event, blinds, reels, moments, counted)} multiDay={dayOf(event) > 1} />
                </div>
                <div className="stack gap-24">
                    <MakeCard event={event} story={story(event, live)} />
                    <Numbers event={event} played={played} />
                    <ChipsCard chips={chips} />
                </div>
            </div>
        </TournamentDialogs>
    );
}

function Result({ event }: { event: EventWithSnapshots }) {
    const net = netResult(event);
    const finish = finishLabel(event, false);
    return (
        <div className={styles.result}>
            <div className="stack gap-4">
                <span className="row gap-6">
                    <span className={`badge ${event.result === 'busted' ? '' : 'positive'}`}>{RESULT_LABEL[event.result!]}</span>
                    <span className={styles.resultText}>{finish.text}</span>
                </span>
                {net != null ? <span className={`num ${styles.resultNet} ${net > 0 ? 'positive' : net < 0 ? 'negative' : ''}`}>{money(net, event.currency, true)}</span> : null}
            </div>
            <Link href={`/tournaments/${event.id}/finish`} className="btn btn-secondary btn-s">Edit result</Link>
        </div>
    );
}

/** The chart's points: the starting stack (when it isn't the first stack logged), then every stack. */
function chartPoints(e: EventWithSnapshots, blinds: (number | null)[]): ChartPoint[] {
    const points: ChartPoint[] = e.stack_snapshots.map((s, i) => ({ at: s.created_at, value: s.total_value, bb: blinds[i] }));
    const first = e.stack_snapshots[0];
    if (e.starting_stack != null && first?.total_value !== e.starting_stack) {
        // Placed at the event's creation, but never after the first stack.
        const created = new Date(e.created_at).getTime();
        const at = first ? Math.min(created, new Date(first.created_at).getTime() - 60_000) : created;
        points.unshift({ at: new Date(at).toISOString(), value: e.starting_stack, bb: null });
    }
    return points;
}

/** Everything that happened, newest first, each with the blind in force then. */
function timeline(e: EventWithSnapshots, blinds: (number | null)[], reels: ReelDraft[], moments: Moment[], counted: Record<string, number>): TimelineItem[] {
    const snaps = e.stack_snapshots;
    const blindAt = (iso: string) => {
        const t = new Date(iso).getTime();
        let bb: number | null = null;
        snaps.forEach((s, i) => { if (new Date(s.created_at).getTime() <= t) bb = blinds[i]; });
        return blindLabel(bb);
    };
    const items: TimelineItem[] = [
        ...snaps.map((s, i): TimelineItem => ({
            id: s.id,
            kind: 'stack',
            at: s.created_at,
            blind: blindLabel(blinds[i]),
            title: `Stack · ${formatNumber(s.total_value)}`,
            detail: [
                s.source === 'scan' ? 'Counted from a photo' : 'Typed',
                counted[s.id] ? `${formatNumber(counted[s.id])} chips` : null,
                blinds[i] ? `${inBlinds(s.total_value, blinds[i]!)} BB` : null,
                s.players_remaining ? `${formatNumber(s.players_remaining)} left` : null,
                s.notes,
            ].filter(Boolean).join(' · '),
            image: s.photo_url,
            href: `/tournaments/${e.id}/stack?snapshot=${s.id}`,
        })),
        ...reels.map((r): TimelineItem => {
            const posted = Object.entries(r.posts).filter(([, p]) => p?.status === 'posted' || p?.status === 'sent').map(([k]) => POSTED_AS[k] ?? k);
            const state = posted.length ? `posted to ${posted.join(' and ')}`
                : r.status === 'needs_check' ? 'one card to check'
                : r.status === 'reading' || r.status === 'uploading' ? 'reading the hand'
                : r.status === 'failed' ? 'couldn’t read it'
                : r.exportPath ? 'exported' : 'draft';
            const d = r.clipDuration ? `${Math.floor(r.clipDuration / 60)}:${String(Math.round(r.clipDuration % 60)).padStart(2, '0')}` : null;
            return { id: r.id, kind: 'reel', at: r.createdAt, blind: blindAt(r.createdAt), title: r.title, detail: ['Hand reel', d, state].filter(Boolean).join(' · '), image: null, href: `/reels/${r.id}/edit` };
        }),
        ...moments.map((m): TimelineItem => ({
            id: m.id,
            kind: m.kind,
            at: m.created_at,
            blind: blindAt(m.created_at),
            title: m.kind === 'note' ? (m.body ?? '') : m.body || 'Photo',
            detail: m.kind === 'note' ? 'Note' : 'Photo',
            image: m.kind === 'photo' ? m.photo_url : null,
            href: m.kind === 'photo' ? m.photo_url : null,
        })),
    ];
    return items.sort((a, b) => b.at.localeCompare(a.at));
}

/** What the Stack story poster says. */
function story(e: EventWithSnapshots, live: boolean): StoryData {
    const s = stackStats(e);
    const values = stackSeries(e);
    const peak = values.length ? Math.max(...values) : null;
    const finish = e.result ? finishLabel(e, false) : null;
    const net = netResult(e);
    const headline = e.result
        ? (e.game_type === 'tournament' && e.finish_place && e.result !== 'busted' ? finish!.text : net != null ? money(net, e.currency, true) : RESULT_LABEL[e.result])
        : formatNumber(s.stack);
    const sub = e.result
        ? [RESULT_LABEL[e.result], e.game_type === 'tournament' && e.finish_place && e.result !== 'busted' && net != null ? money(net, e.currency, true) : null].filter(Boolean).join(' · ')
        : [live ? 'Stack right now' : 'Last stack', s.bigBlind ? `${inBlinds(s.stack, s.bigBlind)} BB` : null].filter(Boolean).join(' · ');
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
        fileName: `${e.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tournament'}-stack-story.png`,
    };
}

function MakeCard({ event, story: data }: { event: EventWithSnapshots; story: StoryData }) {
    const recaps = isEnabled('tournamentRecaps');
    const day = dayOf(event);
    return (
        <section className={`card ${styles.side}`} aria-label="Make from this tournament">
            <h2 className="h-4">Make from this tournament</h2>
            <div className="stack gap-14">
                {recaps ? (
                    <div className={styles.make}>
                        <span className={`${styles.makeThumb} ${styles.thumbFilm}`}><Icon name="film" /></span>
                        <div className="grow stack">
                            <span className={styles.makeTitle}>Day {day} recap</span>
                            <span className={styles.makeSub}>Your hands from the day, in one reel</span>
                        </div>
                        <button type="button" className="btn btn-secondary btn-s" disabled>Soon</button>
                    </div>
                ) : null}
                <div className={styles.make}>
                    <span className={`${styles.makeThumb} ${styles.thumbStory}`}>
                        <Sparkline values={data.values.length ? data.values : [0, 0]} className={styles.thumbLine} label="Stack story preview" />
                    </span>
                    <div className="grow stack">
                        <span className={styles.makeTitle}>Stack story</span>
                        <span className={styles.makeSub}>Chart poster · 4:5</span>
                    </div>
                    <StackStory data={data} />
                </div>
                {recaps ? (
                    <div className={styles.make}>
                        <span className={`${styles.makeThumb} ${styles.thumbEmpty}`} />
                        <div className="grow stack">
                            <span className={styles.makeTitle}>Day {day} vlog</span>
                            <span className={styles.makeSub}>Clips from the day, cut together</span>
                        </div>
                        <button type="button" className="btn btn-secondary btn-s" disabled>Soon</button>
                    </div>
                ) : null}
            </div>
        </section>
    );
}

function Numbers({ event, played }: { event: EventWithSnapshots; played: number | null }) {
    const s = stackStats(event);
    const best = event.stack_snapshots.length ? Math.max(...event.stack_snapshots.map((x) => x.total_value)) : null;
    const cells: [string, string][] = [
        [s.bigBlind ? inBlinds(s.stack, s.bigBlind) : '—', 'Big blinds'],
        [s.avg ? formatNumber(Math.round(s.avg)) : '—', 'Avg stack'],
        [s.players ? `${formatNumber(s.players)}${s.field ? ` / ${formatNumber(s.field)}` : ''}` : '—', 'Players left'],
        [played ? formatDuration(played) : '—', 'Played'],
        [formatNumber(event.stack_snapshots.length), 'Stacks logged'],
        [best != null ? formatNumber(best) : '—', 'Best stack'],
    ];
    return (
        <section className={`card ${styles.side}`} aria-label="Numbers">
            <h2 className="h-4">Numbers</h2>
            <dl className={styles.numbers}>
                {cells.map(([v, l]) => (
                    <div key={l}>
                        <dt>{l}</dt>
                        <dd className="num">{v}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

function ChipsCard({ chips }: { chips: EventChip[] }) {
    return (
        <section className={`card ${styles.side}`} aria-label="Chips in play">
            <div className="row">
                <h2 className="h-4 grow">Chips in play</h2>
                <OpenDialog which="chips" className="link">{chips.length ? 'Edit chips' : 'Add chips'}</OpenDialog>
            </div>
            {chips.length ? (
                <div className={styles.chips}>
                    {chips.map((c) => (
                        <div key={c.id} className={styles.chip}>
                            <ChipDisc color={c.color} colorName={c.color_name} size={36} title={[c.color_name, formatNumber(c.value)].filter(Boolean).join(' · ')} />
                            <span className="num">{abbreviate(c.value)}</span>
                        </div>
                    ))}
                </div>
            ) : null}
            <p className="body-s">
                {chips.length
                    ? 'Used to read your stack photos. New colour in play? Add it here.'
                    : 'Add the values and colours in play, and you can count a stack from a photo.'}
            </p>
        </section>
    );
}
