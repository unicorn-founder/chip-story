// src/app/try/page.tsx
//
// Try the studio before making an account. The proxy sends a new visitor here
// from the studio's home (src/proxy.ts); this page makes them a guest — a
// Supabase anonymous user, so their clips, reads and reels are scoped by RLS
// like anyone's — and takes them on to the studio. Signing up later keeps the
// same user id, so what they made stays theirs (app/signup, guest mode).
//
// The guest is made here in the browser, not by the proxy: link previews and
// crawlers follow the redirect but don't run scripts, so they make no users.
// If it doesn't work (anonymous sign-ins switched off, the per-IP rate limit),
// the visitor goes to sign-up instead, as they would have before.
//
// What a guest can't do is decided elsewhere: the proxy's ACCOUNT_PATHS, the
// editor's Export dialog, the backend proxy's guest routes
// (app/api/backend/[...path]/route.ts) and the backend's own limits.

import type { Metadata } from 'next';
import Link from 'next/link';
import { safeNextPath } from '@/lib/safe-redirect';
import { Wordmark } from '@/components/ui/primitives';
import { TryGuest } from './TryGuest';
import s from '../states.module.css';

export const metadata: Metadata = { title: 'Opening the studio', robots: { index: false, follow: false } };

export default async function TryPage({ searchParams }: PageProps<'/try'>) {
    const { next } = await searchParams;
    const dest = safeNextPath(Array.isArray(next) ? next[0] : next);
    const withNextPath = (path: string) => (dest === '/' ? path : `${path}?next=${encodeURIComponent(dest)}`);
    return (
        <main className={s.wrap}>
            <div className={s.inner}>
                <span className={s.mark}><Wordmark /></span>
                <TryGuest next={dest} />
                <noscript>
                    <p className="body-l">The studio needs JavaScript. Turn it on, or <Link className="link" href={withNextPath('/signup')}>create an account</Link>.</p>
                </noscript>
                <p className="body-s" style={{ marginTop: 24 }}>
                    Already have an account? <Link className="link" href={withNextPath('/login')}>Sign in</Link>
                </p>
            </div>
        </main>
    );
}
