'use client';

// src/app/global-error.tsx
//
// The last resort, when the root layout itself fails: it replaces that layout,
// so it brings its own <html> and <body> and the global styles (fonts fall back
// to the system stack — next/font lives in the layout that just broke).

import { Icon } from '@/components/ui/Icon';
import './globals.css';
import s from './states.module.css';

export default function GlobalError({ error, reset, unstable_retry }: {
    error: Error & { digest?: string };
    reset: () => void;
    unstable_retry?: () => void;
}) {
    return (
        <html lang="en">
            <body>
                <title>Something went wrong · PokerCreator.ai</title>
                <main className={s.wrap}>
                    <div className={s.inner}>
                        <span className={s.alert}><Icon name="alert-circle" /></span>
                        <h1 className={s.title}>Something went wrong</h1>
                        <p className="body-l">It’s on our side, not yours. Your reels and edits are safe — reloading usually fixes it.</p>
                        <div className={s.actions}>
                            <button type="button" className="btn btn-primary" onClick={() => (unstable_retry ?? reset)()}>
                                <Icon name="refresh" /> Reload
                            </button>
                            {/* A full page load, not a client navigation: the app around this is broken. */}
                            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                            <a className="btn btn-secondary" href="/"><Icon name="home" /> Back to Studio</a>
                        </div>
                        {error.digest ? <span className={s.errorId}>Error ID <code>{error.digest}</code></span> : null}
                    </div>
                </main>
            </body>
        </html>
    );
}
