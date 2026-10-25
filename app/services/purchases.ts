// services/purchases.ts
//
// The app is sold as an auto-renewing subscription through the App Store and
// Google Play, brokered by RevenueCat. Prices are NOT set here — they live on
// the products in App Store Connect / Play Console, and the paywall shows
// whatever localised price the store returns.
//
// RevenueCat setup this code expects:
//   - an entitlement with the identifier below
//   - a "current" offering with a Monthly and an Annual package, each attached
//     to that entitlement
//
// The RevenueCat app user id is the Supabase user id, so a subscription follows
// the account across devices and platforms rather than the store account.

import { Linking, Platform } from 'react-native';
import Purchases, { type CustomerInfo } from 'react-native-purchases';

// Must match the entitlement's identifier (lookup key) in RevenueCat exactly.
export const ENTITLEMENT_ID = 'chips_story_pro';

const API_KEY = Platform.select({
    ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY,
    android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY,
})?.trim();

/** False when no RevenueCat key is configured for this platform. */
export const purchasesAvailable = !!API_KEY;

if (!purchasesAvailable && __DEV__) {
    console.warn(
        '[purchases] No RevenueCat API key for this platform — the paywall is bypassed in development.\n' +
            'Set EXPO_PUBLIC_REVENUECAT_IOS_API_KEY / EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY in app/.env ' +
            'and restart Metro with `npx expo start -c`. Release builds without a key show the paywall ' +
            'with no plans to buy.'
    );
}

let configured = false;

/** Points RevenueCat at this user and returns their current entitlements. */
export async function identifyPurchaser(userId: string): Promise<CustomerInfo> {
    if (!API_KEY) throw new Error('RevenueCat is not configured for this platform');

    if (!configured) {
        Purchases.configure({ apiKey: API_KEY, appUserID: userId });
        configured = true;
        return Purchases.getCustomerInfo();
    }

    const { customerInfo } = await Purchases.logIn(userId);
    return customerInfo;
}

/**
 * Screenshot builds open the paywall without a signed-in user, so RevenueCat
 * is configured anonymously there. Never used in store builds.
 */
export function configureAnonymousPurchaser(): void {
    if (!API_KEY || configured) return;
    Purchases.configure({ apiKey: API_KEY });
    configured = true;
}

export function hasActiveSubscription(info: CustomerInfo): boolean {
    return info.entitlements.active[ENTITLEMENT_ID] !== undefined;
}

const STORE_SUBSCRIPTIONS_URL = Platform.select({
    ios: 'https://apps.apple.com/account/subscriptions',
    default: 'https://play.google.com/store/account/subscriptions',
});

/** Opens the store's own subscription management (change plan, cancel). */
export async function openSubscriptionManagement(): Promise<void> {
    if (configured) {
        try {
            await Purchases.showManageSubscriptions();
            return;
        } catch {
            // Fall through to the store's web page.
        }
    }
    await Linking.openURL(STORE_SUBSCRIPTIONS_URL);
}
