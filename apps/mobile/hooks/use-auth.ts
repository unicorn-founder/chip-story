import { useEffect, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import {supabase} from "@/services/supabase";
import {analytics} from "@/services/mixpanel";

let trackedSignIn: string | null = null;

/**
 * signed_in, once per user per run, for a sign-in that just happened: Supabase
 * also reports SIGNED_IN for a session it restores, so only one whose
 * last_sign_in_at is under two minutes old counts. `new_account`: made in the
 * last ten minutes.
 */
function trackSignIn(user: User) {
    const at = Date.parse(user.last_sign_in_at ?? '');
    if (trackedSignIn === user.id || !(Date.now() - at < 120_000)) return;
    trackedSignIn = user.id;
    void analytics.track('signed_in', {
        method: user.app_metadata?.provider ?? 'unknown',
        new_account: Date.now() - Date.parse(user.created_at) < 600_000,
    });
}

export function useAuth() {
    const [session, setSession] = useState<Session | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        // isLoading holds the splash screen, so it must clear even if something
        // here throws, and must not wait on an analytics round-trip.
        const bootstrap = async () => {
            try {
                const { data: { session } } = await supabase.auth.getSession();

                setSession(session);

                if (session?.user) {
                    void analytics.identify({ id: session.user.id });
                }
            } finally {
                setIsLoading(false);
            }
        };

        void bootstrap();

        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((event, session) => {
            setSession(session);

            if (session?.user) {
                const user = session.user;
                // Identified first, so the sign-in lands on the user's profile.
                void analytics.identify({ id: user.id }).then(() => { if (event === 'SIGNED_IN') trackSignIn(user); });
            } else {
                void analytics.reset();
            }
        });

        return () => subscription.unsubscribe();
    }, []);

    return {
        user: session?.user ?? null,
        session,
        isLoading,
    };
}