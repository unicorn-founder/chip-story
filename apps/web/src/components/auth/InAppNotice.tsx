'use client';

// src/components/auth/InAppNotice.tsx
//
// The way out of an in-app browser, on the first screen most new people see:
// they tap a link in TikTok or Instagram and land on /signup inside the app's
// own web view. Google refuses to sign in there, and an email link opens in
// the phone's real browser anyway, so this says so in a line and offers the
// real browser:
//   - Android: a button that opens this page in Chrome (an intent URL, which
//     TikTok and Instagram both follow);
//   - iPhone: there is no link that leaves the web view everywhere, so it names
//     the app's own menu item, plus Copy link to paste into Safari.
// The page decides the app on the server (in-app-server.ts), so this renders
// right first time; only the URL is read in the browser, at click time.

import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/client';
import { IN_APP_NAME, androidOpenInChrome, type InAppBrowser } from '@/lib/in-app-browser';
import s from './auth.module.css';

/** The menu item that leaves each app's web view on an iPhone, behind its ··· button. */
const IOS_MENU: Partial<Record<InAppBrowser, string>> = {
    tiktok: 'Open in browser',
    instagram: 'Open in external browser',
    facebook: 'Open in external browser',
};

/** This page's address, minus the development-only ?inapp= switch. */
function pageUrl(): string {
    const url = new URL(window.location.href);
    url.searchParams.delete('inapp');
    return url.toString();
}

/** navigator.clipboard is missing or refused in some web views; the old execCommand route usually still works there. */
async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        area.remove();
        return ok;
    }
}

/** `wayOut={false}` keeps just the note, where leaving the app wouldn't help (check your email). */
export function InAppNotice({ app, android, wayOut = true, children }: { app: InAppBrowser; android: boolean; wayOut?: boolean; children: ReactNode }) {
    const toast = useToast();
    const name = IN_APP_NAME[app];
    const menu = IOS_MENU[app];

    async function copy() {
        const ok = await copyText(pageUrl());
        toast(ok
            ? { kind: 'success', message: `Link copied. Paste it into ${android ? 'Chrome' : 'Safari'}` }
            : { kind: 'error', message: 'Couldn’t copy. Use the app’s menu to open this page in your browser' });
    }

    return (
        <section className={s.inApp} aria-label="Open in your browser">
            <p className={s.inAppTitle}><Icon name="smartphone" /> Opened from {name === 'this app' ? 'an app' : name}?</p>
            <p className={s.inAppBody}>{children}</p>
            {!wayOut ? null : android ? (
                <div className={s.inAppActions}>
                    <button
                        type="button"
                        className="btn btn-secondary btn-s grow"
                        onClick={() => { window.location.href = androidOpenInChrome(pageUrl()); }}
                    >
                        <Icon name="external" /> Open in Chrome
                    </button>
                    <button type="button" className="btn btn-secondary btn-s" onClick={() => void copy()}>
                        <Icon name="copy" /> Copy link
                    </button>
                </div>
            ) : (
                <div className={s.inAppActions}>
                    <p className={s.inAppHow}>
                        {menu
                            ? <>Tap <b aria-label="the three-dot menu">···</b> at the top right, then <b>{menu}</b>.</>
                            : <>Use the app’s menu to open this page in Safari, or copy the link.</>}
                    </p>
                    <button type="button" className="btn btn-secondary btn-s" onClick={() => void copy()}>
                        <Icon name="copy" /> Copy link
                    </button>
                </div>
            )}
        </section>
    );
}
