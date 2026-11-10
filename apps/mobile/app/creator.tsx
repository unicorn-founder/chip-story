// app/creator.tsx
//
// Profile → Your brand: the creator profile every hand reel is signed with, set up
// once instead of on the first export — the Instagram @handle and photo, the
// line under it, the two brand colours and the end card template with its call
// to action (components/hand/creator-form), or the end card designed by chat
// (components/hand/brand-chat-sheet). Auto edit puts the handle badge on every
// reel and ends it on the card from this.

import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { NavBar, SIDE } from '@/components/cs/layout';
import { CreatorForm } from '@/components/hand/creator-form';
import { BrandChatSheet } from '@/components/hand/brand-chat-sheet';
import { Icon } from '@/components/cs/icon';
import { frameAt } from '@/components/hand/reel-preview';
import { cleanHandle, getCreator, newCreator, setCreator, type CreatorProfile } from '@/lib/hand/creator';
import { allDrafts, styleOf } from '@/lib/hand/store';
import { t as i18n } from '@/lib/i18n';

const copy = i18n.account.creator;

export default function CreatorScreen() {
    return (
        <AppThemeProvider>
            <Creator />
        </AppThemeProvider>
    );
}

function Creator() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const saved = getCreator();
    const [draft, setDraft] = useState<CreatorProfile>(() => saved ?? newCreator());
    // The latest hand reel's last frame and style, so the previews look like your reels.
    const [latest] = useState(() => allDrafts().find((d) => d.frames) ?? null);
    const background = latest ? frameAt(latest.frames, latest.clip.duration) : null;
    const valid = cleanHandle(draft.handle).length > 0;
    const [chatOpen, setChatOpen] = useState(false);

    const save = () => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setCreator(draft);
        router.back();
    };
    const remove = () => {
        Alert.alert(copy.removeTitle, copy.removeBody, [
            { text: i18n.common.cancel, style: 'cancel' },
            { text: i18n.common.remove, style: 'destructive', onPress: () => { setCreator(null); router.back(); } },
        ]);
    };

    return (
        <KeyboardAvoidingView behavior="padding" style={[s.screen, { paddingTop: insets.top }]}>
            <NavBar title={i18n.account.shared.yourBrand} onBack={() => router.back()} />
            <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <Text style={[t.bodyM, { color: c.textSecondary }]}>{copy.intro}</Text>
                {/* The lazy way: say what you want and the end card is designed for you. */}
                <Pressable onPress={() => { void Haptics.selectionAsync(); setChatOpen(true); }} accessibilityRole="button"
                    style={({ pressed }) => [s.chat, pressed && { opacity: 0.85 }]}>
                    <View style={s.chatIcon}><Icon name="sparkles" size={18} color={c.onAccent} /></View>
                    <View style={{ flex: 1, gap: 2 }}>
                        <Text style={t.labelL}>{i18n.hand.brandChat.entry}</Text>
                        <Text style={[t.bodyS, { color: c.textSecondary }]}>{i18n.hand.brandChat.entryHint}</Text>
                    </View>
                    <Icon name="chevron-right" size={18} color={c.accentInk} />
                </Pressable>
                <CreatorForm value={draft} onChange={setDraft} background={background} reelStyle={latest ? styleOf(latest) : undefined} />
                <View style={{ gap: 10 }}>
                    <Button label={i18n.common.save} disabled={!valid} onPress={save} />
                    {saved ? <Button label={copy.remove} variant="ghost" onPress={remove} /> : null}
                </View>
            </ScrollView>
            <BrandChatSheet visible={chatOpen} value={draft} onChange={setDraft} background={background} reelStyle={latest ? styleOf(latest) : undefined} onClose={() => setChatOpen(false)} />
        </KeyboardAvoidingView>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.canvas },
    content: { paddingHorizontal: SIDE - 4, paddingTop: 8, gap: 24 },
    chat: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg, backgroundColor: c.accentSoft, borderWidth: 1, borderColor: `${c.accent}40` },
    chatIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
});
