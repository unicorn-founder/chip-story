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
// New users subscribe before they have an account (onboarding → paywall →
// sign-up): that purchase is made by an anonymous RevenueCat user and moves to
// the account when they sign up (identifyPurchaser).

import { Linking, Platform } from 'react-native';
import Purchases, { type CustomerInfo } from 'react-native-purchases';
import { isTestFlight } from '@/modules/testflight';

// Must match the entitlement's identifier (lookup key) in RevenueCat exactly.
export const ENTITLEMENT_ID = 'chips_story_pro';

// TestFlight testers skip the paywall while 1.0.6 (11) is in App Review: the
// builds after it go to testers only until Apple answers. App Review installs
// carry the same sandbox receipt as TestFlight ones, so set this to false in
// the build that goes to App Review, or Apple's reviewers never see the
// subscriptions.
const TESTFLIGHT_SKIPS_PAYWALL = true;

/** True when this build lets a user past the paywall without Pro: TestFlight, while the switch above is on. */
export const paywallSkipped = TESTFLIGHT_SKIPS_PAYWALL && isTestFlight;

const API_KEY = Platform.select({
    ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY,
    android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY,
})?.trim();

/** False when no RevenueCat key is configured for this platform. */
export const purchasesAvailable = !!API_KEY;

if (!purchasesAvailable && __DEV__) {
    console.warn(
        '[purchases] No RevenueCat API key for this platform — the paywall is bypassed in development.\n' +
            'Set EXPO_PUBLIC_REVENUECAT_IOS_API_KEY / EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY in apps/mobile/.env ' +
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

    // Subscribed before signing up? A brand-new account takes the anonymous
    // purchase over in logIn. An account that already existed does not, so post
    // the store receipt for it, which moves the subscription to the account.
    const paidAnonymously = (await Purchases.isAnonymous()) && hasActiveSubscription(await Purchases.getCustomerInfo());
    const { customerInfo } = await Purchases.logIn(userId);
    if (paidAnonymously && !hasActiveSubscription(customerInfo)) {
        return (await Purchases.syncPurchasesForResult()).customerInfo;
    }
    return customerInfo;
}

/**
 * Signed out: RevenueCat as an anonymous user, so someone without an account
 * can subscribe. After a sign-out this drops the previous account's entitlements.
 */
export async function identifyAnonymousPurchaser(): Promise<CustomerInfo> {
    if (!API_KEY) throw new Error('RevenueCat is not configured for this platform');

    if (!configured) {
        // Configured without a user id, the SDK reuses the last one it cached,
        // which can be the account of someone who has since signed out.
        Purchases.configure({ apiKey: API_KEY });
        configured = true;
    }
    if (!(await Purchases.isAnonymous())) return Purchases.logOut();
    return Purchases.getCustomerInfo();
}

/** Makes sure RevenueCat is configured before the paywall loads its offering. */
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
