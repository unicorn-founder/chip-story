// src/components/auth/in-app-server.ts
//
// Which in-app browser this request came from (lib/in-app-browser.ts), read on
// the server so the sign-up and sign-in pages render the right buttons on the
// first paint: someone tapping a link in TikTok must never see a Continue with
// Google that is about to fail with "403 disallowed_useragent". `inapp` is the
// page's ?inapp= query, honoured outside production only so the TikTok and
// Instagram screens can be checked in a desktop browser.

import 'server-only';
import { headers } from 'next/headers';
import { detectInApp, type InAppInfo } from '@/lib/in-app-browser';

export async function inAppFromRequest(inapp?: string | string[]): Promise<InAppInfo> {
    const ua = (await headers()).get('user-agent');
    return detectInApp(ua, Array.isArray(inapp) ? inapp[0] : inapp);
}
