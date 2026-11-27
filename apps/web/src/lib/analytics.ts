// src/lib/analytics.ts
//
// Vercel Web Analytics custom events for the studio (the web project's
// Analytics tab). One list of events, so the dashboard's names stay the same
// wherever they're sent from: the browser (track below), or the server
// (lib/analytics-server.ts: the backend proxy and the auth callback, which no
// ad blocker stops).
//
// Custom events need a Pro team, and Pro keeps at most two properties per
// event. Nothing personal goes in: no email, no user or reel id. Every event
// carries the page it came from, cleaned by cleanUrl first.

import { track as vercelTrack } from '@vercel/analytics';

/** What a backend call came to: 2xx, the Free plan's limit (429), or anything else. */
export type CallResult = 'ok' | 'limit' | 'error';

export type AnalyticsEvents = {
    /** A new account: confirmed by email, or first in with Apple or Google. `guest`: a guest's account made permanent, their work kept. */
    'Sign Up': { method: 'email' | 'apple' | 'google' | 'other'; guest: boolean };
    /** Someone starting to try the studio without an account (app/try). */
    'Guest Started': Record<string, never>;
    /** "Open the sample" on the first run: a copy of the sample hand to edit (app/(studio)/sample-actions.ts). */
    'Sample Opened': Record<string, never>;
    /** The sample's walkthrough ending (components/editor/Tour.tsx): at which of its three hints, and whether by Skip. */
    'Tour Finished': { step: number; skipped: boolean };
    'Hand Read': { result: CallResult };
    'Reel Export': { result: CallResult };
    'Ask Sent': { result: CallResult; where: 'reel' | 'end card' };
    'Drawing Made': { result: CallResult; kind: 'picture' | 'animation' | 'voice-over' };
    'Style Created': { result: CallResult };
    'Stack Scanned': { result: CallResult };
    /** Any way into /checkout from the studio. */
    'Go Pro Click': { from: string };
    /** The pay or start-trial button at checkout, on its way to RevenueCat. */
    'Checkout Started': { plan: 'yearly' | 'monthly'; trial: boolean };
    /** The welcome page after paying, once per tab. */
    'Subscribed': { plan: 'yearly' | 'monthly' | 'other'; trial: boolean };
};

export type AnalyticsEvent = keyof AnalyticsEvents;

export function track<E extends AnalyticsEvent>(event: E, props: AnalyticsEvents[E]) {
    whenReady(() => vercelTrack(event, props));
}

/**
 * Vercel's track silently drops an event until <Analytics />
 * (components/Analytics.tsx) has set up window.va, and that happens in a
 * render pass after a page's own effects. An event sent as a page opens (the
 * welcome page's Subscribed) waits for it, up to five seconds; once window.va
 * is there, beforeSend is too, so the event's URL is cleaned like a page view's.
 */
function whenReady(send: () => void, tries = 50) {
    if (typeof window === 'undefined' || 'va' in window) send();
    else if (tries > 0) setTimeout(() => whenReady(send, tries - 1), 100);
}

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * The page without anything that points at a person: the query string goes
 * (/auth/check-email carries the address) and ids become [id], so
 * /reels/<uuid>/edit counts as one page for every reel.
 */
export function cleanUrl(url: string): string {
    try {
        const u = new URL(url);
        return `${u.origin}${u.pathname.replace(ID, '[id]')}`;
    } catch {
        return url.split(/[?#]/)[0].replace(ID, '[id]');
    }
}
