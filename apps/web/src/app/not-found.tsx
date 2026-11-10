// src/app/not-found.tsx
//
// The 404 (Figma 250:3314): four, nought, four as playing cards, "This page
// folded". Covers every unmatched URL and every notFound() — a deleted reel,
// someone else's tournament. Renders under the root layout only, so there's no
// Studio shell; the wordmark stands in for it.

import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { Wordmark } from '@/components/ui/primitives';
import s from './states.module.css';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
    return (
        <main className={s.wrap}>
            <div className={s.inner}>
                <Link href="/" className={s.mark} aria-label="PokerCreator.ai home"><Wordmark /></Link>
                <div className={s.cards} aria-hidden>
                    <span className={`${s.card} ${s.red}`}><span>4</span><span>♥</span></span>
                    <span className={s.card}><span>0</span><span>♠</span></span>
                    <span className={`${s.card} ${s.red}`}><span>4</span><span>♥</span></span>
                </div>
                <h1 className={s.title}>This page folded</h1>
                <p className="body-l">The link might be old, or the reel was deleted.</p>
                <div className={s.actions}>
                    <Link className="btn btn-primary" href="/"><Icon name="home" /> Back to Studio</Link>
                    <Link className="btn btn-secondary" href="/reels"><Icon name="search" /> Search your reels</Link>
                </div>
            </div>
        </main>
    );
}
