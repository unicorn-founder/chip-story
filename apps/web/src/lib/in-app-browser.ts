// src/lib/in-app-browser.ts
//
// Which in-app browser a visitor is in, from the User-Agent. Lots of people
// arrive from a link in TikTok or Instagram, and those open the studio in the
// app's own web view, not Safari or Chrome. Three things break there:
//   - Google refuses to sign anyone in from an embedded web view
//     (Error 403: disallowed_useragent), so Continue with Google can't work;
//   - downloads mostly do nothing (a saved MP4 has nowhere to go);
//   - an email link opens in the phone's real browser, not back in the app.
// Pages use this to say so and offer a way out to the real browser.
//
// Works on the server (pass headers().get('user-agent')) and in the browser
// (navigator.userAgent), so a page can render the right thing first time.

export type InAppBrowser = 'tiktok' | 'instagram' | 'facebook' | 'snapchat' | 'linkedin' | 'webview';

// TikTok's web view says musical_ly (the global app), trill (some regions) or
// BytedanceWebview; Facebook's says FBAN/FBAV (iOS) or FB_IAB/FB4A (Android),
// and Messenger's the same with FBAN/Messenger.
const APPS: [InAppBrowser, RegExp][] = [
    ['tiktok', /musical_ly|bytedance|tiktok|trill_/i],
    ['instagram', /instagram/i],
    ['facebook', /\bFB(AN|AV|_IAB|IOS|4A)\b|FBAN\/|FBAV\//],
    ['snapchat', /snapchat/i],
    ['linkedin', /linkedinapp/i],
];

/** The in-app browser this User-Agent belongs to, or null for a real browser. */
export function inAppBrowser(ua: string | null | undefined): InAppBrowser | null {
    if (!ua) return null;
    for (const [app, re] of APPS) if (re.test(ua)) return app;
    // Android's generic web view marks itself "; wv)".
    if (/Android.*;\s*wv\)/.test(ua)) return 'webview';
    return null;
}

/** "TikTok", "Instagram"…, for copy like "Google sign-in doesn't work inside TikTok". */
export const IN_APP_NAME: Record<InAppBrowser, string> = {
    tiktok: 'TikTok',
    instagram: 'Instagram',
    facebook: 'Facebook',
    snapchat: 'Snapchat',
    linkedin: 'LinkedIn',
    webview: 'this app',
};

export function isAndroid(ua: string | null | undefined): boolean {
    return !!ua && /android/i.test(ua);
}

/**
 * A link that opens `url` in Chrome from an Android in-app browser (an intent
 * URL; TikTok and Instagram both follow it). iOS has no equivalent that works
 * everywhere, so there the page tells people to use the app's ··· menu.
 */
export function androidOpenInChrome(url: string): string {
    const u = new URL(url);
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(':', '')};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
}

export interface InAppInfo {
    app: InAppBrowser | null;
    android: boolean;
}

/**
 * inAppBrowser() and isAndroid() together, for a page that renders the way out.
 * Outside production `override` (a page's ?inapp= query) stands in for the
 * User-Agent, because a desktop browser can't pretend to be TikTok:
 * ?inapp=tiktok is TikTok on an iPhone, ?inapp=tiktok-android on Android, and
 * ?inapp=none a real browser. Production ignores it.
 */
export function detectInApp(ua: string | null | undefined, override?: string | null): InAppInfo {
    if (override && process.env.NODE_ENV !== 'production') {
        const [name, os] = override.toLowerCase().split('-');
        const app = (Object.keys(IN_APP_NAME) as InAppBrowser[]).find((a) => a === name) ?? null;
        return { app, android: os === 'android' };
    }
    return { app: inAppBrowser(ua), android: isAndroid(ua) };
}
