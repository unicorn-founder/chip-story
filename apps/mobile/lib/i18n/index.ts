// lib/i18n/index.ts
//
// The app in the phone's language: English, German, Spanish, Italian, French
// or Portuguese, English for anything else, unless one is picked in Profile.
// Picking one switches the app on the spot, as the theme does: `t` always
// reads the current language, and useTheme() (which every screen calls)
// re-renders on a change through useLanguage().
//
// For that to hold, text is read when a screen renders, never once when a
// file loads: a module-level list of labels gives its entries getters
// (`get label() { return t.x.y; }`) rather than copies of the strings.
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

import { useSyncExternalStore } from 'react';
import { Platform, Settings } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
import { replay } from './replay';

export { LANGS, type Lang };

const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);

/** The first of the phone's languages the app speaks, and the phone's locale for it. */
function phone(): { lang: Lang; locale: string; region: string } {
    try {
        const locales = getLocales();
        const region = locales[0]?.regionCode ?? 'US';
        for (const l of locales) {
            const code = l.languageCode?.toLowerCase();
            if (isLang(code)) return { lang: code, locale: l.languageTag, region };
        }
        return { lang: 'en', locale: `en-${region}`, region };
    } catch {
        return { lang: 'en', locale: 'en-US', region: 'US' };
    }
}

/** Each language's name as it writes it, for the picker in Profile. */
export const LANG_NAMES: Record<Lang, string> = {
    en: 'English', de: 'Deutsch', es: 'Español', it: 'Italiano', fr: 'Français', pt: 'Português',
};

/** Whether the app offers its own language picker (not in screenshot mode, which stays English). */
export const canChooseLanguage = !SCREENSHOT_MODE;

/** Where the pick is kept: iOS user defaults, read synchronously so the first frame is right; AsyncStorage elsewhere. */
const CHOSEN_KEY = 'PokerCreatorLanguage';
const readsSync = Platform.OS === 'ios';

let chosen: Lang | null = null;
if (canChooseLanguage && readsSync) {
    const v: unknown = Settings.get(CHOSEN_KEY);
    chosen = isLang(v) ? v : null;
}

/** The app's language, and the full locale (with the phone's region) that numbers and dates are written in. */
export let lang: Lang = 'en';
export let locale = 'en-US';

function settle() {
    if (SCREENSHOT_MODE) { lang = 'en'; locale = 'en-US'; return; }
    const p = phone();
    lang = chosen ?? p.lang;
    // A picked language keeps the phone's region for its formats: Deutsch on an English phone in Austria writes de-AT.
    locale = chosen && chosen !== p.lang ? `${chosen}-${p.region}` : p.locale;
}
settle();

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

if (canChooseLanguage && !readsSync) {
    void AsyncStorage.getItem(CHOSEN_KEY).then((v) => {
        if (isLang(v) && v !== chosen) { chosen = v; settle(); listeners.forEach((l) => l()); }
    }).catch(() => {});
}

/** The language picked in Profile, or null when the app follows the phone. */
export function chosenLanguage(): Lang | null {
    return chosen;
}

/** The language the phone asks for, of the six: what Profile's "Phone language" option means. */
export function phoneLanguage(): Lang {
    return SCREENSHOT_MODE ? 'en' : phone().lang;
}

/** Picks the app's language, or null to follow the phone again. Every screen switches at once. */
export function chooseLanguage(l: Lang | null): void {
    if (!canChooseLanguage) return;
    chosen = l;
    if (readsSync) Settings.set({ [CHOSEN_KEY]: l });
    else void (l ? AsyncStorage.setItem(CHOSEN_KEY, l) : AsyncStorage.removeItem(CHOSEN_KEY)).catch(() => {});
    settle();
    listeners.forEach((f) => f());
}

/** The current language, re-rendering the caller when it changes. useTheme() calls it for every screen. */
export function useLanguage(): Lang {
    return useSyncExternalStore(subscribe, () => lang);
}

/**
 * A view of `resolve()` that reads it again on every property access, nested
 * objects included, so `const copy = t.account.profile` kept at module level
 * still reads the current language each time `copy.title` is read.
 */
export function live<T extends object>(resolve: () => T): T {
    const cache = new Map<PropertyKey, unknown>();
    return new Proxy({} as T, {
        get(_, key) {
            const v = (resolve() as Record<PropertyKey, unknown>)[key];
            if (v === null || typeof v !== 'object' || Array.isArray(v)) return v;
            if (!cache.has(key)) cache.set(key, live(() => (resolve() as Record<PropertyKey, object>)[key]));
            return cache.get(key);
        },
        has: (_, key) => key in resolve(),
        ownKeys: () => Reflect.ownKeys(resolve()),
        getOwnPropertyDescriptor: (_, key) => {
            const d = Reflect.getOwnPropertyDescriptor(resolve(), key);
            return d && { ...d, configurable: true };
        },
    });
}

const messagesIn = (l: Lang) => ({
    common: common[l], account: account[l], events: events[l], chips: chips[l], editor: editor[l], hand: hand[l], reel: reel[l], replay: replay[l],
});
type Messages = ReturnType<typeof messagesIn>;

const BY_LANG = Object.fromEntries(LANGS.map((l) => [l, messagesIn(l)])) as Record<Lang, Messages>;

/** Every string in the app, in its current language: `t.hand.reading.title`, `t.common.cancel`. */
export const t: Messages = live(() => BY_LANG[lang]);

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
