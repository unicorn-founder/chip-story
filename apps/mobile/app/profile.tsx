// app/profile.tsx
//
// Profile (Figma "v2 · Profile"), opened from the avatar on Live: who you are,
// your lifetime net, ROI and events, then your brand (the @handle, colours and
// end card every hand reel is signed with), appearance, subscription, legal
// and account. Account starts with the username: what Live greets you by,
// kept on the account (user_metadata.username) so it follows you to other
// devices; unlike the @handle it never goes on a reel. Only reachable with an active subscription — the root layout
// routes everyone else to the paywall — so it always shows Pro.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, type Href } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import { supabase } from '@/services/supabase';
import { TERMS_URL, PRIVACY_URL } from '@/services/config';
import { analytics } from '@/services/mixpanel';
import { openSubscriptionManagement } from '@/services/purchases';
import { confirmDeleteAccount } from '@/services/account';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { fetchEventsWithSnapshots, lifetimeStats, money, type LifetimeStats } from '@/services/events';
import { font, radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme, type ThemePreference } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { Segmented } from '@/components/cs/segmented';
import { Button } from '@/components/cs/controls';
import { SheetModal } from '@/components/cs/sheet-modal';
import { AmbientGlow } from '@/components/live/ambient-glow';
import { GradientAvatar, USERNAME_MAX, saveUsername, useAccountEmail, useAccountUsername } from '@/components/live/profile-button';
import { Avatar } from '@/components/hand/reel-overlay';
import { endCardOf } from '@/components/hand/end-card';
import { useCreator } from '@/lib/hand/creator';
import { featureDefault, setFeatureHands } from '@/lib/hand/clip-upload';
import { unregisterPush } from '@/lib/push';
import { LANG_NAMES, LANGS, canChooseLanguage, chooseLanguage, chosenLanguage, formatNumber, lang, phoneLanguage, t as i18n, type Lang } from '@/lib/i18n';

const copy = i18n.account.profile;

const APPEARANCE: { key: ThemePreference; label: string }[] = [
    { key: 'system', get label() { return copy.system; } },
    { key: 'light', get label() { return copy.light; } },
    { key: 'dark', get label() { return copy.dark; } },
];

/** Profile → Language: the phone's language, then the six by their own names. */
const LANGUAGE_CHOICES: (Lang | null)[] = [null, ...LANGS];

/**
 * Picking a language remounts the screen (hooks/use-theme). This carries the
 * open list and the scroll position across it, so the switch looks in place.
 */
const carried = { languageOpen: false, scrollY: 0 };

export default function ProfileRoute() {
    return (
        <AppThemeProvider>
            <Profile />
        </AppThemeProvider>
    );
}

function Profile() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t, preference, setPreference } = useTheme();
    const s = useStyles(makeStyles);
    const email = useAccountEmail();
    const username = useAccountUsername();
    const [usernameOpen, setUsernameOpen] = useState(false);
    const creator = useCreator();
    const [stats, setStats] = useState<LifetimeStats | null>(null);
    const [loggingOut, setLoggingOut] = useState(false);
    const [languageOpen, setLanguageOpen] = useState(() => { const open = carried.languageOpen; carried.languageOpen = false; return open; });
    const [initialY] = useState(() => { const y = carried.scrollY; carried.scrollY = 0; return y; });
    const scrollY = useRef(initialY);
    /** Whether we may feature this user's hands in our marketing; null until read. */
    const [featureHands, setFeatureHandsState] = useState<boolean | null>(null);

    useEffect(() => { void featureDefault().then(setFeatureHandsState); }, []);

    function toggleFeatureHands() {
        if (featureHands === null) return;
        const next = !featureHands;
        setFeatureHandsState(next);
        setFeatureHands(next).catch((e) => {
            console.warn('[profile] Could not change featuring:', e);
            setFeatureHandsState(!next);
            Alert.alert(copy.featureFailedTitle, copy.featureFailedBody);
        });
    }

    useFocusEffect(useCallback(() => {
        if (SCREENSHOT_MODE) return;
        fetchEventsWithSnapshots().then((e) => setStats(lifetimeStats(e))).catch(() => {});
    }, []));

    function handleLogout() {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Alert.alert(i18n.common.signOut, i18n.account.shared.signOutConfirm, [
            { text: i18n.common.cancel, style: 'cancel' },
            {
                text: i18n.common.signOut,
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

    const openBrand = () => { void Haptics.selectionAsync(); router.push('/creator' as Href); };

    return (
        <View style={s.container}>
            <AmbientGlow strength={0.7} />
            <ScrollView
                contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: insets.bottom + 32 }}
                showsVerticalScrollIndicator={false}
                contentOffset={{ x: 0, y: initialY }}
                onScroll={(e) => { scrollY.current = e.nativeEvent.contentOffset.y; }}
                scrollEventThrottle={32}
            >
                <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={copy.backToLive} hitSlop={10} style={s.back}>
                    <Icon name="chevron-left" size={22} color={c.text} />
                    {/* The tab's name, Live in every language. */}
                    <Text style={t.labelM}>Live</Text>
                </Pressable>

                <View style={s.identity}>
                    <View style={s.avatarShadow}>
                        {creator?.avatar ? <Avatar uri={creator.avatar} handle={creator.handle} size={84} /> : <GradientAvatar email={email} size={84} />}
                    </View>
                    <Text style={t.titleL} numberOfLines={1}>{creator ? `@${creator.handle}` : username ?? email ?? ' '}</Text>
                    <View style={s.row}>
                        {(creator || username) && email ? <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>{email}</Text> : null}
                        <View style={[s.pro, { backgroundColor: c.accentSoft }]}><Text style={[t.caption, { color: c.accentInk }]}>PRO</Text></View>
                    </View>
                </View>

                {stats ? (
                    <View style={s.stats}>
                        <Stat value={stats.finished ? money(stats.net, stats.currency, true) : '—'} label={copy.net} color={stats.finished ? (stats.net >= 0 ? c.positive : c.negative) : undefined} />
                        <View style={[s.vDivider, { backgroundColor: c.borderSubtle }]} />
                        <Stat value={stats.roi == null ? '—' : `${formatNumber(Math.round(stats.roi))}%`} label={copy.roi} />
                        <View style={[s.vDivider, { backgroundColor: c.borderSubtle }]} />
                        <Stat value={formatNumber(stats.events)} label={copy.events} />
                    </View>
                ) : null}

                <View style={s.groups}>
                    <Group title={i18n.account.shared.yourBrand}>
                        <Row
                            icon="sparkles"
                            label={creator ? copy.brandRow : copy.signReels}
                            detail={creator ? endCardOf(creator.outro).name : copy.signReelsDetail}
                            onPress={openBrand}
                            leading={creator ? (
                                <View style={s.swatches}>
                                    {[creator.primary, creator.secondary].map((col, i) => (col ? <View key={i} style={[s.swatch, { backgroundColor: col, borderColor: c.borderSubtle }]} /> : null))}
                                </View>
                            ) : undefined}
                        />
                        <Row
                            icon="star"
                            label={copy.featureHands}
                            detail={featureHands === null ? '' : featureHands ? i18n.common.on : i18n.common.off}
                            onPress={toggleFeatureHands}
                        />
                    </Group>

                    <Group title={copy.appearance}>
                        <View style={{ padding: 8 }}>
                            <Segmented options={APPEARANCE} value={preference} onChange={setPreference} />
                        </View>
                        {canChooseLanguage ? (
                            <Row icon="globe" label={copy.language} detail={LANG_NAMES[lang]} onPress={() => setLanguageOpen((o) => !o)} />
                        ) : null}
                        {canChooseLanguage && languageOpen ? LANGUAGE_CHOICES.map((choice) => (
                            <Choice
                                key={choice ?? 'phone'}
                                label={choice ? LANG_NAMES[choice] : `${copy.languagePhone} · ${LANG_NAMES[phoneLanguage()]}`}
                                selected={choice === chosenLanguage()}
                                // Switches every screen at once, as Appearance does.
                                onPress={() => {
                                    void Haptics.selectionAsync();
                                    carried.languageOpen = true;
                                    carried.scrollY = scrollY.current;
                                    chooseLanguage(choice);
                                }}
                            />
                        )) : null}
                    </Group>

                    <Group title={copy.subscription}>
                        <Row icon="credit-card" label="Poker Creator Pro" detail={copy.manage} onPress={() => void openSubscriptionManagement()} />
                    </Group>

                    <Group title={copy.account}>
                        <Row icon="user" label={copy.username} detail={username ?? copy.usernameNotSet} onPress={() => setUsernameOpen(true)} />
                        <Row icon="shield" label={i18n.account.shared.privacy} onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL)} />
                        <Row icon="file-text" label={i18n.account.shared.terms} onPress={() => void WebBrowser.openBrowserAsync(TERMS_URL)} />
                        <Row icon="log-out" label={loggingOut ? copy.signingOut : i18n.common.signOut} onPress={handleLogout} destructive />
                        <Row icon="trash" label={i18n.account.shared.deleteAccount} onPress={() => confirmDeleteAccount(setLoggingOut)} destructive />
                    </Group>
                </View>

                <Text style={[t.numS, s.version]}>Poker Creator {Constants.expoConfig?.version ?? ''}</Text>
            </ScrollView>

            <UsernameSheet visible={usernameOpen} current={username} onClose={() => setUsernameOpen(false)} />
        </View>
    );
}

/** Profile → Username: one field, saved to the account; emptied, the greeting goes back to the email. */
function UsernameSheet({ visible, current, onClose }: { visible: boolean; current: string | null; onClose: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const [value, setValue] = useState(current ?? '');
    const [saving, setSaving] = useState(false);
    // Each time it opens, it starts from what's saved.
    useEffect(() => { if (visible) setValue(current ?? ''); }, [visible, current]);

    async function save() {
        setSaving(true);
        try {
            await saveUsername(value);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onClose();
        } catch {
            Alert.alert(copy.usernameFailedTitle, copy.usernameFailedBody);
        } finally {
            setSaving(false);
        }
    }

    return (
        <SheetModal visible={visible} onClose={onClose} avoidKeyboard>
            <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
                <View style={s.grabber} />
                <View style={{ gap: 4 }}>
                    <Text style={t.titleM}>{copy.usernameTitle}</Text>
                    <Text style={[t.bodyS, { color: c.textSecondary }]}>{copy.usernameBody}</Text>
                </View>
                <TextInput
                    value={value}
                    onChangeText={setValue}
                    placeholder={copy.usernamePlaceholder}
                    placeholderTextColor={c.textTertiary}
                    selectionColor={c.accentInk}
                    maxLength={USERNAME_MAX}
                    autoFocus
                    autoCapitalize="words"
                    autoCorrect={false}
                    autoComplete="nickname"
                    textContentType="nickname"
                    returnKeyType="done"
                    onSubmitEditing={() => void save()}
                    style={[s.field, { color: c.text }]}
                />
                <Button label={i18n.common.save} onPress={() => void save()} loading={saving} disabled={saving} />
            </View>
        </SheetModal>
    );
}

function Stat({ value, label, color }: { value: string; label: string; color?: string }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            <Text style={[t.numL, color ? { color } : null]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
            <Text style={[t.caption, { color: c.textTertiary }]}>{label}</Text>
        </View>
    );
}

/** A titled surface; rows inside get hairline dividers. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const rows = React.Children.toArray(children);
    return (
        <View style={{ gap: 8 }}>
            <Text style={[t.labelS, { color: c.textTertiary, paddingHorizontal: 4 }]}>{title}</Text>
            <View style={[s.group, { backgroundColor: c.surface }]}>
                {rows.map((row, i) => (
                    <React.Fragment key={i}>
                        {i > 0 ? <View style={[s.divider, { backgroundColor: c.hairline }]} /> : null}
                        {row}
                    </React.Fragment>
                ))}
            </View>
        </View>
    );
}

/** One of Language's options, ticked when it's the one in use. */
function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} style={({ pressed }) => [s.listRow, pressed && { backgroundColor: c.raised }]}>
            <View style={{ width: 20 }} />
            <Text style={[t.labelM, { color: c.text, flex: 1 }]} numberOfLines={1}>{label}</Text>
            {selected ? <Icon name="check" size={18} color={c.accentInk} /> : null}
        </Pressable>
    );
}

function Row({ icon, label, detail, onPress, destructive = false, leading }: {
    icon: IconName;
    label: string;
    detail?: string;
    onPress: () => void;
    destructive?: boolean;
    leading?: React.ReactNode;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const fg = destructive ? c.negative : c.text;
    return (
        <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.listRow, pressed && { backgroundColor: c.raised }]}>
            <Icon name={icon} size={20} color={destructive ? c.negative : c.accentInk} />
            <Text style={[t.labelM, { color: fg, flex: 1 }]} numberOfLines={1}>{label}</Text>
            {leading}
            {detail ? <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>{detail}</Text> : null}
            {!destructive ? <Icon name="chevron-right" size={14} color={c.textTertiary} /> : null}
        </Pressable>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    sheet: {
        gap: 16, paddingHorizontal: 20, paddingTop: 10, backgroundColor: c.surface,
        borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, borderWidth: 1, borderColor: c.borderSubtle,
    },
    grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: c.borderStrong },
    field: {
        height: 54, paddingHorizontal: 16, borderRadius: radius.md, backgroundColor: c.canvas,
        borderWidth: 1, borderColor: c.borderStrong, fontFamily: font.sansMedium, fontSize: 17,
    },
    back: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8 },
    identity: { alignItems: 'center', gap: 8, paddingTop: 4, paddingBottom: 22, paddingHorizontal: 20 },
    avatarShadow: { borderRadius: 42, shadowColor: c.accent, shadowOpacity: 0.35, shadowRadius: 28, shadowOffset: { width: 0, height: 10 }, marginBottom: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    pro: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
    stats: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 22 },
    vDivider: { width: 1, height: 36 },
    groups: { paddingHorizontal: 16, gap: 18 },
    group: { borderRadius: 20, overflow: 'hidden' },
    divider: { height: 1, marginLeft: 50 },
    listRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, minHeight: 52 },
    swatches: { flexDirection: 'row', gap: 4 },
    swatch: { width: 12, height: 12, borderRadius: 6, borderWidth: 1 },
    version: { color: c.textTertiary, textAlign: 'center', marginTop: 24 },
});
