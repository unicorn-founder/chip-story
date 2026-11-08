// app/paywall.tsx
//
// Shown at the end of onboarding, before there is an account, and to every
// signed-in user without an active subscription. A purchase or restore lands in
// RevenueCat's customer-info listener (hooks/use-subscription.ts) and the root
// layout routes on from there: to sign-up when signed out, into the app when
// signed in. This screen only navigates for "Sign in".
//
// The paywall itself is the RevenueCat paywall attached to the current offering
// (built in the RevenueCat dashboard, rendered by RevenueCatUI.Paywall). Around
// it this screen adds:
//   - the free-trial explainer, for users who just came through onboarding and
//     only when the store actually offers a free trial they are eligible for;
//   - an account button, because App Review requires a signed-in user who has
//     not subscribed to be able to sign out and delete their account — or, when
//     signed out, a way in for players who already have an account;
//   - a retry state when the offering cannot be loaded.

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Purchases, { PURCHASES_ERROR_CODE, type PurchasesOffering } from 'react-native-purchases';
import RevenueCatUI from 'react-native-purchases-ui';
import { supabase } from '@/services/supabase';
import { analytics } from '@/services/mixpanel';
import { configureAnonymousPurchaser, hasActiveSubscription } from '@/services/purchases';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { confirmDeleteAccount } from '@/services/account';
import { isFreshFromOnboarding } from '@/services/onboarding';
import { requestReminderPermission, scheduleTrialReminder, trialOffer, type TrialOffer } from '@/services/trial';
import { radius, type Palette, type TypeScale } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button, IconButton } from '@/components/cs/controls';
import { Glow } from '@/components/cs/art';
import { Icon, type IconName } from '@/components/cs/icon';
import { Headline } from '@/components/onboarding/step-shell';

const STORE_NAME = Platform.OS === 'ios' ? 'App Store' : 'Google Play';

type Stage =
    | { kind: 'loading' }
    | { kind: 'error' }
    | { kind: 'trial-intro'; offering: PurchasesOffering; trial: TrialOffer }
    | { kind: 'paywall'; offering: PurchasesOffering; trial: TrialOffer | null };

export default function PaywallScreen() {
    return (
        <AppThemeProvider>
            <Paywall />
        </AppThemeProvider>
    );
}

function Paywall() {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const params = useLocalSearchParams<{ stage?: string; account?: string }>();
    const linkedIntro = SCREENSHOT_MODE && params.stage === 'intro';
    const [stage, setStage] = useState<Stage>({ kind: 'loading' });
    const [accountOpen, setAccountOpen] = useState(SCREENSHOT_MODE && params.account === '1');
    // Signing in or out moves the user off this screen, so reading it once is enough.
    const [signedIn, setSignedIn] = useState(SCREENSHOT_MODE && params.account === '1');

    useEffect(() => {
        supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    }, []);

    const load = useCallback(async () => {
        setStage({ kind: 'loading' });
        try {
            configureAnonymousPurchaser();
            const offering = (await Purchases.getOfferings()).current;
            if (!offering) throw new Error('There is no current offering');
            const trial = await trialOffer(offering.annual);
            setStage(trial && (isFreshFromOnboarding() || linkedIntro)
                ? { kind: 'trial-intro', offering, trial }
                : { kind: 'paywall', offering, trial });
        } catch (e) {
            console.warn('[paywall] Could not load the offering:', e);
            setStage({ kind: 'error' });
        }
    }, [linkedIntro]);

    useEffect(() => {
        void load();
        void analytics.track('paywall_viewed');
    }, [load]);

    async function continueFromIntro(offering: PurchasesOffering, trial: TrialOffer) {
        const granted = await requestReminderPermission();
        void analytics.track('trial_reminder_permission', { granted });
        setStage({ kind: 'paywall', offering, trial });
    }

    return (
        <View style={styles.container}>
            {stage.kind === 'loading' && (
                <View style={styles.center}><ActivityIndicator color={c.accent} /></View>
            )}

            {stage.kind === 'error' && <PlansError onRetry={load} />}

            {stage.kind === 'trial-intro' && (
                <TrialIntro trial={stage.trial} onContinue={() => continueFromIntro(stage.offering, stage.trial)} />
            )}

            {stage.kind === 'paywall' && (
                <RevenueCatUI.Paywall
                    style={styles.container}
                    options={{ offering: stage.offering }}
                    onPurchaseCompleted={({ customerInfo, storeTransaction }) => {
                        if (hasActiveSubscription(customerInfo)) {
                            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                            void analytics.track('subscription_purchased', { product_id: storeTransaction.productIdentifier });
                            void scheduleTrialReminder(customerInfo, stage.offering.annual?.product.priceString);
                        } else {
                            // Paid but the product is not attached to the entitlement in RevenueCat.
                            Alert.alert(
                                'Almost there',
                                'Your purchase went through but has not been activated yet. Tap "Restore purchases" in a moment.',
                            );
                        }
                    }}
                    onPurchaseError={({ error }) => {
                        if (error.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
                            Alert.alert('Purchase pending', 'Your purchase is waiting for approval. You will get access as soon as it goes through.');
                        } else {
                            console.error('Purchase error:', error);
                        }
                    }}
                    onRestoreCompleted={({ customerInfo }) => {
                        if (hasActiveSubscription(customerInfo)) {
                            void analytics.track('subscription_restored');
                        } else {
                            Alert.alert('Nothing to restore', `No active subscription was found for your ${STORE_NAME} account.`);
                        }
                    }}
                    onRestoreError={({ error }) => {
                        console.error('Restore error:', error);
                        Alert.alert('Restore failed', error.message ?? 'Something went wrong. Please try again.');
                    }}
                />
            )}

            {stage.kind !== 'trial-intro' && (signedIn ? (
                <IconButton
                    icon="user"
                    variant="glass"
                    accessibilityLabel="Account"
                    onPress={() => setAccountOpen(true)}
                    style={{ position: 'absolute', left: 16, top: insets.top + 8 }}
                />
            ) : (
                <Pressable
                    onPress={() => router.push({ pathname: '/login', params: { mode: 'signin' } })}
                    accessibilityRole="button"
                    hitSlop={8}
                    style={({ pressed }) => [styles.signIn, { top: insets.top + 8 }, pressed && { opacity: 0.7 }]}
                >
                    <Text style={t.labelM}>Sign in</Text>
                </Pressable>
            ))}

            <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />
        </View>
    );
}

// ---------------------------------------------------------------- trial explainer

function TrialIntro({ trial, onContinue }: { trial: TrialOffer; onContinue: () => Promise<void> }) {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const [busy, setBusy] = useState(false);
    const steps: { icon: IconName; when: string; whenColor: string; title: string; body: string; fill: string; iconColor: string; ring?: string }[] = [
        { icon: 'unlock', when: 'Today', whenColor: c.accentInk, title: 'Full access, right away', body: 'Photo counts, event tracking and story sharing — all unlocked.', fill: c.accent, iconColor: c.onAccent },
        { icon: 'bell', when: `Day ${trial.reminderDay}`, whenColor: c.amber, title: 'We’ll remind you', body: 'A notification two days before your trial ends.', fill: c.raised, iconColor: c.amber, ring: c.amber },
        { icon: 'star', when: `Day ${trial.days}`, whenColor: c.textTertiary, title: 'Your plan starts', body: `Billed ${trial.priceString}/year. Cancel any time before and you won’t be charged.`, fill: c.raised, iconColor: c.text, ring: c.borderStrong },
    ];
    return (
        <View style={[styles.container, { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 16) }]}>
            <Glow width={300} height={240} opacity={0.18} style={{ left: 40, top: 160 }} />
            <View style={{ paddingHorizontal: 24, gap: 10, paddingBottom: 28 }}>
                <Text style={[t.overline, { color: c.accentInk }]}>Before you start</Text>
                <Headline text={'How your\nfree trial works.'} italic="free trial works." />
                <Text style={[t.bodyM, { color: c.textSecondary }]}>
                    {`${trial.days} days with everything unlocked. No surprises at the end.`}
                </Text>
            </View>
            <View style={{ paddingHorizontal: 24 }}>
                {steps.map((s, i) => (
                    <View key={s.when} style={{ flexDirection: 'row', gap: 16 }}>
                        <View style={{ alignItems: 'center' }}>
                            <View style={[styles.node, { backgroundColor: s.fill }, s.ring && { borderWidth: 1, borderColor: s.ring }]}>
                                <Icon name={s.icon} size={22} color={s.iconColor} />
                            </View>
                            {i < steps.length - 1 && <View style={[styles.rail, { backgroundColor: i === 0 ? c.accent : c.amber }]} />}
                        </View>
                        <View style={{ flex: 1, gap: 4, paddingTop: 2, paddingBottom: 18 }}>
                            <Text style={[t.overline, { color: s.whenColor }]}>{s.when}</Text>
                            <Text style={t.titleM}>{s.title}</Text>
                            <Text style={[t.bodyM, { color: c.textSecondary }]}>{s.body}</Text>
                        </View>
                    </View>
                ))}
            </View>
            <View style={{ flex: 1 }} />
            <View style={{ paddingHorizontal: 24, gap: 12, alignItems: 'center' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Icon name="check" size={16} color={c.accent} />
                    <Text style={[t.labelM, { color: c.textSecondary }]}>No payment due today</Text>
                </View>
                <Button
                    label="Remind me & continue"
                    icon="bell"
                    loading={busy}
                    onPress={async () => {
                        setBusy(true);
                        await onContinue();
                    }}
                />
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- offering failed to load

function PlansError({ onRetry }: { onRetry: () => void }) {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    return (
        <View style={styles.center}>
            <View style={styles.errorCard}>
                <Icon name="alert" size={24} color={c.warning} />
                <Text style={[t.labelM, { textAlign: 'center' }]}>Could not load subscription plans.</Text>
                <Button label="Try again" icon="rotate" variant="secondary" size="sm" onPress={onRetry} style={{ alignSelf: 'center' }} />
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- account sheet

function AccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const [email, setEmail] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        if (visible) supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? null));
    }, [visible]);

    function signOut() {
        Alert.alert('Sign out', 'Are you sure?', [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Sign Out',
                style: 'destructive',
                onPress: async () => {
                    onClose();
                    analytics.reset();
                    await supabase.auth.signOut();
                },
            },
        ]);
    }

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
            <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
                <View style={styles.handle} />
                <View style={{ alignItems: 'center', gap: 4 }}>
                    <Text style={t.titleM}>Account</Text>
                    {email ? <Text style={[t.bodyS, { color: c.textSecondary }]}>{`Signed in as ${email}`}</Text> : null}
                </View>
                <View style={styles.group}>
                    <SheetRow icon="log-out" label="Sign out" onPress={signOut} />
                    <View style={styles.divider} />
                    <SheetRow
                        icon="trash"
                        label={deleting ? 'Deleting account…' : 'Delete account'}
                        destructive
                        disabled={deleting}
                        onPress={() => confirmDeleteAccount(setDeleting)}
                    />
                </View>
                <Text style={[t.bodyS, { color: c.textTertiary, textAlign: 'center' }]}>
                    {`Deleting your account does not cancel a subscription. Cancel it in your ${STORE_NAME} account settings.`}
                </Text>
                <Button label="Cancel" variant="secondary" onPress={onClose} />
            </View>
        </Modal>
    );
}

function SheetRow({ icon, label, onPress, destructive, disabled }: {
    icon: IconName; label: string; onPress: () => void; destructive?: boolean; disabled?: boolean;
}) {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    return (
        <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
            <View style={[styles.rowTile, { backgroundColor: destructive ? c.negativeSoft : c.canvas }]}>
                <Icon name={icon} size={18} color={destructive ? c.negative : c.textSecondary} />
            </View>
            <Text style={[t.bodyL, { color: destructive ? c.negative : c.text }]}>{label}</Text>
        </Pressable>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
    node: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    rail: { width: 2, flex: 1, minHeight: 28, borderRadius: 1, opacity: 0.5 },
    errorCard: {
        alignSelf: 'stretch', alignItems: 'center', gap: 12, paddingVertical: 22, paddingHorizontal: 20,
        borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong,
    },
    signIn: {
        position: 'absolute', left: 16, height: 44, paddingHorizontal: 16, justifyContent: 'center',
        borderRadius: radius.full, backgroundColor: c.glass, borderWidth: 1, borderColor: c.borderStrong,
    },
    scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: c.overlay },
    sheet: {
        position: 'absolute', left: 0, right: 0, bottom: 0, gap: 14, paddingHorizontal: 16, paddingTop: 10,
        backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        borderWidth: 1, borderColor: c.borderSubtle,
    },
    handle: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: c.borderStrong },
    group: { borderRadius: radius.lg, backgroundColor: c.raised, paddingVertical: 4 },
    divider: { height: 1, backgroundColor: c.borderSubtle },
    row: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 56, paddingHorizontal: 16 },
    rowTile: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
