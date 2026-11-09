// services/account.ts
import { Alert, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import { analytics } from '@/services/mixpanel';
import { t } from '@/lib/i18n';

const STORE_NAME = Platform.OS === 'ios' ? 'App Store' : 'Google Play';

/**
 * Confirms, then deletes the signed-in account and signs out. Used by the
 * profile screen and the paywall — App Review requires deletion to be
 * reachable by a signed-in user who has not subscribed.
 *
 * `onBusyChange(true)` fires when deletion starts and `onBusyChange(false)`
 * only on failure: on success the sign-out takes the user off the screen.
 */
export function confirmDeleteAccount(onBusyChange: (busy: boolean) => void) {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    const copy = t.account.deleteAccount;
    Alert.alert(
        copy.title,
        `${copy.permanent}\n\n${t.account.paywall.sheet.subscriptionNote(STORE_NAME)}`,
        [
            { text: t.common.cancel, style: 'cancel' },
            {
                text: t.common.delete,
                style: 'destructive',
                onPress: async () => {
                    onBusyChange(true);
                    try {
                        const { error } = await supabase.functions.invoke('delete-account');
                        if (error) throw error;
                        analytics.reset();
                        await supabase.auth.signOut();
                    } catch {
                        onBusyChange(false);
                        Alert.alert(copy.failedTitle, copy.failedBody);
                    }
                },
            },
        ],
    );
}
