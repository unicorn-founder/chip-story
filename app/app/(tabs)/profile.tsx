// app/profile.tsx
import React, { useEffect, useState } from 'react';
import {
    View, Text, StyleSheet, Pressable, Alert,
    ActivityIndicator, Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import { IconSymbol } from '@/components/ui/icon-symbol';
import {analytics} from "@/services/mixpanel";
import WebView from "react-native-webview";
import * as WebBrowser from 'expo-web-browser';

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const TEXT_PRIMARY = '#eef0ee';
const TEXT_DIM = '#8a918a';
const MUTED = '#555e55';
const RED = '#ef4444';


const TALLY_FORM_URL = 'https://tally.so/r/PdXPO0';

export default function ProfileScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [email, setEmail] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [loggingOut, setLoggingOut] = useState(false);
    const [showFeedback, setShowFeedback] = useState(false);

    useEffect(() => {
        supabase.auth.getUser().then(({ data }) => {
            setEmail(data.user?.email ?? null);
            setLoading(false);
        });
    }, []);

    const initials = email
        ? email.slice(0, 2).toUpperCase()
        : '?';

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

    async function handleDelete() {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        Alert.alert(
            'Delete Account',
            'This will permanently delete your account and all data. This cannot be undone.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        setLoggingOut(true);
                        try {
                            const { error } = await supabase.functions.invoke('delete-account');
                            if (error) throw error;
                            analytics.reset();
                            await supabase.auth.signOut();
                        } catch (e) {
                            setLoggingOut(false);
                            Alert.alert('Error', 'Could not delete account. Please contact support@chipsstory.com');
                        }
                    },
                },
            ],
        );
    }

    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            {/* Header */}
            <View style={styles.header}>
                <View style={{ width: 36 }} />
                <Text style={styles.headerTitle}>Profile</Text>
                <View style={{ width: 36 }} />
            </View>

            {loading ? (
                <View style={styles.centered}>
                    <ActivityIndicator color={ACCENT} />
                </View>
            ) : (
                <View style={styles.content}>
                    {/* Avatar + email */}
                    <View style={styles.avatarSection}>
                        <View style={styles.avatar}>
                            <Text style={styles.avatarText}>{initials}</Text>
                        </View>
                        {email && <Text style={styles.email}>{email}</Text>}
                        <View style={styles.betaBadge}>
                            <Text style={styles.betaText}>BETA</Text>
                        </View>
                    </View>

                    {/* Actions */}
                    <View style={styles.card}>
                        <Row
                            icon="message"
                            label="Give Feedback"
                            onPress={() => {
                                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                                setShowFeedback(true);
                            }}
                        />
                        <View style={styles.divider} />
                        <Row
                            icon="lock.shield"
                            label="Privacy Policy"
                            onPress={() => WebBrowser.openBrowserAsync('https://chip-story.vercel.app/privacy')}
                        />
                        <View style={styles.divider} />
                        <Row
                            icon="doc.text"
                            label="Terms of Service"
                            onPress={() => WebBrowser.openBrowserAsync('https://chip-story.vercel.app/terms')}
                        />
                        <View style={styles.divider} />
                        <Row
                            icon="arrow.right.square"
                            label={loggingOut ? 'Signing out…' : 'Sign Out'}
                            onPress={handleLogout}
                            disabled={loggingOut}
                        />
                        <View style={styles.divider} />
                        <Row
                            icon="trash"
                            label="Delete Account"
                            onPress={handleDelete}
                            destructive
                        />
                    </View>

                    {/* Footer */}
                    <Text style={styles.version}>Chips Story · Beta</Text>
                </View>
            )}
            <Modal
                visible={showFeedback}
                animationType="slide"
                onRequestClose={() => setShowFeedback(false)}
            >
                <View style={[styles.feedbackContainer, {paddingTop: insets.top}]}>
                    <View style={styles.feedbackHeader}>
                        <View>
                            <Text style={styles.feedbackTitle}>Share feedback</Text>
                            <Text style={styles.feedbackSub}>Help us improve Chips Story</Text>
                        </View>
                        <Pressable onPress={() => setShowFeedback(false)} style={styles.feedbackSkip}>
                            <Text style={styles.feedbackSkipText}>Close</Text>
                        </Pressable>
                    </View>
                    <WebView
                        source={{uri: TALLY_FORM_URL}}
                        style={{flex: 1, backgroundColor: BG}}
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

function Row({ icon, label, onPress, destructive = false, disabled = false }: {
    icon: string; label: string; onPress: () => void;
    destructive?: boolean; disabled?: boolean;
}) {
    return (
        <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            onPress={onPress}
            disabled={disabled}
        >
            <IconSymbol name={icon as any} size={18} color={destructive ? RED : TEXT_DIM} />
            <Text style={[styles.rowLabel, destructive && { color: RED }]}>{label}</Text>
            <IconSymbol name="chevron.right" size={14} color={MUTED} />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    feedbackContainer: {
        flex: 1,
        backgroundColor: BG,
    },
    feedbackHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20,
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderBottomColor: BORDER,
    },
    feedbackTitle: {
        color: TEXT_PRIMARY,
        fontSize: 16,
        fontWeight: '700',
    },
    feedbackSub: {
        color: TEXT_DIM,
        fontSize: 12,
        marginTop: 2,
    },
    feedbackSkip: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        backgroundColor: SURFACE,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: BORDER,
    },
    feedbackSkipText: {
        color: TEXT_DIM,
        fontSize: 14,
        fontWeight: '600',
    },
    container: { flex: 1, backgroundColor: BG },
    centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },

    header: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingVertical: 14,
    },
    backBtn: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: SURFACE, justifyContent: 'center', alignItems: 'center',
    },
    headerTitle: { color: TEXT_PRIMARY, fontSize: 17, fontWeight: '700' },

    content: { flex: 1, paddingHorizontal: 20, paddingTop: 24 },

    avatarSection: { alignItems: 'center', marginBottom: 32, gap: 12 },
    avatar: {
        width: 72, height: 72, borderRadius: 36,
        backgroundColor: ACCENT + '18',
        borderWidth: 2, borderColor: ACCENT + '40',
        justifyContent: 'center', alignItems: 'center',
    },
    avatarText: { color: ACCENT, fontSize: 24, fontWeight: '800', letterSpacing: 1 },
    email: { color: TEXT_PRIMARY, fontSize: 15, fontWeight: '600' },
    betaBadge: {
        backgroundColor: ACCENT + '18', borderRadius: 6,
        paddingHorizontal: 10, paddingVertical: 3,
        borderWidth: 1, borderColor: ACCENT + '30',
    },
    betaText: { color: ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },

    card: {
        backgroundColor: SURFACE, borderRadius: 14,
        borderWidth: 1, borderColor: BORDER, overflow: 'hidden',
    },
    divider: { height: 1, backgroundColor: BORDER, marginHorizontal: 16 },
    row: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingHorizontal: 16, paddingVertical: 15,
    },
    rowPressed: { backgroundColor: BORDER + '60' },
    rowLabel: { flex: 1, color: TEXT_PRIMARY, fontSize: 15, fontWeight: '500' },

    version: {
        color: MUTED, fontSize: 12, textAlign: 'center',
        marginTop: 'auto', paddingBottom: 24,
    },
});
