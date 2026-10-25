// app/(tabs)/profile.tsx
//
// Account, subscription and legal links (Figma "Profile"). Only reachable with
// an active subscription — the root layout routes everyone else to the paywall —
// so the account card always shows the Pro badge.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import WebView from 'react-native-webview';
import { supabase } from '@/services/supabase';
import { TERMS_URL, PRIVACY_URL } from '@/services/config';
import { analytics } from '@/services/mixpanel';
import { openSubscriptionManagement } from '@/services/purchases';
import { confirmDeleteAccount } from '@/services/account';
import { color, radius, type } from '@/constants/design';
import { Badge } from '@/components/cs/controls';
import { Glow } from '@/components/cs/art';
import { Card, Divider, LargeTitle, ListRow, SectionLabel } from '@/components/cs/layout';
import { TAB_BAR_CLEARANCE } from '@/components/ui/custom-tab-bar';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_USER_EMAIL } from '@/services/screenshot-fixtures';

const TALLY_FORM_URL = 'https://tally.so/r/PdXPO0';

export default function ProfileScreen() {
    const insets = useSafeAreaInsets();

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
            <LargeTitle title="Profile" />

            {loading ? (
                <View style={styles.centered}>
                    <ActivityIndicator color={color.lime} />
                </View>
            ) : (
                <ScrollView
                    contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]}
                    showsVerticalScrollIndicator={false}
                >
                    <Card style={styles.account}>
                        <Glow width={260} height={150} tint={color.lime} opacity={0.12} style={{ right: -60, top: -40 }} />
                        <View style={styles.avatar}>
                            <Text style={[type.titleM, { color: color.lime }]}>{initials}</Text>
                        </View>
                        <View style={{ flex: 1, gap: 8 }}>
                            {email ? <Text style={type.labelL} numberOfLines={1}>{email}</Text> : null}
                            <Badge label="Pro member" tone="solid" />
                        </View>
                    </Card>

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
                        Chips Story {Constants.expoConfig?.version ?? ''}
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
                            <Text style={[type.bodyS, { color: color.textSecondary }]}>Help us improve Chips Story</Text>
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

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: color.canvas },
    centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    content: { paddingHorizontal: 24, paddingTop: 10, gap: 26 },
    account: {
        flexDirection: 'row', alignItems: 'center', gap: 16,
        padding: 18, backgroundColor: color.raised,
    },
    avatar: {
        width: 58, height: 58, borderRadius: 29,
        backgroundColor: color.limeSoft, borderWidth: 1.5, borderColor: color.lime,
        alignItems: 'center', justifyContent: 'center',
    },
    section: { gap: 10 },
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
