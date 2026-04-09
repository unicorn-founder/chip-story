import { useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import {supabase} from "@/services/supabase";
import {analytics} from "@/services/mixpanel";

export function useAuth() {
    const [session, setSession] = useState<Session | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        const bootstrap = async () => {
            const { data: { session } } = await supabase.auth.getSession();

            setSession(session);

            if (session?.user) {
                await analytics.identify({
                    id: session.user.id,
                    email: session.user.email,
                    name: session.user.user_metadata?.name ?? session.user.user_metadata?.full_name,
                });
            }

            setIsLoading(false);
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