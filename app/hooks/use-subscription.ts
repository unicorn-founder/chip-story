import { useEffect, useState } from 'react';
import Purchases, { type CustomerInfo } from 'react-native-purchases';
import { hasActiveSubscription, identifyPurchaser, purchasesAvailable } from '@/services/purchases';

export type SubscriptionStatus = 'loading' | 'active' | 'inactive';

/**
 * Whether the signed-in user has an active subscription. Stays current while
 * the app runs: a purchase, restore, renewal or expiry updates it through
 * RevenueCat's listener.
 */
export function useSubscription(userId: string | null): SubscriptionStatus {
    // Keyed by user so a status never leaks across a sign-out / sign-in.
    const [state, setState] = useState<{ userId: string; status: SubscriptionStatus } | null>(null);

    useEffect(() => {
        if (!userId || !purchasesAvailable) return;

        let cancelled = false;
        const apply = (info: CustomerInfo) => {
            if (!cancelled) setState({ userId, status: hasActiveSubscription(info) ? 'active' : 'inactive' });
        };

        identifyPurchaser(userId)
            .then(apply)
            .catch((e) => {
                console.warn('[purchases] Could not load subscription status:', e);
                if (!cancelled) setState({ userId, status: 'inactive' });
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
    }, [userId]);

    if (!userId) return 'loading';
    if (!purchasesAvailable) return __DEV__ ? 'active' : 'inactive';
    return state?.userId === userId ? state.status : 'loading';
}
