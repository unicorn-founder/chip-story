// services/onboarding.ts
//
// What the onboarding learns about a player, and the little bit of state that
// carries a new user from onboarding through the paywall and sign-up.
//
// Answers are asked before there is an account, so they live on the device
// first. Once the user signs in they are sent to analytics (once per user). The
// games answer and the currency (from the phone's region, not asked) keep
// pre-filling new events; the handle and photo go to the creator profile
// (lib/hand/creator.ts) as soon as the user confirms them.

import { NativeModules, Platform as RNPlatform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { analytics } from '@/services/mixpanel';
import type { Platform } from '@/services/profile-photo';

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CURRENCY_SYMBOL: Record<Currency, string> = {
    USD: '$', EUR: '€', GBP: '£', CHF: 'Fr', CAD: 'C$', AUD: 'A$', JPY: '¥',
};

export type GameType = 'tournaments' | 'cash' | 'home';
/** "What stops you posting?" */
export type Blocker = 'editing' | 'details' | 'ideas' | 'busy';

export type OnboardingAnswers = {
    blockers: Blocker[];
    games: GameType[];
    /** Where they post; null for "I don't post yet". */
    platform: Platform | null;
    /** Without the @; empty for "I don't post yet". */
    handle: string;
    currency: Currency;
};

const EURO_REGIONS = new Set(['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK']);
const REGION_CURRENCY: Record<string, Currency> = { US: 'USD', GB: 'GBP', CH: 'CHF', LI: 'CHF', CA: 'CAD', AU: 'AUD', JP: 'JPY' };

/** The currency of the phone's region; USD when it can't tell. New event lets the user change it. */
export function regionCurrency(): Currency {
    let locale = '';
    try {
        locale = RNPlatform.OS === 'ios'
            ? NativeModules.SettingsManager?.settings?.AppleLocale ?? NativeModules.SettingsManager?.settings?.AppleLanguages?.[0] ?? ''
            : Intl.DateTimeFormat().resolvedOptions().locale;
    } catch {
        // Fall through to USD.
    }
    const region = String(locale).split(/[-_@]/).find((part, i) => i > 0 && /^[A-Z]{2}$/.test(part)) ?? '';
    return EURO_REGIONS.has(region) ? 'EUR' : REGION_CURRENCY[region] ?? 'USD';
}

export const DEFAULT_ANSWERS: OnboardingAnswers = { blockers: [], games: [], platform: null, handle: '', currency: 'USD' };

const ANSWERS_KEY = 'onboarding_answers_v1';
const syncedKey = (userId: string) => `onboarding_answers_synced_${userId}`;

export async function saveOnboardingAnswers(answers: OnboardingAnswers): Promise<void> {
    try {
        await AsyncStorage.setItem(ANSWERS_KEY, JSON.stringify(answers));
    } catch (e) {
        console.warn('[onboarding] Could not save answers:', e);
    }
}

export async function getOnboardingAnswers(): Promise<OnboardingAnswers | null> {
    try {
        const raw = await AsyncStorage.getItem(ANSWERS_KEY);
        return raw ? { ...DEFAULT_ANSWERS, ...JSON.parse(raw) } : null;
    } catch {
        return null;
    }
}

/** Sends the onboarding answers to analytics once per signed-in user. */
export async function syncOnboardingAnswers(userId: string): Promise<void> {
    try {
        if (await AsyncStorage.getItem(syncedKey(userId))) return;
        const answers = await getOnboardingAnswers();
        if (!answers) return;
        await analytics.track('onboarding_answers', {
            blockers: answers.blockers,
            games: answers.games,
            platform: answers.platform,
            has_handle: !!answers.handle,
            currency: answers.currency,
        });
        await AsyncStorage.setItem(syncedKey(userId), '1');
    } catch (e) {
        console.warn('[onboarding] Could not sync answers:', e);
    }
}

// A user who has just walked through onboarding gets the trial explainer before
// the paywall and the "You're in" screen after subscribing. Returning users who
// sign in from the welcome screen skip both. This only needs to survive the
// current app session, so it is kept in memory.
let freshFromOnboarding = false;
let welcomePending = false;

export function markFreshFromOnboarding() {
    freshFromOnboarding = true;
    welcomePending = true;
}

export function isFreshFromOnboarding() {
    return freshFromOnboarding;
}

/** True once, right after a user who came through onboarding subscribes. */
export function consumePostPurchaseWelcome(): boolean {
    const pending = welcomePending;
    welcomePending = false;
    return pending;
}
