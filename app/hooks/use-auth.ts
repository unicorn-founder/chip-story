import { useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import {supabase} from "@/services/supabase";
import {analytics} from "@/services/mixpanel";

export function useAuth() {
    const [session, setSession] = useState<Session | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => {
            setSession(session);
            if (session?.user) analytics.identify(session.user.id);
            setIsLoading(false);
        });

        const { data: { subscription } } = supabase.auth.onAuthStateChange(
            (_event, session) => {
                setSession(session);
                if (session?.user) {
                    analytics.identify(session.user.id);
                } else {
                    analytics.reset();
                }
            }
        );

        return () => subscription.unsubscribe();
    }, []);

    return {
        user: session?.user ?? null,
        session,
        isLoading,
    };
}