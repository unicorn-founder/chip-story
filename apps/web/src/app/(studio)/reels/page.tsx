// src/app/(studio)/reels/page.tsx
//
// The Reels library (Figma "Web · Reels", 252:4169; with images, 382:6268):
// every hand reel and every image made from a tournament (Stack stories and
// Stack updates kept in the stills bucket), filtered by where a reel stands
// (drafts, posted, exported but not posted), by images, and by tournament,
// sorted, and grouped "This week" then by month. The filters live in the URL.
// Selecting, hover actions, the bulk bar and the image viewer are in
// components/studio/ReelsLibrary.tsx; the writes in ./actions.ts.

import Link from 'next/link';
import { listReels } from '@/lib/data/reels';
import { listEvents } from '@/lib/data/events';
import { libraryStills, listStills } from '@/lib/data/stills';
import type { LibraryStill } from '@/lib/stills';
import { reelState, type ReelDraft } from '@/lib/reel/types';
import { Icon } from '@/components/ui/Icon';
import { Banner, Empty } from '@/components/ui/primitives';
import { ReelsLibrary, type LibraryGroup, type LibraryItem } from '@/components/studio/ReelsLibrary';
import { LibraryFilters, type LibrarySort } from '@/components/studio/LibraryFilters';
import { UploadButton } from '@/components/studio/UploadButton';
import { reelMeta } from '@/components/studio/ReelCard';
import { stillMeta } from '@/components/studio/StillCard';
import styles from '@/components/studio/Library.module.css';

export const metadata = { title: 'Reels' };

const FILTERS = { all: 'All', drafts: 'Drafts', posted: 'Posted', exported: 'Exported, not posted', images: 'Images' } as const;
type Filter = keyof typeof FILTERS;
const STATE: Record<Exclude<Filter, 'all' | 'images'>, ReturnType<typeof reelState>> = { drafts: 'draft', posted: 'posted', exported: 'exported' };

/** A reel or an image, with what it's sorted and grouped by. */
type Entry = { at: string; title: string; eventId: string | null } & ({ reel: ReelDraft; still?: never } | { still: LibraryStill; reel?: never });

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const renderedAt = () => Date.now();

/** "This week" (since Monday), then a group per month: "Earlier in November", "October", "October 2025". */
function group(entries: Entry[], now: number): { label: string; entries: Entry[] }[] {
    const today = new Date(now);
    const monday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
    const groups: { label: string; entries: Entry[] }[] = [];
    for (const r of entries) {
        const at = new Date(r.at);
        let label: string;
        if (at.getTime() >= monday) label = 'This week';
        else {
            const month = at.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
            const sameYear = at.getUTCFullYear() === today.getUTCFullYear();
            label = sameYear && at.getUTCMonth() === today.getUTCMonth() ? `Earlier in ${month}` : sameYear ? month : `${month} ${at.getUTCFullYear()}`;
        }
        const last = groups[groups.length - 1];
        if (last?.label === label) last.entries.push(r);
        else groups.push({ label, entries: [r] });
    }
    return groups;
}

export default async function ReelsPage({ searchParams }: PageProps<'/reels'>) {
    const sp = await searchParams;
    const filterParam = one(sp.filter);
    const filter: Filter = filterParam && filterParam in FILTERS ? (filterParam as Filter) : 'all';
    const sortParam = one(sp.sort);
    const sort: LibrarySort = sortParam === 'oldest' || sortParam === 'title' ? sortParam : 'newest';
    const [{ reels, missing }, events, rows] = await Promise.all([listReels({ limit: 200 }), listEvents(), listStills()]);
    const stills = await libraryStills(rows, events);
    const eventParam = one(sp.event);
    const event = eventParam && events.some((e) => e.id === eventParam) ? eventParam : null;
    const now = renderedAt();

    const count = (f: Filter) => (f === 'all' ? reels.length + stills.length : f === 'images' ? stills.length : reels.filter((r) => reelState(r) === STATE[f]).length);
    const entries: Entry[] = [
        ...(filter === 'images' ? [] : reels.filter((r) => filter === 'all' || reelState(r) === STATE[filter]).map((reel) => ({ at: reel.updatedAt, title: reel.title, eventId: reel.eventId, reel }))),
        ...(filter === 'all' || filter === 'images' ? stills.map((still) => ({ at: still.createdAt, title: still.title, eventId: still.eventId, still })) : []),
    ];
    const shown = entries
        .filter((x) => !event || x.eventId === event)
        .sort((a, b) => (sort === 'title' ? a.title.localeCompare(b.title) : sort === 'oldest' ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)));
    const item = (x: Entry): LibraryItem => (x.reel ? { kind: 'reel', reel: x.reel, meta: reelMeta(x.reel, now) } : { kind: 'still', still: x.still, meta: stillMeta(x.still, now) });
    const groups: LibraryGroup[] = (sort === 'title' ? [{ label: null, entries: shown }] : group(shown, now))
        .map((g) => ({ label: g.label, items: g.entries.map(item) }));
    // Images only get a pill once there are some.
    const pills = (Object.keys(FILTERS) as Filter[]).filter((f) => f !== 'images' || stills.length > 0 || filter === 'images');

    const href = (f: Filter) => {
        const q = new URLSearchParams();
        if (f !== 'all') q.set('filter', f);
        if (event) q.set('event', event);
        if (sort !== 'newest') q.set('sort', sort);
        return q.size ? `/reels?${q}` : '/reels';
    };
    const summary = [
        `${reels.length} reel${reels.length === 1 ? '' : 's'}`,
        stills.length ? `${stills.length} image${stills.length === 1 ? '' : 's'}` : null,
        `${count('drafts')} draft${count('drafts') === 1 ? '' : 's'}`,
        `${count('posted')} posted`,
    ].filter(Boolean).join(' · ');

    return (
        <>
            <header className="page-head">
                <div className="titles">
                    <span className="overline">Library</span>
                    <h1 className="h-display">Reels</h1>
                    <p className="body-l">{reels.length || stills.length ? summary : 'Every hand you upload becomes a reel here.'}</p>
                </div>
                <UploadButton className={`btn btn-secondary btn-l ${styles.headBtn}`}><Icon name="upload" /> Upload clip</UploadButton>
                <UploadButton className={`btn btn-primary btn-l ${styles.headBtn}`}><Icon name="plus" /> New reel</UploadButton>
            </header>

            {process.env.NODE_ENV === 'development' && missing ? (
                <Banner kind="warning" title="The reels table isn’t there yet">
                    Apply supabase/app/migrations/20261110120000_web_studio.sql to the Chip Story App project. Until then the library stays empty.
                </Banner>
            ) : null}

            {reels.length || stills.length ? (
                <>
                    <div className={styles.toolbar}>
                        <nav className="row gap-8 grow" aria-label="Show" style={{ flexWrap: 'wrap' }}>
                            {pills.map((f) => (
                                <Link key={f} href={href(f)} scroll={false} className="pill" aria-current={filter === f ? 'true' : undefined}>
                                    {FILTERS[f]} <span className="count">{count(f)}</span>
                                </Link>
                            ))}
                        </nav>
                        <LibraryFilters filter={filter} event={event} sort={sort} events={events.map((e) => ({ id: e.id, name: e.name }))} />
                    </div>
                    {shown.length ? (
                        <ReelsLibrary groups={groups} events={events.map((e) => ({ id: e.id, name: e.name }))} />
                    ) : (
                        filter === 'images' ? (
                            <Empty icon="image" title="No images here" action={<Link href="/reels" className="btn btn-secondary btn-s">Show everything</Link>}>
                                {event ? 'Nothing made from this tournament yet. Stack stories and Stack updates you make on its page show up here.' : 'Stack stories and Stack updates you make on a tournament’s page show up here.'}
                            </Empty>
                        ) : (
                            <Empty icon="film" title="No reels here" action={<Link href="/reels" className="btn btn-secondary btn-s">Show all reels</Link>}>
                                {event ? 'Nothing in this tournament matches. Try another filter.' : 'Nothing matches this filter yet.'}
                            </Empty>
                        )
                    )}
                </>
            ) : (
                <Empty
                    icon="film"
                    title="No reels yet"
                    dashed
                    action={<UploadButton className="btn btn-primary"><Icon name="upload" /> Choose a video</UploadButton>}
                >
                    Drop a hand clip anywhere on this page, or choose one. We read the cards and it lands here as a reel.
                </Empty>
            )}
        </>
    );
}
