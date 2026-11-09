// components/hand/read-banner.tsx
//
// The hand read, everywhere else in the app: after "Leave it running" a pill
// floats above the bottom bar of every screen outside the hand flow while the
// cards are read, then says the reel is ready (or that the read failed) until
// the result has been opened. Tapping it goes back into the flow. Not at the
// top: there it sat on every screen's back, share and more buttons, and on
// Live's event switcher and avatar, for as long as the read ran.

import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { HAND_ROUTES, nextAfterCards } from '@/lib/hand/routes';
import { openDraft, updateHandDraft, useHandDraft, useHandDrafts, type HandDraft } from '@/lib/hand/store';
import { t } from '@/lib/i18n';

const STEP_LABEL = {
    get sampling() { return t.hand.banner.sampling; }, get uploading() { return t.hand.banner.uploading; },
    get overview() { return t.hand.findingHands; }, get board() { return t.hand.readingBoard; },
};

export function HandReadBanner() {
    return (
        <AppThemeProvider>
            <Banner />
        </AppThemeProvider>
    );
}

/** Above the tab bar's capsule and the bottom buttons screens pin over their content (event detail's, 56 high). */
const BAR_CLEARANCE = 84;

/** Waiting on, or not yet looked at: what the banner is about. */
const pending = (x: HandDraft) => (x.read.step !== 'done' && x.read.step !== 'error') || x.readSeen === false;

function Banner() {
    const current = useHandDraft();
    const drafts = useHandDrafts();
    // The draft being worked on, else the most recent other one still reading or unseen.
    const d = current && pending(current) ? current : drafts.find(pending) ?? null;
    const pathname = usePathname();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c } = useTheme();
    if (!d || pathname.startsWith('/hand/')) return null;
    const step = d.read.step;
    const busy = step !== 'done' && step !== 'error';
    // A finished read shows until it has been looked at; drafts from before this field never do.
    if (!busy && d.readSeen !== false) return null;

    const open = () => {
        void Haptics.selectionAsync();
        openDraft(d.id);
        if (!busy) updateHandDraft((x) => ({ ...x, readSeen: true }), d.id);
        router.push(busy || step === 'error' ? HAND_ROUTES.reading : nextAfterCards(d));
    };
    const title = busy ? t.hand.banner.reading : step === 'error' ? t.hand.banner.failed : t.hand.banner.ready;
    const detail = busy ? STEP_LABEL[step] : step === 'error' ? t.hand.banner.tapRetry : t.hand.banner.tapCheck;

    return (
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { top: undefined, bottom: Math.max(insets.bottom, 16) + BAR_CLEARANCE }]}>
            <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${title}. ${detail}`}
                style={[s.pill, { backgroundColor: c.surface, borderColor: c.borderSubtle, shadowColor: '#0F1222' }]}>
                <View style={[s.badge, { backgroundColor: step === 'error' ? c.negativeSoft : c.accentSoft }]}>
                    {busy
                        ? <ActivityIndicator size="small" color={c.accentInk} />
                        : <Icon name={step === 'error' ? 'alert' : 'check'} size={16} color={step === 'error' ? c.negative : c.accentInk} />}
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                    <Text style={[s.title, { color: c.text }]} numberOfLines={1}>{title}</Text>
                    <Text style={[s.detail, { color: c.textSecondary }]} numberOfLines={1}>{detail}</Text>
                </View>
                <Icon name="chevron-right" size={18} color={c.textTertiary} />
            </Pressable>
        </View>
    );
}

const s = StyleSheet.create({
    pill: {
        alignSelf: 'center', width: '92%', maxWidth: 420, flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingVertical: 10, paddingLeft: 10, paddingRight: 14, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth,
        shadowOpacity: 0.14, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6,
    },
    badge: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    title: { fontFamily: font.sansSemiBold, fontSize: 15 },
    detail: { fontFamily: font.sans, fontSize: 13 },
});
