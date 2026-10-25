// services/onboarding.ts
//
// What the onboarding learns about a player, and the little bit of state that
// carries a new user from onboarding through the paywall and sign-up.
//
// Answers are asked before there is an account, so they live on the device
// first. Once the user signs in they are sent to analytics (once per user), and
// the currency answer keeps pre-filling new events.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { analytics } from '@/services/mixpanel';

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CURRENCY_SYMBOL: Record<Currency, string> = {
    USD: '$', EUR: '€', GBP: '£', CHF: 'Fr', CAD: 'C$', AUD: 'A$', JPY: '¥',
};

export type GameType = 'tournaments' | 'cash' | 'home';
export type TrackingHabit = 'hand' | 'notes' | 'photos' | 'none';

export type OnboardingAnswers = {
    games: GameType[];
    tracking: TrackingHabit | null;
    currency: Currency;
};

export const DEFAULT_ANSWERS: OnboardingAnswers = { games: [], tracking: null, currency: 'USD' };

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
            games: answers.games,
            tracking: answers.tracking,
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
