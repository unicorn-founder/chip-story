// services/trial.ts
//
// The free trial, as the store reports it, and the reminder we promise before
// it ends. Nothing here invents a trial: if the yearly product has no free
// introductory offer (or the user is not eligible), trialOffer() returns null
// and the onboarding skips straight to the paywall without mentioning one.

import { Platform } from 'react-native';
import Purchases, { type CustomerInfo, type PurchasesPackage } from 'react-native-purchases';
import * as Notifications from 'expo-notifications';
import { ENTITLEMENT_ID } from '@/services/purchases';

export type TrialOffer = {
    days: number;
    /** e.g. "$34.99" — what the plan costs once the trial ends. */
    priceString: string;
    /** Day of the trial the reminder lands on: two days before it ends. */
    reminderDay: number;
};

const DAYS_PER_UNIT: Record<string, number> = { DAY: 1, WEEK: 7, MONTH: 30, YEAR: 365 };
const REMINDER_LEAD_DAYS = 2;

export async function trialOffer(pkg: PurchasesPackage | null | undefined): Promise<TrialOffer | null> {
    const intro = pkg?.product.introPrice;
    if (!pkg || !intro || intro.price !== 0) return null;

    if (Platform.OS === 'ios') {
        try {
            const result = await Purchases.checkTrialOrIntroductoryPriceEligibility([pkg.product.identifier]);
            const status = result[pkg.product.identifier]?.status;
            if (status === Purchases.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_INELIGIBLE) return null;
        } catch {
            // Unknown eligibility: the store decides at purchase time, so keep the offer.
        }
    }

    const days = intro.periodNumberOfUnits * (DAYS_PER_UNIT[intro.periodUnit] ?? 1);
    if (days <= REMINDER_LEAD_DAYS) return null;
    return { days, priceString: pkg.product.priceString, reminderDay: days - REMINDER_LEAD_DAYS };
}

/** Asks for notification permission so we can send the trial reminder. */
export async function requestReminderPermission(): Promise<boolean> {
    try {
        const current = await Notifications.getPermissionsAsync();
        if (current.granted) return true;
        if (!current.canAskAgain) return false;
        const asked = await Notifications.requestPermissionsAsync();
        return asked.granted;
    } catch (e) {
        console.warn('[trial] Could not request notification permission:', e);
        return false;
    }
}

/** The active trial, if the user is in one. */
export function activeTrial(info: CustomerInfo): { endsAt: Date } | null {
    const pro = info.entitlements.active[ENTITLEMENT_ID];
    if (!pro || pro.periodType !== 'TRIAL' || !pro.expirationDate) return null;
    return { endsAt: new Date(pro.expirationDate) };
}

export function reminderDate(endsAt: Date): Date {
    return new Date(endsAt.getTime() - REMINDER_LEAD_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Schedules the "your trial ends soon" notification after a trial purchase.
 * A no-op without permission or when the reminder date has already passed.
 */
export async function scheduleTrialReminder(info: CustomerInfo, priceString?: string): Promise<void> {
    const trial = activeTrial(info);
    if (!trial) return;
    const fireAt = reminderDate(trial.endsAt);
    if (fireAt.getTime() <= Date.now()) return;

    try {
        const { granted } = await Notifications.getPermissionsAsync();
        if (!granted) return;
        const endDay = trial.endsAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        await Notifications.scheduleNotificationAsync({
            identifier: 'trial-ending-reminder',
            content: {
                title: 'Your Poker Creator AI trial ends in 2 days',
                body: priceString
                    ? `Your plan starts on ${endDay} at ${priceString}/year. Cancel any time before then in Settings.`
                    : `Your plan starts on ${endDay}. Cancel any time before then in Settings.`,
            },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireAt },
        });
    } catch (e) {
        console.warn('[trial] Could not schedule the trial reminder:', e);
    }
}
