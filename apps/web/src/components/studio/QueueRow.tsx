'use client';

// src/components/studio/QueueRow.tsx
//
// A row of the Studio home's Ready to check (Figma Web/Queue row, 222:104): the
// clip, its title and details, both hands when they're read, where it stands
// and what to do next. A clip this tab is still uploading or reading shows its
// live progress from the upload store.

import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { PlayingCard } from '@/components/ui/primitives';
import { GoProLink } from '@/components/ui/Upgrade';
import type { ReelStatus } from '@/lib/reel/types';
import { reread, useUploads, type UploadJob } from './upload-store';
import styles from './Home.module.css';

export interface QueueItem {
    id: string;
    title: string;
    status: ReelStatus;
    /** "0:48 · Main Event · read 2 h ago". */
    meta: string;
    near: (string | null)[];
    far: (string | null)[];
    unsure: number;
    /** An upload no tab has touched for an hour: it isn't coming. */
    stale: boolean;
    hasClip: boolean;
    /** The read was turned down because the Free plan's reads are used: Go Pro, or open it and tell us the hand. */
    limited?: boolean;
}

function livePill(job: UploadJob) {
    const pct = (f: number) => `${Math.round(f * 100)}%`;
    if (job.phase === 'waiting') return <span className="badge">Waiting</span>;
    if (job.step === 'uploading') return <span className="badge">Uploading · {pct(job.size ? job.loaded / job.size : 0)}</span>;
    if (job.step === 'frames') return <span className="badge">Preparing · {pct(job.frames)}</span>;
    return <span className="badge">Reading…</span>;
}

function pill(item: QueueItem) {
    switch (item.status) {
        case 'uploading': return item.stale ? <span className="badge negative">Upload stopped</span> : <span className="badge">Uploading</span>;
        case 'reading': return <span className="badge">Reading…</span>;
        case 'needs_check': return <span className="badge amber">{item.unsure ? `Check ${item.unsure} card${item.unsure === 1 ? '' : 's'}` : 'Check the cards'}</span>;
        case 'ready': return <span className="badge positive"><Icon name="check" /> Ready</span>;
        case 'failed': return item.limited ? <span className="badge amber">Free reads used</span> : <span className="badge negative">Couldn’t read</span>;
    }
}

export function QueueRow({ item }: { item: QueueItem }) {
    const job = useUploads().jobs.find((j) => j.draftId === item.id && (j.phase === 'waiting' || j.phase === 'working'));
    const href = `/reels/${item.id}/edit`;
    const hands = item.near.some(Boolean) || item.far.some(Boolean);
    return (
        <li className={styles.qrow}>
            <Link href={href} className={styles.qclip} aria-label={`Open ${item.title}`}><Icon name="play" /></Link>
            <div className="grow stack gap-4">
                <Link href={href} className={styles.qtitle}>{item.title}</Link>
                <span className={styles.qmeta}>{item.meta}</span>
            </div>
            {hands ? (
                <span className={styles.hands} aria-label="Both hands">
                    {item.near.slice(0, 2).map((c, i) => <PlayingCard key={`n${i}`} card={c} />)}
                    <span className={styles.vs}>vs</span>
                    {item.far.slice(0, 2).map((c, i) => <PlayingCard key={`f${i}`} card={c} />)}
                </span>
            ) : null}
            {job ? livePill(job) : pill(item)}
            {!job && (item.status === 'needs_check' || item.status === 'ready') ? <Link href={href} className="btn btn-secondary btn-s">Check</Link> : null}
            {!job && item.status === 'failed' && item.limited ? <><GoProLink className="btn btn-primary btn-s" /><Link href={href} className="btn btn-secondary btn-s">Open</Link></> : null}
            {!job && item.status === 'failed' && !item.limited && item.hasClip ? <button type="button" className="btn btn-secondary btn-s" onClick={() => reread(item.id, item.title)}>Try again</button> : null}
            {!job && item.status === 'failed' && !item.limited && !item.hasClip ? <Link href={href} className="btn btn-secondary btn-s">Open</Link> : null}
        </li>
    );
}
