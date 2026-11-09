// lib/i18n/index.ts
//
// The app in the phone's language: English, German, Spanish, Italian, French
// or Portuguese, English for anything else. Picked once at launch from the
// phone's preferred languages (or the app's own language in iOS Settings, which
// app.json's supportedLocales offers); iOS restarts the app when either
// changes, so nothing here needs to react to it.
//
// Every string lives in a catalogue per area: `./<area>/en.ts`, and one file
// per language beside it. English is the source, and each translation is typed
// against it, so a missing key or a phrase with the wrong arguments fails tsc.
// A phrase that needs a number or a name is a function, so each language puts
// the words in its own order and handles its own plurals.
//
// The reel's own words follow the same language: ./poker.ts for the poker
// vocabulary on the overlays, lib/hand/words.ts for hooks and captions.
// Screenshot mode stays English, as the App Store shots are. Terms and tone
// for translators: ./GLOSSARY.md.

import { getLocales } from 'expo-localization';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { LANGS, type Lang } from './types';
import { account } from './account';
import { chips } from './chips';
import { common } from './common';
import { editor } from './editor';
import { events } from './events';
import { hand } from './hand';
import { reel } from './reel';

export { LANGS, type Lang };

function detect(): { lang: Lang; locale: string } {
    if (SCREENSHOT_MODE) return { lang: 'en', locale: 'en-US' };
    try {
        const locales = getLocales();
        // The first of the phone's languages the app speaks, as iOS picks the app's own.
        for (const l of locales) {
            const code = l.languageCode?.toLowerCase();
            if (code && (LANGS as readonly string[]).includes(code)) return { lang: code as Lang, locale: l.languageTag };
        }
        return { lang: 'en', locale: `en-${locales[0]?.regionCode ?? 'US'}` };
    } catch {
        return { lang: 'en', locale: 'en-US' };
    }
}

/** The app's language, and the full locale (with the phone's region) that numbers and dates are written in. */
export const { lang, locale } = detect();

/** Every string in the app, in its language: `t.hand.reading.title`, `t.common.cancel`. */
export const t = {
    common: common[lang],
    account: account[lang],
    events: events[lang],
    chips: chips[lang],
    editor: editor[lang],
    hand: hand[lang],
    reel: reel[lang],
};

/** 12,345 · 12.345 · 12 345 */
export function formatNumber(n: number, options?: Intl.NumberFormatOptions): string {
    return n.toLocaleString(locale, options);
}

/** A date in the app's language, e.g. formatDate(d, { month: 'short', day: 'numeric' }). */
export function formatDate(d: Date | number | string, options?: Intl.DateTimeFormatOptions): string {
    return new Date(d).toLocaleDateString(locale, options);
}

/** A time of day in the app's language and the phone's 12/24-hour habit. */
export function formatTime(d: Date | number | string, options: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }): string {
    return new Date(d).toLocaleTimeString(locale, options);
}
