// src/components/studio/ReelCard.tsx
//
// Figma Web/Reel card (222:86). The card draws the reel: its 9:16 frame (a
// still of the clip when the reel has one, ReelDoc.poster, else dark) with its
// hook, the board and the filmer's hand from the read, the clip's length, and
// under it the title and where the reel stands. Server-safe: the Studio home
// renders it as it is; the library adds its hover actions and selection on top.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { PlayingCard } from '@/components/ui/primitives';
import { Icon } from '@/components/ui/Icon';
import { boardAt, clock, equityAt, hookOf, seats, unsure } from '@/lib/reel/hand';
import { reelState, type ReelDraft } from '@/lib/reel/types';
import styles from './ReelCard.module.css';

const PLATFORM_SHORT: Record<string, string> = { tiktok: 'TikTok', youtube: 'Shorts', instagram: 'Reels' };

/** "just now", "12 min ago", "2 h ago", "yesterday", "4 days ago", "Oct 28". */
export function ago(iso: string, now: number): string {
    const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    if (d === 1) return 'yesterday';
    if (d < 7) return `${d} days ago`;
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export type MetaTone = 'muted' | 'accent' | 'amber' | 'negative';

/** Where a reel stands, in the words under its card: "Posted · TikTok, Shorts", "Draft · edited 2 h ago". */
export function reelMeta(r: ReelDraft, now: number): { text: string; tone: MetaTone } {
    switch (r.status) {
        case 'uploading': return { text: 'Uploading', tone: 'accent' };
        case 'reading': return { text: 'Reading the cards', tone: 'accent' };
        case 'failed': return { text: 'Couldn’t read · fill in the cards', tone: 'negative' };
        case 'needs_check': {
            const n = r.read ? unsure(r.read).length : 0;
            return { text: n ? `Check ${n} card${n === 1 ? '' : 's'}` : 'Check the cards', tone: 'amber' };
        }
        default:
            break;
    }
    const state = reelState(r);
    if (state === 'posted') {
        const where = Object.entries(r.posts).filter(([, p]) => p?.status === 'posted' || p?.status === 'sent').map(([k]) => PLATFORM_SHORT[k] ?? k);
        return { text: `Posted · ${where.join(', ')}`, tone: 'muted' };
    }
    if (state === 'exported') return { text: r.origin === 'phone' ? 'From your phone · exported' : 'Exported · not posted', tone: 'muted' };
    return { text: r.origin === 'phone' ? `From your phone · edited ${ago(r.updatedAt, now)}` : `Draft · edited ${ago(r.updatedAt, now)}`, tone: 'muted' };
}

export function ReelCard({ reel, meta, href, actions, corner, selected }: {
    reel: ReelDraft;
    meta: { text: string; tone: MetaTone };
    href: string;
    /** Laid over the preview (the library's hover actions); the preview then isn't a link itself. */
    actions?: ReactNode;
    /** Top left of the preview (the library's select box). */
    corner?: ReactNode;
    selected?: boolean;
}) {
    const read = reel.read;
    const hook = hookOf(reel.doc);
    const board = read ? boardAt(read, 'river') : [null, null, null, null, null];
    const me = read ? seats(read, reel.doc.players)[0] : null;
    const equity = read ? equityAt(read, read.startStreet) : null;
    const working = reel.status === 'uploading' || reel.status === 'reading';

    const preview = (
        <div className={styles.preview} data-selected={selected || undefined}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a public Storage still, already card-sized */}
            {reel.doc.poster ? <img className={styles.poster} src={reel.doc.poster} alt="" loading="lazy" decoding="async" /> : null}
            <span className={styles.duration}>{clock(reel.clipDuration)}</span>
            <div className={styles.middle}>
                {working ? (
                    <span className={styles.working}><span className="spinner" /> {reel.status === 'uploading' ? 'Uploading' : 'Reading the cards'}</span>
                ) : reel.status === 'failed' && !read ? (
                    <span className={styles.failed}><Icon name="alert-circle" /> Couldn’t read</span>
                ) : hook ? (
                    <span className={styles.hook}>{hook}</span>
                ) : null}
                <div className={styles.board}>
                    {board.map((c, i) => <PlayingCard key={i} card={c} />)}
                </div>
            </div>
            <div className={styles.hand}>
                {(me?.cards.slice(0, 2) ?? [null, null]).map((c, i) => <PlayingCard key={i} card={c} />)}
                <span className={styles.who}>{me?.label ?? 'You'}</span>
                <span className={`num ${styles.equity}`}>{equity ? `${Math.round(equity.near)}%` : '–'}</span>
            </div>
            {corner}
            {actions}
        </div>
    );

    return (
        <article className={styles.card}>
            {actions ? preview : <Link href={href} aria-label={`Open ${reel.title}`}>{preview}</Link>}
            <div className="stack gap-4">
                <Link href={href} className={styles.title}>{reel.title}</Link>
                <span className={styles.meta} data-tone={meta.tone}>{meta.text}</span>
            </div>
        </article>
    );
}
