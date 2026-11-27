'use client';

// src/app/try/TryGuest.tsx
//
// Makes this browser a guest and opens the studio (see page.tsx). A full page
// load rather than a client navigation, so the server renders the studio with
// the new session's cookies. Opening /try again while already a guest just
// goes on; the proxy sends anyone with an account to the studio first.

import { useEffect, useRef } from 'react';
import { createClient } from '@/lib/supabase/browser';
import { track } from '@/lib/analytics';

export function TryGuest({ next }: { next: string }) {
    // React runs effects twice in development; one guest is enough.
    const started = useRef(false);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        void (async () => {
            try {
                const supabase = createClient();
                // getUser asks Supabase, not the cookie: a session whose user is gone (a guest
                // deleted after 30 days unused) would otherwise bounce between here and the proxy.
                const { data: { user } } = await supabase.auth.getUser();
                if (!user) {
                    const { error } = await supabase.auth.signInAnonymously();
                    if (error) throw error;
                    track('Guest Started', {});
                }
                window.location.replace(next);
            } catch (e) {
                console.warn('[try] could not start a guest session; going to sign-up', e);
                window.location.replace(next === '/' ? '/signup' : `/signup?next=${encodeURIComponent(next)}`);
            }
        })();
    }, [next]);

    return (
        <div className="stack gap-12" style={{ alignItems: 'center' }} role="status">
            <span className="spinner" />
            <p className="body-l">Opening the studio…</p>
        </div>
    );
}
