// src/lib/analytics-server.ts
//
// The server's way to send a studio event (lib/analytics.ts has the list). The
// request's headers tell Vercel which visitor and page it belongs to; the
// page is the Referer, cleaned the same way the browser cleans its own, unless
// the caller names one (the auth callback's Referer is Apple, Google or a mail
// app, so it passes its own URL).
//
// The event goes out at once and after() keeps the function alive until it's
// sent, so it never holds up the response. Off Vercel (npm run dev) the SDK
// only logs it.

import 'server-only';
import { after } from 'next/server';
import { track as vercelTrack } from '@vercel/analytics/server';
import { cleanUrl, type AnalyticsEvent, type AnalyticsEvents } from './analytics';

export function trackServer<E extends AnalyticsEvent>(event: E, props: AnalyticsEvents[E], request: Request, page?: string) {
    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => { headers[key] = value; });
    const referer = page ?? headers.referer;
    if (referer) headers.referer = cleanUrl(referer);
    else delete headers.referer;

    const sent = vercelTrack(event, props, { headers }).catch((e: unknown) => console.error(`[analytics] ${event}:`, e));
    after(() => sent);
}
