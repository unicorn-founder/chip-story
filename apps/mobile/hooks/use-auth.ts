import { useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import {supabase} from "@/services/supabase";
import {analytics} from "@/services/mixpanel";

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
                    void analytics.identify({
                        id: session.user.id,
                        email: session.user.email,
                        name: session.user.user_metadata?.name ?? session.user.user_metadata?.full_name,
                    });
                }
            } finally {
                setIsLoading(false);
            }
        };

        void bootstrap();

        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, session) => {
            setSession(session);

            if (session?.user) {
                void analytics.identify({
                    id: session.user.id,
                    email: session.user.email,
                    name: session.user.user_metadata?.name ?? session.user.user_metadata?.full_name,
                });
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