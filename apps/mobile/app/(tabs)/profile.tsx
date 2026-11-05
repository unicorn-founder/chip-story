// app/(tabs)/profile.tsx
//
// You (Figma "v2 · You"): lifetime numbers, your brand (the @handle, colours
// and end card every hand reel is signed with), appearance, subscription,
// legal and account. Only reachable with an active subscription — the root layout
// routes everyone else to the paywall — so the account card always shows Pro.

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import WebView from 'react-native-webview';
import { supabase } from '@/services/supabase';
import { TERMS_URL, PRIVACY_URL } from '@/services/config';
import { analytics } from '@/services/mixpanel';
import { openSubscriptionManagement } from '@/services/purchases';
import { confirmDeleteAccount } from '@/services/account';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme, type ThemePreference } from '@/hooks/use-theme';
import { useFocusEffect } from '@react-navigation/native';
import { fetchEventsWithSnapshots, lifetimeStats, money, type LifetimeStats } from '@/services/events';
import { Badge } from '@/components/cs/controls';
import { Card, Divider, LargeTitle, ListRow, Pill, SectionLabel, abbreviate } from '@/components/cs/layout';
import { TAB_BAR_CLEARANCE } from '@/components/ui/custom-tab-bar';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_USER_EMAIL } from '@/services/screenshot-fixtures';
import { Icon } from '@/components/cs/icon';
import { Avatar } from '@/components/hand/reel-overlay';
import { endCardOf } from '@/components/hand/end-card';
import { useCreator } from '@/lib/hand/creator';
import { unregisterPush } from '@/lib/push';

const TALLY_FORM_URL = 'https://tally.so/r/PdXPO0';

const APPEARANCE: { key: ThemePreference; label: string }[] = [
    { key: 'system', label: 'System' },
    { key: 'light', label: 'Light' },
    { key: 'dark', label: 'Dark' },
];

export default function ProfileScreen() {
    const insets = useSafeAreaInsets();
    const { c: color, t: type, preference, setPreference } = useTheme();
    const styles = useStyles(makeStyles);
    const [stats, setStats] = useState<LifetimeStats | null>(null);

    useFocusEffect(useCallback(() => {
        if (SCREENSHOT_MODE) return;
        fetchEventsWithSnapshots().then((e) => setStats(lifetimeStats(e))).catch(() => {});
    }, []));

    const [email, setEmail] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [loggingOut, setLoggingOut] = useState(false);
    const [showFeedback, setShowFeedback] = useState(false);

    useEffect(() => {
        if (SCREENSHOT_MODE) {
            setEmail(DEMO_USER_EMAIL);
            setLoading(false);
            return;
        }
        supabase.auth.getUser().then(({ data }) => {
            setEmail(data.user?.email ?? null);
            setLoading(false);
        });
    }, []);

    const initials = email ? email.slice(0, 2).toUpperCase() : '?';

    async function handleLogout() {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Alert.alert('Sign out', 'Are you sure?', [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Sign Out',
                style: 'destructive',
                onPress: async () => {
                    analytics.reset();
                    setLoggingOut(true);
                    // While still signed in: this phone stops getting this account's notifications.
                    await unregisterPush();
                    await supabase.auth.signOut();
                    setLoggingOut(false);
                },
            },
        ]);
    }

    function handleDelete() {
        confirmDeleteAccount(setLoggingOut);
    }

    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            <LargeTitle title="You" />

            {loading ? (
                <View style={styles.centered}>
                    <ActivityIndicator color={color.accentInk} />
                </View>
            ) : (
                <ScrollView
                    contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]}
                    showsVerticalScrollIndicator={false}
                >
                    <Card style={styles.account}>
                        <View style={styles.avatar}>
                            <Text style={[type.titleM, { color: color.accentInk }]}>{initials}</Text>
                        </View>
                        <View style={{ flex: 1, gap: 8 }}>
                            {email ? <Text style={type.labelL} numberOfLines={1}>{email}</Text> : null}
                            <Badge label="Pro member" tone="solid" />
                        </View>
                    </Card>

                    {stats ? (
                        <Card style={styles.lifetime}>
                            <Text style={[type.overline, { color: color.textTertiary }]}>Lifetime</Text>
                            <View style={styles.grid}>
                                <Stat value={stats.finished ? money(stats.net, stats.currency, true) : '—'} label="Net" valueColor={stats.finished ? (stats.net >= 0 ? color.positive : color.negative) : undefined} />
                                <Stat value={stats.roi == null ? '—' : `${Math.round(stats.roi)}%`} label="ROI" />
                                <Stat value={String(stats.events)} label="Events" />
                            </View>
                            <View style={styles.grid}>
                                <Stat value={String(stats.cashes)} label="Cashes" />
                                <Stat value={stats.finished ? String(stats.finished) : '0'} label="Finished" />
                                <Stat value={stats.bestStack ? abbreviate(stats.bestStack) : '—'} label="Best stack" />
                            </View>
                        </Card>
                    ) : null}

                    <View style={styles.section}>
                        <SectionLabel label="Your brand" style={styles.sectionLabel} />
                        <BrandCard />
                    </View>

                    <View style={styles.section}>
                        <SectionLabel label="Appearance" style={styles.sectionLabel} />
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                            {APPEARANCE.map((a) => (
                                <Pill key={a.key} label={a.label} selected={preference === a.key} onPress={() => setPreference(a.key)} />
                            ))}
                        </View>
                    </View>

                    <View style={styles.section}>
                        <SectionLabel label="Subscription" style={styles.sectionLabel} />
                        <Card>
                            <ListRow
                                icon="credit-card"
                                label="Manage subscription"
                                onPress={() => void openSubscriptionManagement()}
                            />
                        </Card>
                    </View>

                    <View style={styles.section}>
                        <SectionLabel label="Legal" style={styles.sectionLabel} />
                        <Card>
                            <ListRow icon="shield" label="Privacy Policy" onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL)} />
                            <Divider style={styles.rowDivider} />
                            <ListRow icon="file-text" label="Terms of Service" onPress={() => WebBrowser.openBrowserAsync(TERMS_URL)} />
                        </Card>
                    </View>

                    <View style={styles.section}>
                        <SectionLabel label="Account" style={styles.sectionLabel} />
                        <Card>
                            <ListRow
                                icon="log-out"
                                label={loggingOut ? 'Signing out…' : 'Sign out'}
                                onPress={handleLogout}
                                loading={loggingOut}
                                chevron={false}
                            />
                            <Divider style={styles.rowDivider} />
                            <ListRow icon="trash" label="Delete account" onPress={handleDelete} destructive />
                        </Card>
                    </View>

                    <Text style={[type.numS, styles.version]}>
                        Poker Creator {Constants.expoConfig?.version ?? ''}
                    </Text>
                </ScrollView>
            )}
            <Modal
                visible={showFeedback}
                animationType="slide"
                onRequestClose={() => setShowFeedback(false)}
            >
                <View style={[styles.feedbackContainer, { paddingTop: insets.top }]}>
                    <View style={styles.feedbackHeader}>
                        <View style={{ gap: 2 }}>
                            <Text style={type.titleM}>Share feedback</Text>
                            <Text style={[type.bodyS, { color: color.textSecondary }]}>Help us improve Poker Creator</Text>
                        </View>
                        <Pressable onPress={() => setShowFeedback(false)} style={styles.feedbackClose}>
                            <Text style={[type.labelM, { color: color.textSecondary }]}>Close</Text>
                        </Pressable>
                    </View>
                    <WebView
                        source={{ uri: TALLY_FORM_URL }}
                        style={{ flex: 1, backgroundColor: color.canvas }}
                        onNavigationStateChange={(state) => {
                            if (state.url.includes('thank-you')) {
                                setShowFeedback(false);
                            }
                        }}
                    />
                </View>
            </Modal>
        </View>
    );
}

/** The creator profile at a glance, or the nudge to set it up; opens You → Your brand. */
function BrandCard() {
    const { c: color, t: type } = useTheme();
    const styles = useStyles(makeStyles);
    const router = useRouter();
    const creator = useCreator();
    const open = () => { void Haptics.selectionAsync(); router.push('/creator' as Href); };
    if (!creator) {
        return (
            <Card onPress={open} style={styles.brand}>
                <View style={[styles.brandIcon, { backgroundColor: color.accentSoft }]}><Icon name="user" size={22} color={color.accentInk} /></View>
                <View style={{ flex: 1, gap: 2 }}>
                    <Text style={type.labelL}>Sign your reels</Text>
                    <Text style={[type.bodyS, { color: color.textSecondary }]}>Your Instagram, colours and end card on every hand reel</Text>
                </View>
                <Icon name="chevron-right" size={18} color={color.textTertiary} />
            </Card>
        );
    }
    return (
        <Card onPress={open} style={styles.brand}>
            <Avatar uri={creator.avatar} handle={creator.handle} size={48} />
            <View style={{ flex: 1, gap: 4 }}>
                <Text style={type.labelL} numberOfLines={1}>@{creator.handle}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {[creator.primary, creator.secondary].map((col, i) => (col
                        ? <View key={i} style={[styles.dot, { backgroundColor: col, borderColor: color.borderSubtle }]} />
                        : null))}
                    <Text style={[type.bodyS, { color: color.textSecondary }]} numberOfLines={1}>{`End card · ${endCardOf(creator.outro).name}`}</Text>
                </View>
            </View>
            <Icon name="chevron-right" size={18} color={color.textTertiary} />
        </Card>
    );
}

function Stat({ value, label, valueColor }: { value: string; label: string; valueColor?: string }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flex: 1, gap: 2 }}>
            <Text style={[t.numM, valueColor ? { color: valueColor } : null]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
            <Text style={[t.overline, { color: c.textTertiary }]}>{label}</Text>
        </View>
    );
}

const makeStyles = (color: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: color.canvas },
    lifetime: { padding: 18, gap: 14 },
    grid: { flexDirection: 'row', gap: 12 },
    centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    content: { paddingHorizontal: 24, paddingTop: 10, gap: 26 },
    account: {
        flexDirection: 'row', alignItems: 'center', gap: 16,
        padding: 18, backgroundColor: color.raised,
    },
    avatar: {
        width: 58, height: 58, borderRadius: 29,
        backgroundColor: color.accentSoft, borderWidth: 1.5, borderColor: color.accentInk,
        alignItems: 'center', justifyContent: 'center',
    },
    section: { gap: 10 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
    brandIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
    dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1 },
    sectionLabel: { paddingHorizontal: 0 },
    rowDivider: { marginLeft: 62 },
    version: { color: color.textTertiary, textAlign: 'center', marginTop: 4 },
    feedbackContainer: { flex: 1, backgroundColor: color.canvas },
    feedbackHeader: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingVertical: 16,
        borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.borderStrong,
    },
    feedbackClose: {
        paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.full,
        backgroundColor: color.raised, borderWidth: 1, borderColor: color.borderSubtle,
    },
});
