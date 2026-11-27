// src/app/(studio)/page.tsx
//
// The Studio home (Figma "Web · Studio — Home", 224:26; first run 244:1072;
// with Post from today, 380:6013): the greeting, the drop zone, the live
// tournament with what to post from it, the hands waiting for a check, the
// posting rhythm, and the latest reels. Everything here is read from
// reel_drafts, events and event_stills through the user's session; the drop
// zone and the rows that are uploading are live from this tab's upload store.

import Link from 'next/link';
import { getViewer } from '@/lib/session';
import { isEnabled } from '@/lib/flags';
import { isUpgradeMessage } from '@/lib/backend';
import { listReels } from '@/lib/data/reels';
import { listEvents } from '@/lib/data/events';
import { listStills } from '@/lib/data/stills';
import type { Still } from '@/lib/stills';
import { pickLiveEvent, stackStats, type EventWithSnapshots } from '@/lib/events';
import { formatDay, formatNumber, inBlinds } from '@/lib/format';
import { clock, face, unsure } from '@/lib/reel/hand';
import { reelState, type ReelDraft } from '@/lib/reel/types';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import { LocalTime } from '@/components/LocalTime';
import { StackChart } from '@/components/StackChart';
import { DropZone } from '@/components/studio/DropZone';
import { isDemo } from '@/lib/demo';
import { Greeting } from '@/components/studio/Greeting';
import { QueueRow, type QueueItem } from '@/components/studio/QueueRow';
import { ReelCard, ago, reelMeta } from '@/components/studio/ReelCard';
import { ResumeReads } from '@/components/studio/ResumeReads';
import { Rhythm, type Post } from '@/components/studio/Rhythm';
import { postPlan, type PostPlan } from '@/components/tournaments/post-plan';
import styles from './page.module.css';

const RECENT = { all: 'All', drafts: 'Drafts', posted: 'Posted' } as const;
type RecentFilter = keyof typeof RECENT;

/** Waiting on the user: being read, read and unchecked, failed, or read and never exported. */
const isQueued = (r: ReelDraft) => r.status !== 'ready' || (!r.exportPath && !r.exportedAt);

/** What Last 7 days counts: reels exported, and Stack stories and Stack updates saved. */
const posts = (reels: ReelDraft[], stills: Still[]): Post[] => [
    ...reels.flatMap((r) => (r.exportedAt ? [{ at: r.exportedAt, kind: 'reel' as const }] : [])),
    ...stills.map((s) => ({ at: s.created_at, kind: s.kind })),
];

/** The time a page renders at; outside the component so it reads as the one impure call it is. */
const renderedAt = () => Date.now();

function queueItem(r: ReelDraft, eventName: string | undefined, now: number): QueueItem {
    const when = r.status === 'uploading' ? `started ${ago(r.createdAt, now)}`
        : r.status === 'reading' ? `sent ${ago(r.updatedAt, now)}`
        : r.status === 'failed' ? `tried ${ago(r.updatedAt, now)}`
        : `read ${ago(r.updatedAt, now)}`;
    return {
        id: r.id,
        title: r.title,
        status: r.status,
        meta: [r.clipDuration ? clock(r.clipDuration) : null, eventName, when].filter(Boolean).join(' · '),
        near: r.read?.near.map(face) ?? [],
        far: r.read?.far.map(face) ?? [],
        unsure: r.read ? unsure(r.read).length : 0,
        stale: r.status === 'uploading' && now - new Date(r.updatedAt).getTime() > 3_600_000,
        hasClip: !!r.clipPath,
        limited: r.status === 'failed' && isUpgradeMessage(r.readError),
    };
}

function greetingLine(reels: ReelDraft[], firstRun: boolean): string {
    if (firstRun) return 'Drop a hand clip below. The first read takes about a minute.';
    const waiting = reels.filter((r) => r.status === 'needs_check' || (r.status === 'ready' && !r.exportPath && !r.exportedAt)).length;
    const reading = reels.filter((r) => r.status === 'uploading' || r.status === 'reading').length;
    const more = reading ? ` ${reading} more ${reading === 1 ? 'is' : 'are'} being read.` : '';
    if (waiting) return `${waiting} hand${waiting === 1 ? ' is' : 's are'} read and waiting for a check.${more}`;
    if (reading) return `${reading} hand${reading === 1 ? ' is' : 's are'} being read. It usually takes under a minute.`;
    return 'Nothing waiting. Drop a clip whenever you have one.';
}

export default async function StudioHome({ searchParams }: PageProps<'/'>) {
    const { recent, upload } = await searchParams;
    const filter: RecentFilter = recent === 'drafts' || recent === 'posted' ? recent : 'all';
    const [viewer, { reels, missing }, events, stills] = await Promise.all([getViewer(), listReels({ limit: 200 }), listEvents(), listStills()]);
    const live = pickLiveEvent(events);
    const templates = isEnabled('templates');
    const now = renderedAt();

    const firstRun = reels.length === 0 && !live;
    const eventName = new Map(events.map((e) => [e.id, e.name]));
    const queue = reels.filter(isQueued).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const recentReels = reels.filter((r) => filter === 'all' || reelState(r) === (filter === 'drafts' ? 'draft' : 'posted')).slice(0, 5);
    const firstName = viewer?.name.trim().split(/\s+/)[0] ?? 'there';

    return (
        <>
            <ResumeReads />
            <Greeting firstName={firstName} firstRun={firstRun} line={greetingLine(reels, firstRun)} />

            {process.env.NODE_ENV === 'development' && missing ? (
                <Banner kind="warning" title="The reels table isn’t there yet">
                    Apply supabase/app/migrations/20261110120000_web_studio.sql to the Chip Story App project. Until then nothing you upload can be saved.
                </Banner>
            ) : null}

            <div className={styles.row}>
                {/* /?upload=1: Welcome's "Drop your first hand clip" opens the picker here. */}
                <DropZone autoOpen={upload === '1'} demo={isDemo()} sample={firstRun && !isDemo()} />
                {live ? <LiveCard event={live} reels={reels} plan={postPlan(live, reels.filter((r) => r.eventId === live.id), stills.filter((s) => s.event_id === live.id))} /> : <NoTournament />}
            </div>

            <div className={styles.row}>
                <section className="stack gap-12" aria-labelledby="queue-title">
                    <div className={styles.sectionHead}>
                        <h2 id="queue-title" className="h-3">Ready to check</h2>
                        {queue.length ? <span className={styles.count}>{queue.length}</span> : null}
                        <span className="grow" />
                        {queue.length ? <Link href="/reels?filter=drafts" className="link">See all</Link> : null}
                    </div>
                    {queue.length ? (
                        <ul className="card divide">
                            {queue.slice(0, 3).map((r) => <QueueRow key={r.id} item={queueItem(r, r.eventId ? eventName.get(r.eventId) : undefined, now)} />)}
                        </ul>
                    ) : (
                        <div className={`card ${styles.empty}`}>
                            <span className="tile"><Icon name="upload" /></span>
                            <div style={{ fontSize: 15, fontWeight: 600 }}>Nothing to check yet</div>
                            <p className="body-s" style={{ maxWidth: 320 }}>Clips you drop land here while we read them. Most hands take under a minute.</p>
                        </div>
                    )}
                </section>
                <Rhythm posts={posts(reels, stills)} />
            </div>

            <section className="stack gap-12" aria-labelledby="recent-title">
                <div className={styles.sectionHead}>
                    <h2 id="recent-title" className="h-3">Recent reels</h2>
                    <span className="grow" />
                    {reels.length ? (
                        <nav className="row gap-6" aria-label="Show">
                            {(Object.keys(RECENT) as RecentFilter[]).map((k) => (
                                <Link key={k} href={k === 'all' ? '/' : `/?recent=${k}`} scroll={false} className="pill" aria-current={filter === k ? 'true' : undefined}>{RECENT[k]}</Link>
                            ))}
                        </nav>
                    ) : null}
                </div>
                {recentReels.length ? (
                    <div className={styles.reels}>
                        {recentReels.map((r) => <ReelCard key={r.id} reel={r} meta={reelMeta(r, now)} href={`/reels/${r.id}/edit`} />)}
                    </div>
                ) : reels.length ? (
                    <div className={`card ${styles.empty}`}>
                        <div style={{ fontSize: 15, fontWeight: 600 }}>{filter === 'posted' ? 'Nothing posted yet' : 'No drafts'}</div>
                        <p className="body-s">{filter === 'posted' ? 'Reels you post show up here.' : 'Every reel is exported. Nice.'}</p>
                    </div>
                ) : (
                    <div className={styles.firstReels}>
                        <div className={styles.ghosts} aria-hidden><span /><span /><span /></div>
                        <div className="stack gap-8">
                            <h3 className="h-3" style={{ fontSize: 20 }}>Your reels show up here</h3>
                            <p className="body-s" style={{ fontSize: 14, color: 'var(--text-2)' }}>
                                {templates
                                    ? 'Drop a hand clip above. Or start from a template: a hand reel, a stack story or a chip count.'
                                    : 'Drop a hand clip above. Each one becomes a reel you can cut for Reels, Shorts and TikTok.'}
                            </p>
                            {templates ? <Link href="/templates" className="btn btn-secondary" style={{ alignSelf: 'flex-start', marginTop: 8 }}><Icon name="template" /> Browse templates</Link> : null}
                        </div>
                    </div>
                )}
            </section>
        </>
    );
}

// ---- The live tournament -------------------------------------------------------

type Entry = { key: string; icon: IconName; title: string; at: string; detail: string | null; value: string };

function timeline(event: EventWithSnapshots, reels: ReelDraft[]): Entry[] {
    const stacks: Entry[] = event.stack_snapshots.map((s) => ({
        key: `s${s.id}`,
        icon: s.source === 'scan' ? 'camera' : 'chart-line',
        title: s.source === 'scan' ? 'Stack photo' : 'Stack update',
        at: s.created_at,
        detail: s.big_blind ? `BB ${formatNumber(s.big_blind)}` : null,
        value: formatNumber(s.total_value),
    }));
    const hands: Entry[] = reels.filter((r) => r.eventId === event.id).map((r) => ({
        key: `r${r.id}`, icon: 'film', title: 'Hand reel', at: r.createdAt, detail: null, value: r.title,
    }));
    return [...stacks, ...hands].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 2);
}

function LiveCard({ event, reels, plan }: { event: EventWithSnapshots; reels: ReelDraft[]; plan: PostPlan }) {
    const s = stackStats(event);
    const change = s.delta != null && s.prev?.total_value ? (s.delta / s.prev.total_value) * 100 : null;
    const left = s.players && s.field ? `${formatNumber(s.players)} of ${formatNumber(s.field)} left` : s.players ? `${formatNumber(s.players)} left` : null;
    const entries = timeline(event, reels);
    return (
        <section className={`card ${styles.live}`} aria-label="Live tournament">
            <div className="row gap-8">
                <span className="overline muted grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {[event.location, event.date ? formatDay(event.date) : null].filter(Boolean).join(' · ') || 'Tournament'}
                </span>
                <span className="badge live">LIVE</span>
            </div>
            <div className="stack gap-4">
                <Link href={`/tournaments/${event.id}`} className="h-3" style={{ fontSize: 20, lineHeight: '26px' }}>{event.name}</Link>
                {left ? <span className="body-s">{left}</span> : null}
            </div>
            <div className={styles.figure}>
                <span className={`num ${styles.big}`}>{formatNumber(s.stack)}</span>
                {s.bigBlind ? <span className="text-2" style={{ fontSize: 13 }}>{inBlinds(s.stack, s.bigBlind)} BB</span> : null}
                {change != null && Math.round(change) !== 0 ? (
                    <span className={`badge ${change > 0 ? 'positive' : 'negative'}`}>{change > 0 ? '+' : '−'}{Math.abs(Math.round(change))}%</span>
                ) : null}
            </div>
            {s.series.length > 1 ? <div className={styles.chart}><StackChart values={s.series} start={event.starting_stack} /></div> : null}
            {entries.length ? (
                <ul className="stack gap-10">
                    {entries.map((e) => (
                        <li key={e.key} className={styles.entry}>
                            <span className="tile" style={{ width: 28, height: 28, borderRadius: 8 }}><Icon name={e.icon} style={{ width: 15, height: 15 }} /></span>
                            <span className="grow stack">
                                <span style={{ fontSize: 14, fontWeight: 600 }}>{e.title}</span>
                                <span className={styles.entryMeta}>{e.detail ? `${e.detail} · ` : ''}<LocalTime iso={e.at} /></span>
                            </span>
                            <span className={styles.entryValue}>{e.value}</span>
                        </li>
                    ))}
                </ul>
            ) : null}
            <PostStrip eventId={event.id} plan={plan} />
            <div className="row gap-8" style={{ flexWrap: 'wrap', marginTop: 'auto' }}>
                <Link href={`/tournaments/${event.id}?count=1`} className="btn btn-secondary btn-s"><Icon name="camera" /> Snap stack</Link>
            </div>
        </section>
    );
}

/**
 * What to post from the live tournament, in one line (Figma 380:6013): how
 * many are waiting, how many are out, and their names; the whole strip opens
 * the tournament at its Post from today card. All out → one quiet line;
 * nothing to suggest yet → nothing.
 */
function PostStrip({ eventId, plan }: { eventId: string; plan: PostPlan }) {
    if (!plan.rows.length) return null;
    const total = plan.rows.length;
    const todo = plan.rows.filter((r) => !r.done);
    const href = `/tournaments/${eventId}#post`;
    if (!todo.length) {
        return (
            <Link href={href} className={`${styles.strip} ${styles.stripDone}`}>
                <span className={styles.stripTick} aria-hidden><Icon name="check" size={12} /></span>
                <span className="grow">{total === 1 ? 'It’s posted' : `All ${total} posted`} from {plan.from}</span>
                <Icon name="arrow-right" size={16} />
            </Link>
        );
    }
    const done = total - todo.length;
    const names = todo.map((r) => (r.kind === 'hand' ? r.title : r.kind === 'story' ? 'Stack story' : 'Stack update'));
    return (
        <Link href={href} className={styles.strip}>
            <span className={styles.stripHead}>
                <span className={styles.stripTitle}>{todo.length} to post from {plan.from}</span>
                <span className={`num ${styles.stripCount}`}>{done} of {total} posted</span>
                <Icon name="arrow-right" size={16} />
            </span>
            <span className={styles.stripBar} aria-hidden>
                {total > 6 ? <span style={{ flex: 'none', width: `${(done / total) * 100}%` }} data-on /> : Array.from({ length: total }, (_, i) => <span key={i} data-on={i < done || undefined} />)}
            </span>
            <span className={styles.stripNames}>{names.join(' · ')}</span>
        </Link>
    );
}

function NoTournament() {
    return (
        <section className={`card ${styles.live} ${styles.noLive}`} aria-label="Tournament">
            <span className="tile"><Icon name="trophy" /></span>
            <div style={{ fontSize: 15, fontWeight: 600 }}>No tournament running</div>
            <p className="body-s" style={{ maxWidth: 300 }}>Start one and every hand, stack and photo lands on its timeline as you play.</p>
            <Link href="/tournaments/new" className="btn btn-secondary btn-s"><Icon name="plus" /> Start a tournament</Link>
        </section>
    );
}
