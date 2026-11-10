'use client';

// src/app/error.tsx
//
// "Something went wrong" (Figma 250:3549) for any page that throws, the Studio
// included — this boundary sits above app/(studio)/layout.tsx, so it replaces
// the shell rather than rendering inside it. The Error ID is Next's digest of a
// server error, the string to search the server logs for; client-side errors
// don't have one, so the row hides.

import Link from 'next/link';
import { useEffect } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Wordmark } from '@/components/ui/primitives';
import { useCopy } from '@/components/ui/client';
import s from './states.module.css';

export default function ErrorPage({ error, reset, unstable_retry }: {
    error: Error & { digest?: string };
    reset: () => void;
    /** Next 16.2: re-fetches and re-renders the segment; reset() only re-renders. */
    unstable_retry?: () => void;
}) {
    const copy = useCopy();

    useEffect(() => {
        console.error('[web] page error', error);
    }, [error]);

    return (
        <main className={s.wrap}>
            <div className={s.inner}>
                <Link href="/" className={s.mark} aria-label="PokerCreator.ai home"><Wordmark /></Link>
                <span className={s.alert}><Icon name="alert-circle" /></span>
                <h1 className={s.title}>Something went wrong</h1>
                <p className="body-l">It’s on our side, not yours. Your reels and edits are safe — reloading usually fixes it.</p>
                <div className={s.actions}>
                    <button type="button" className="btn btn-primary" onClick={() => (unstable_retry ?? reset)()}>
                        <Icon name="refresh" /> Reload
                    </button>
                    <Link className="btn btn-secondary" href="/"><Icon name="home" /> Back to Studio</Link>
                </div>
                {error.digest ? (
                    <span className={s.errorId}>
                        Error ID <code>{error.digest}</code>
                        <button type="button" className="link" onClick={() => void copy(error.digest!, 'Error ID copied')}>Copy</button>
                    </span>
                ) : null}
            </div>
        </main>
    );
}
