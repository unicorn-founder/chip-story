// src/lib/session.ts
//
// Who is signed in and what they have, once per request: the user, how they
// sign in, and their plan. Layouts need a viewer; pages read the plan for the
// sidebar, Settings, the Free plan's limits and the upgrade prompts. Demo mode (lib/demo.ts) answers with fixtures.
//
// A guest (app/try: a Supabase anonymous user, trying the studio before making
// an account) is a viewer too, with `guest` set, no email and no way to sign in
// again. Their plan is Free without asking RevenueCat, whose lookup would create
// a customer for every visitor; the backend holds them to its guest limits.

import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { DEMO_USER, isDemo } from '@/lib/demo';
import { INACTIVE, getPlan, isPro, type Plan } from '@/lib/subscription';

export type Provider = 'apple' | 'google' | 'email';

export interface Viewer {
    id: string;
    email: string;
    name: string;
    initials: string;
    /** Every way this account can sign in (Supabase identities). */
    providers: Provider[];
    /** The one used most recently, for "Signed in with Apple". */
    provider: Provider;
    /** Trying the studio without an account (an anonymous user): no email, nothing to sign in with. */
    guest: boolean;
    /** Has had the first reel's walkthrough (components/editor/Tour.tsx; user metadata tour_done). */
    tourDone: boolean;
}

export const getViewer = cache(async (): Promise<Viewer | null> => {
    if (isDemo()) return { ...DEMO_USER, initials: 'F', providers: ['apple'], guest: false, tourDone: true };
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const tourDone = user.user_metadata?.tour_done === true;
    if (user.is_anonymous) return { id: user.id, email: '', name: 'Guest', initials: 'G', providers: [], provider: 'email', guest: true, tourDone };
    const name = (user.user_metadata?.name ?? user.user_metadata?.full_name ?? user.email?.split('@')[0] ?? 'You') as string;
    const providers = [...new Set((user.identities ?? []).map((i) => i.provider as string))].map((p) => (p === 'apple' || p === 'google' ? p : 'email')) as Provider[];
    const last = (user.app_metadata?.provider as string | undefined) ?? providers[0] ?? 'email';
    return {
        id: user.id,
        email: user.email ?? '',
        name,
        initials: name.trim().charAt(0).toUpperCase() || '?',
        providers: providers.length ? providers : ['email'],
        provider: last === 'apple' || last === 'google' ? last : 'email',
        guest: false,
        tourDone,
    };
});

export const getViewerPlan = cache(async (): Promise<Plan | null> => {
    const viewer = await getViewer();
    if (!viewer) return null;
    return viewer.guest ? INACTIVE : getPlan(viewer.id);
});

/** Whether the signed-in user has Pro (a paid subscription); Free otherwise, and while the plan can't be checked. */
export const getViewerPro = cache(async (): Promise<boolean> => isPro(await getViewerPlan()));
