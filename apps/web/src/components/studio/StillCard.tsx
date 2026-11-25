// src/components/studio/StillCard.tsx
//
// Figma Web/Still card (380:6011): a Stack story or Stack update in the Reels
// library, beside the reel cards and the same size. Its 9:16 frame shows the
// image itself (a 4:5 poster sits in the middle of it), "IMAGE · 9:16" where a
// reel shows its length, and under it the title and when it was saved. When
// there's no image to show (demo mode, or a link that couldn't be signed) it
// draws a stand-in from the numbers. There's no editor: opening one shows it
// full size (StillViewer.tsx), so the library passes what opening does.

import type { ReactNode } from 'react';
import { STILL_LABEL, type LibraryStill } from '@/lib/stills';
import { ago, type MetaTone } from './ReelCard';
import styles from './ReelCard.module.css';

export const stillMeta = (s: LibraryStill, now: number): { text: string; tone: MetaTone } => ({ text: `Image · saved ${ago(s.createdAt, now)}`, tone: 'muted' });

export function StillCard({ still, meta, onOpen, actions, corner, selected }: {
    still: LibraryStill;
    meta: { text: string; tone: MetaTone };
    /** A button over the preview and the title; without it the card only shows. */
    onOpen?: () => void;
    actions?: ReactNode;
    corner?: ReactNode;
    selected?: boolean;
}) {
    const poster = still.format === '4:5';
    return (
        <article className={styles.card}>
            <div className={`${styles.preview} ${styles.still}`} data-selected={selected || undefined}>
                {still.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a signed Storage thumbnail, already card-sized
                    <img className={poster ? styles.stillPoster : styles.stillCover} src={still.thumbUrl} alt="" loading="lazy" decoding="async" />
                ) : (
                    <div className={poster ? styles.standInPoster : styles.standIn} aria-hidden>
                        <span className={styles.standInLabel}>{STILL_LABEL[still.kind]}</span>
                        <span className={styles.standInName}>{still.eventName}</span>
                        {still.headline ? <span className={`num ${styles.standInFigure}`}>{still.headline}</span> : null}
                    </div>
                )}
                <span className={styles.duration}>IMAGE · {still.format}</span>
                {corner}
                {actions}
            </div>
            <div className="stack gap-4">
                {onOpen ? (
                    <button type="button" className={`${styles.title} ${styles.titleButton}`} onClick={onOpen}>{still.title}</button>
                ) : (
                    <span className={styles.title}>{still.title}</span>
                )}
                <span className={styles.meta} data-tone={meta.tone}>{meta.text}</span>
            </div>
        </article>
    );
}
