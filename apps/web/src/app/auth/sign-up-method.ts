// src/app/auth/sign-up-method.ts
//
// Whether a session that was just created is a new account, and how it was made:
// the `Sign Up` event (lib/analytics.ts) for /auth/callback (Apple, Google, or an
// email link exchanged as a PKCE code) and /auth/confirm (an email link verified
// by its token hash). An email account counts when its address was confirmed
// just now; Apple or Google when the account was created just now. A
// password-reset link, an email change or a returning sign-in is neither.

import type { User } from '@supabase/supabase-js';
import type { AnalyticsEvents } from '@/lib/analytics';

/** How recent "just now" is: the exchange happens seconds after the account is made or confirmed. */
const NEW_ACCOUNT_MS = 5 * 60_000;

export function signUpMethod(user: User): AnalyticsEvents['Sign Up']['method'] | null {
    const recent = (at: string | null | undefined) => !!at && Date.now() - Date.parse(at) < NEW_ACCOUNT_MS;
    const provider = user.app_metadata.provider;
    if (provider === 'email') return recent(user.email_confirmed_at) ? 'email' : null;
    if (!recent(user.created_at)) return null;
    return provider === 'apple' || provider === 'google' ? provider : 'other';
}
