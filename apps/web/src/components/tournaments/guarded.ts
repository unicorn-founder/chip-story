// src/components/tournaments/guarded.ts
//
// Server Actions called from the Tournaments' client components can throw
// rather than answer: no network, or demo mode with no session to write with.
// These turn a throw into the same { error } a failed action returns, so the
// form or a toast shows it, while letting Next's own redirect and not-found
// signals (thrown on purpose) through.

import type { FormState } from '@/app/(studio)/tournaments/actions';

const NETWORK = 'Couldn’t save that. Check your connection and try again.';

/** Next's redirect() / notFound() throws, which must reach the router. */
export function isNavigation(e: unknown): boolean {
    const digest = (e as { digest?: unknown } | null)?.digest;
    return typeof digest === 'string' && /^NEXT_(REDIRECT|HTTP_ERROR_FALLBACK|NOT_FOUND)/.test(digest);
}

/** A form action for useActionState that answers a throw with an error state. */
export function guarded(action: (prev: FormState, form: FormData) => Promise<FormState>) {
    return async (prev: FormState, form: FormData): Promise<FormState> => {
        try {
            return await action(prev, form);
        } catch (e) {
            if (isNavigation(e)) throw e;
            console.error('[web] action failed', e);
            return { error: NETWORK, values: {} };
        }
    };
}

/** Runs a client-called action; a throw comes back as { error }. */
export async function attempt<T extends { error: string | null }>(run: () => Promise<T>): Promise<T | { error: string }> {
    try {
        return await run();
    } catch (e) {
        if (isNavigation(e)) throw e;
        console.error('[web] action failed', e);
        return { error: NETWORK };
    }
}
