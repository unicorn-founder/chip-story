import { useEffect, useState } from 'react';
import Purchases, { type CustomerInfo } from 'react-native-purchases';
import {
    hasActiveSubscription, identifyAnonymousPurchaser, identifyPurchaser, paywallSkipped, purchasesAvailable,
} from '@/services/purchases';

export type SubscriptionStatus = 'loading' | 'active' | 'inactive';

const SIGNED_OUT = 'signed-out';

/**
 * Whether the current user has an active subscription — the signed-in account
 * or, when signed out, the anonymous store user, who can subscribe before
 * creating an account. Stays current while the app runs: a purchase, restore,
 * renewal or expiry updates it through RevenueCat's listener.
 *
 * `authReady` stays false until the session has loaded, so a signed-in user is
 * never briefly looked up as signed out.
 */
export function useSubscription(userId: string | null, authReady: boolean): SubscriptionStatus {
    // Keyed by who was asked about, so a status never leaks across a sign-out / sign-in.
    const key = userId ?? SIGNED_OUT;
    const [state, setState] = useState<{ key: string; status: SubscriptionStatus } | null>(null);

    useEffect(() => {
        if (!authReady || !purchasesAvailable || paywallSkipped) return;

        let cancelled = false;
        const apply = (info: CustomerInfo) => {
            if (!cancelled) setState({ key, status: hasActiveSubscription(info) ? 'active' : 'inactive' });
        };

        (userId ? identifyPurchaser(userId) : identifyAnonymousPurchaser())
            .then(apply)
            .catch((e) => {
                console.warn('[purchases] Could not load subscription status:', e);
                if (!cancelled) setState({ key, status: 'inactive' });
            })
            // Listen even after a failed load: the paywall's purchase and
            // restore report back through this listener, nowhere else.
            .finally(() => {
                if (!cancelled) Purchases.addCustomerInfoUpdateListener(apply);
            });

        return () => {
            cancelled = true;
            Purchases.removeCustomerInfoUpdateListener(apply);
        };
    }, [userId, authReady, key]);

    if (!authReady) return 'loading';
    // TestFlight testers get the app without the paywall once signed in, while the
    // switch in services/purchases.ts is on; a signed-out tester still goes through
    // onboarding to sign-up. The backend's usage limits still follow RevenueCat, so
    // a tester account without the Pro entitlement gets Free limits.
    if (paywallSkipped) return userId ? 'active' : 'inactive';
    // No RevenueCat key: development skips the paywall once signed in, but a
    // signed-out user still goes through onboarding.
    if (!purchasesAvailable) return userId && __DEV__ ? 'active' : 'inactive';
    return state?.key === key ? state.status : 'loading';
}
