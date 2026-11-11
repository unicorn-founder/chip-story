// src/app/(studio)/tournaments/page.tsx
//
// Tournaments (Figma 253:4534): lifetime numbers across every finished event,
// the event being played right now, and every result grouped by month, with
// how many hand reels came out of each. Filters (game type, year) live in the
// URL. The numbers follow the phone's rules (lib/events.ts lifetimeStats,
// pickLiveEvent), so both apps show the same figures.

import Link from 'next/link';
import type { Metadata } from 'next';
import { listEvents } from '@/lib/data/events';
import { listReels } from '@/lib/data/reels';
import { GAME_LABEL, isLive, lifetimeStats, netResult, pickLiveEvent, stackStats, type EventWithSnapshots, type GameType } from '@/lib/events';
import { formatNumber, inBlinds, money, ordinal } from '@/lib/format';
import { Icon } from '@/components/ui/Icon';
import { Empty } from '@/components/ui/primitives';
import { Sparkline } from '@/components/tournaments/Sparkline';
import { YearSelect } from '@/components/tournaments/YearSelect';
import { blindLabel, dayOf, eventDay, finishLabel, plural, shortDay, stackSeries } from '@/components/tournaments/lib';
import { getMoments } from './data';
import styles from './page.module.css';

export const metadata: Metadata = { title: 'Tournaments' };

const TYPES: { key: GameType | 'all'; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'tournament', label: 'Tournaments' },
    { key: 'cash', label: 'Cash' },
    { key: 'home', label: 'Home games' },
];

/** Rows shown before "Show N more". */
const PAGE = 20;

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });

export default async function TournamentsPage({ searchParams }: PageProps<'/tournaments'>) {
    const sp = await searchParams;
    const param = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
    const [events, { reels }] = await Promise.all([listEvents(), listReels()]);

    if (events.length === 0) {
        return (
            <>
                <Head />
                <Empty icon="trophy" title="No tournaments yet">
                    Start one to track your stack as you play, or add a result you already have. Hand reels you make from it land here too.
                </Empty>
            </>
        );
    }

    const reelCount = new Map<string, number>();
    for (const r of reels) if (r.eventId) reelCount.set(r.eventId, (reelCount.get(r.eventId) ?? 0) + 1);

    const live = pickLiveEvent(events);
    const liveMoments = live ? await getMoments([live.id]) : [];

    // Filters.
    const type = (TYPES.find((t) => t.key === param('type'))?.key ?? 'all') as GameType | 'all';
    const thisYear = new Date().getUTCFullYear();
    const yearOf = (e: EventWithSnapshots) => Number(eventDay(e).slice(0, 4));
    const years = [...new Set(events.map(yearOf))].sort((a, b) => b - a);
    const asked = param('year');
    const year = asked === 'all' ? 'all'
        : asked && years.includes(Number(asked)) ? asked
        : years.includes(thisYear) ? String(thisYear) : 'all';
    const rows = events
        .filter((e) => type === 'all' || e.game_type === type)
        .filter((e) => year === 'all' || yearOf(e) === Number(year))
        .sort((a, b) => eventDay(b).localeCompare(eventDay(a)) || b.created_at.localeCompare(a.created_at));
    const showAll = param('more') === '1';
    const shown = showAll ? rows : rows.slice(0, PAGE);

    const months: { key: string; label: string; events: EventWithSnapshots[] }[] = [];
    for (const e of shown) {
        const key = eventDay(e).slice(0, 7);
        let group = months[months.length - 1];
        if (group?.key !== key) {
            const d = new Date(`${key}-15T12:00:00Z`);
            group = { key, label: `${MONTH.format(d)}${d.getUTCFullYear() !== thisYear ? ` ${d.getUTCFullYear()}` : ''}`, events: [] };
            months.push(group);
        }
        group.events.push(e);
    }

    const query: Record<string, string> = {};
    if (type !== 'all') query.type = type;
    if (year !== String(thisYear)) query.year = year;
    const href = (patch: Record<string, string | null>) => {
        const next = new URLSearchParams(query);
        for (const [k, v] of Object.entries(patch)) {
            if (v == null) next.delete(k);
            else next.set(k, v);
        }
        const s = next.toString();
        return s ? `/tournaments?${s}` : '/tournaments';
    };

    return (
        <>
            <Head />
            <Lifetime events={events} />
            {live ? <LiveCard event={live} reels={reelCount.get(live.id) ?? 0} photos={liveMoments.filter((m) => m.kind === 'photo').length} /> : null}

            <div className="stack gap-20">
                <div className={`row gap-8 ${styles.filters}`}>
                    {TYPES.map((t) => (
                        <Link key={t.key} href={href({ type: t.key === 'all' ? null : t.key, more: null })} className="pill" aria-current={type === t.key ? 'true' : undefined} scroll={false}>
                            {t.label}
                        </Link>
                    ))}
                    <div className="grow" />
                    <YearSelect years={years} value={year} query={query} className={styles.year} />
                </div>

                <div className={`card ${styles.table}`} role="table" aria-label="Results">
                    <div className={`${styles.tr} ${styles.thead}`} role="row">
                        {['Event', 'Date', 'Buy-in', 'Finish', 'Net', 'Reels'].map((h) => <span key={h} className="overline muted" role="columnheader">{h}</span>)}
                        <span role="columnheader"><span className="sr-only">Open</span></span>
                    </div>
                    {months.length === 0 ? (
                        <div className={styles.none}>Nothing here for these filters.</div>
                    ) : months.map((m) => (
                        <div key={m.key} role="rowgroup">
                            <div className={styles.month} role="row"><span role="rowheader">{m.label}</span></div>
                            {m.events.map((e) => <ResultRow key={e.id} event={e} reels={reelCount.get(e.id) ?? 0} />)}
                        </div>
                    ))}
                    {!showAll && rows.length > PAGE ? (
                        <Link href={href({ more: '1' })} className={styles.more} scroll={false}>
                            Show {formatNumber(rows.length - PAGE)} more{year !== 'all' ? ` from ${year}` : ''}
                        </Link>
                    ) : null}
                </div>
            </div>
        </>
    );
}

function Head() {
    return (
        <header className="page-head">
            <div className="titles">
                <span className="overline">Tournaments</span>
                <h1 className="h-1">Tournaments</h1>
                <p className={styles.lede}>Every event you’ve played, and the stories in them.</p>
            </div>
            <Link href="/tournaments/new?past=1" className={`btn btn-secondary ${styles.headBtn}`}>Add a past result</Link>
            <Link href="/tournaments/new" className={`btn btn-primary ${styles.headBtn}`}><Icon name="plus" /> Start a tournament</Link>
        </header>
    );
}

function Lifetime({ events }: { events: EventWithSnapshots[] }) {
    const s = lifetimeStats(events);
    const tone = (n: number) => (n > 0 ? 'positive' : n < 0 ? 'negative' : '');
    const byType = (['tournament', 'cash', 'home'] as const)
        .map((t) => [t, events.filter((e) => e.game_type === t).length] as const)
        .filter(([, n]) => n > 0)
        .map(([t, n]) => (t === 'tournament' ? plural(n, 'tournament') : t === 'cash' ? `${formatNumber(n)} cash` : `${formatNumber(n)} home`));
    const best = events
        .filter((e) => e.game_type === 'tournament' && e.result && e.result !== 'busted' && e.finish_place)
        .sort((a, b) => a.finish_place! - b.finish_place! || (b.field_size ?? 0) - (a.field_size ?? 0))[0];

    const tiles: { label: string; value: string; sub: string; className?: string }[] = [
        {
            label: `Lifetime net · ${s.currency}`,
            value: s.finished ? money(s.net, s.currency, true) : '—',
            sub: s.finished ? `across ${formatNumber(s.finished)} finished` : 'No results yet',
            className: s.finished ? tone(s.net) : undefined,
        },
        {
            label: 'ROI',
            value: s.roi == null ? '—' : `${s.roi > 0 ? '+' : s.roi < 0 ? '−' : ''}${formatNumber(Math.abs(Math.round(s.roi)))}%`,
            sub: s.buyIns > 0 ? `on ${money(s.buyIns, s.currency)} in buy-ins` : 'Needs a finished event with a buy-in',
            className: s.roi == null ? undefined : tone(s.roi),
        },
        { label: 'Events', value: formatNumber(s.events), sub: byType.join(' · ') },
        {
            label: 'Cashes',
            value: formatNumber(s.cashes),
            sub: s.finished ? `${Math.round((s.cashes / s.finished) * 100)}% of ${formatNumber(s.finished)} finished` : 'No results yet',
        },
        {
            label: 'Best finish',
            value: best ? `${ordinal(best.finish_place!)}${best.field_size ? ` of ${formatNumber(best.field_size)}` : ''}` : '—',
            sub: best ? best.name : 'No finishes yet',
        },
    ];

    return (
        <section className={styles.tiles} aria-label="Lifetime">
            {tiles.map((t) => (
                <div key={t.label} className={`card ${styles.statTile}`}>
                    <span className="overline muted">{t.label}</span>
                    <span className={`num ${styles.statValue} ${t.className ?? ''}`}>{t.value}</span>
                    <span className={styles.statSub}>{t.sub}</span>
                </div>
            ))}
        </section>
    );
}

function LiveCard({ event, reels, photos }: { event: EventWithSnapshots; reels: number; photos: number }) {
    const s = stackStats(event);
    const scans = event.stack_snapshots.filter((x) => x.photo_url).length;
    const where = [
        event.location,
        event.buy_in != null ? money(event.buy_in, event.currency) : null,
        event.field_size ? `${formatNumber(event.field_size)} entries` : null,
    ].filter(Boolean).join(' · ');
    const under = [s.bigBlind ? `${inBlinds(s.stack, s.bigBlind)} BB` : null, s.players ? `${formatNumber(s.players)} left` : null].filter(Boolean).join(' · ');

    return (
        <section className={`card ${styles.live}`} aria-label="Playing now">
            <div className={styles.liveName}>
                <div className="row gap-8">
                    <span className="badge live">LIVE</span>
                    <span className="overline muted">{[`Day ${dayOf(event)}`, blindLabel(s.bigBlind)].filter(Boolean).join(' · ')}</span>
                </div>
                <Link href={`/tournaments/${event.id}`} className={styles.liveTitle}>{event.name}</Link>
                {where ? <span className={styles.liveWhere}>{where}</span> : null}
            </div>
            <div className={styles.liveStack}>
                <span className="num">{formatNumber(s.stack)}</span>
                {under ? <span>{under}</span> : null}
            </div>
            <Sparkline values={stackSeries(event)} className={styles.spark} />
            <div className={styles.liveSide}>
                <span>{[plural(reels, 'reel'), plural(event.stack_snapshots.length, 'stack'), plural(scans + photos, 'photo')].join(' · ')}</span>
                <div className="row gap-8">
                    <Link href={`/tournaments/${event.id}?count=1`} className="btn btn-secondary btn-s"><Icon name="camera" /> Snap stack</Link>
                    <Link href={`/tournaments/${event.id}`} className="btn btn-primary btn-s"><Icon name="arrow-right" /> Open</Link>
                </div>
            </div>
        </section>
    );
}

function ResultRow({ event: e, reels }: { event: EventWithSnapshots; reels: number }) {
    const live = isLive(e);
    const finish = finishLabel(e, live);
    const net = netResult(e);
    return (
        <Link href={`/tournaments/${e.id}`} className={`${styles.tr} ${styles.row}`} role="row">
            <span className={styles.event} role="cell">
                <span className={styles.eventName}>
                    <span className={styles.ellipsis}>{e.name}</span>
                    {live ? <span className={`badge live ${styles.liveBadge}`}>LIVE</span> : null}
                </span>
                <span className={styles.eventSub}>{[GAME_LABEL[e.game_type], e.location].filter(Boolean).join(' · ')}</span>
            </span>
            <span className={styles.cell} role="cell">{shortDay(eventDay(e))}</span>
            <span className={`num ${styles.cell}`} role="cell">{e.buy_in != null ? money(e.buy_in, e.currency) : <span className="text-3">—</span>}</span>
            <span className={`${styles.cell} ${styles[finish.tone]}`} role="cell">{finish.text}</span>
            <span className={`num ${styles.cell} ${net == null ? 'text-3' : net > 0 ? 'positive' : net < 0 ? 'negative' : ''}`} role="cell">
                {net == null ? '—' : money(net, e.currency, true)}
            </span>
            <span className={styles.cell} role="cell">
                {reels > 0 ? <span className={styles.reels}><Icon name="film" size={14} /> {reels}</span> : <span className="text-3">—</span>}
            </span>
            <span className={styles.arrow} role="cell" aria-hidden><Icon name="arrow-right" size={16} /></span>
        </Link>
    );
}
