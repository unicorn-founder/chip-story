'use client';

// src/components/studio/LibraryFilters.tsx
//
// The Reels library's tournament and sort menus. They live in the URL, like
// the state pills next to them, so a filtered library can be linked to and
// survives a refresh.

import { useRouter } from 'next/navigation';
import styles from './Library.module.css';

export type LibrarySort = 'newest' | 'oldest' | 'title';

export function LibraryFilters({ filter, event, sort, events }: {
    filter: string;
    event: string | null;
    sort: LibrarySort;
    events: { id: string; name: string }[];
}) {
    const router = useRouter();
    const go = (change: { event?: string | null; sort?: LibrarySort }) => {
        const next = { filter, event, sort, ...change };
        const q = new URLSearchParams();
        if (next.filter !== 'all') q.set('filter', next.filter);
        if (next.event) q.set('event', next.event);
        if (next.sort !== 'newest') q.set('sort', next.sort);
        router.push(q.size ? `/reels?${q}` : '/reels', { scroll: false });
    };
    return (
        <div className={`row gap-8 ${styles.menus}`}>
            <select className={`input ${styles.menu}`} aria-label="Tournament" value={event ?? ''} onChange={(e) => go({ event: e.target.value || null })}>
                <option value="">All tournaments</option>
                {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
            <select className={`input ${styles.menu}`} aria-label="Sort" value={sort} onChange={(e) => go({ sort: e.target.value as LibrarySort })}>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="title">By title</option>
            </select>
        </div>
    );
}
