// components/hand/creator-sheet.tsx
//
// The creator profile behind the handle badge and the end card: an avatar from
// Photos, the @handle, the line under it and the end card's call to action,
// with the end card itself previewed over the reel's last frame. Asked once,
// on the first export ("Not now" exports without it); opened again from the
// editor's End card tool, where it also switches the end card on this reel.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { font, radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { SheetGrabber } from '@/components/cs/layout';
import { Avatar, CANVAS_H, CANVAS_W, EndCard } from '@/components/hand/reel-overlay';
import { cleanHandle, keepAvatar, type CreatorProfile } from '@/lib/hand/creator';
import { reelLang } from '@/lib/hand/words';
import type { ReelStyle } from '@/lib/hand/style';

const PREVIEW_W = 104;
const CTA = { en: 'Follow for more poker', de: 'Folgen für mehr Poker' } as const;

export function CreatorSheet({ visible, mode, initial, background, reelStyle, outro, onOutro, onSave, onSkip, onClose }: {
    visible: boolean;
    /** 'export': asked before the first export; 'edit': from the End card tool. */
    mode: 'export' | 'edit';
    initial: CreatorProfile | null;
    /** The reel's last frame, under the end card preview. */
    background: string | null;
    reelStyle: ReelStyle;
    /** Whether this reel ends on the card; edit mode only. */
    outro: boolean;
    onOutro: (on: boolean) => void;
    onSave: (profile: CreatorProfile) => void;
    /** Export mode: export without a profile, and don't ask again. */
    onSkip: () => void;
    onClose: () => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const [handle, setHandle] = useState('');
    const [platforms, setPlatforms] = useState('');
    const [cta, setCta] = useState('');
    const [avatar, setAvatar] = useState<string | null>(null);
    const [photos, setPhotos] = useState<MediaLibrary.Asset[] | null>(null);
    const [picking, setPicking] = useState<string | null>(null);

    useEffect(() => {
        if (!visible) return;
        setHandle(initial?.handle ?? '');
        setPlatforms(initial?.platforms ?? '');
        setCta(initial?.cta ?? CTA[reelLang()]);
        setAvatar(initial?.avatar ?? null);
        setPhotos(null);
    }, [visible, initial]);

    const profile: CreatorProfile = { handle: cleanHandle(handle), avatar, platforms: platforms.trim(), cta: cta.trim() };
    const valid = profile.handle.length > 0;

    async function openPhotos() {
        if (photos) { setPhotos(null); return; }
        const { status } = await MediaLibrary.requestPermissionsAsync(false);
        if (status !== 'granted') return;
        const page = await MediaLibrary.getAssetsAsync({ first: 30, mediaType: 'photo', sortBy: [[MediaLibrary.SortBy.creationTime, false]] });
        setPhotos(page.assets);
    }

    async function pick(a: MediaLibrary.Asset) {
        if (picking) return;
        setPicking(a.id);
        try {
            const info = await MediaLibrary.getAssetInfoAsync(a.id);
            setAvatar(await keepAvatar(info.localUri ?? info.uri, a.width, a.height));
            setPhotos(null);
            void Haptics.selectionAsync();
        } catch {
            // A photo that can't be read: keep the current one.
        } finally {
            setPicking(null);
        }
    }

    const k = PREVIEW_W / CANVAS_W;
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <KeyboardAvoidingView behavior="padding" style={s.fill}>
                <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} accessibilityLabel="Close" />
                <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
                    <SheetGrabber />
                    <ScrollView contentContainerStyle={{ gap: 16 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                        <View style={s.head}>
                            <View style={[s.preview, { width: PREVIEW_W, height: PREVIEW_W * (CANVAS_H / CANVAS_W) }]}>
                                {background ? <Image source={{ uri: background }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={10} /> : null}
                                {valid ? (
                                    <View style={{ width: CANVAS_W, height: CANVAS_H, transform: [{ scale: k }], transformOrigin: 'top left' }}>
                                        <EndCard creator={profile} reelStyle={reelStyle} />
                                    </View>
                                ) : null}
                            </View>
                            <View style={{ flex: 1, gap: 6 }}>
                                <Text style={t.titleL}>{mode === 'export' ? 'Sign your reels' : 'End card'}</Text>
                                <Text style={[t.bodyS, { color: c.textSecondary }]}>
                                    Your @handle sits in the corner of the reel, and it ends on this card for three seconds. Set it once; it goes on every reel.
                                </Text>
                            </View>
                        </View>

                        <View style={s.avatarRow}>
                            <Avatar uri={avatar} handle={profile.handle || '?'} size={56} />
                            <Pressable onPress={() => void openPhotos()} hitSlop={8} accessibilityRole="button">
                                <Text style={[t.labelM, { color: c.accentInk }]}>{photos ? 'Close Photos' : avatar ? 'Change photo' : 'Choose a photo'}</Text>
                            </Pressable>
                            {avatar && !photos ? (
                                <Pressable onPress={() => setAvatar(null)} hitSlop={8} accessibilityRole="button">
                                    <Text style={[t.labelM, { color: c.textTertiary }]}>Remove</Text>
                                </Pressable>
                            ) : null}
                        </View>
                        {photos ? (
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                                {photos.map((a) => (
                                    <Pressable key={a.id} onPress={() => void pick(a)} style={[s.photo, { backgroundColor: c.surface }]} accessibilityLabel={`Use ${a.filename}`}>
                                        <Image source={{ uri: a.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                                        {picking === a.id ? <View style={[StyleSheet.absoluteFill, s.busy]}><ActivityIndicator color="#FFFFFF" /></View> : null}
                                    </Pressable>
                                ))}
                            </ScrollView>
                        ) : null}

                        <Field label="Handle" prefix="@" value={handle} onChange={setHandle} placeholder="yourname" autoFocus={mode === 'export' && !initial} />
                        <Field label="Under your name" value={platforms} onChange={setPlatforms} placeholder="Twitch · YouTube" />
                        <Field label="Call to action" value={cta} onChange={setCta} placeholder={CTA[reelLang()]} />

                        {mode === 'edit' ? (
                            <View style={s.rows}>
                                <Pressable onPress={() => onOutro(!outro)} style={s.row} accessibilityRole="switch" accessibilityState={{ checked: outro }}>
                                    <Text style={[t.bodyM, { flex: 1 }]}>End this reel on the card</Text>
                                    <Text style={[t.labelM, { color: outro ? c.accentInk : c.textTertiary }]}>{outro ? 'On' : 'Off'}</Text>
                                </Pressable>
                            </View>
                        ) : null}

                        <View style={{ gap: 10 }}>
                            <Button label={mode === 'export' ? 'Save and export' : 'Save'} disabled={!valid} onPress={() => onSave(profile)} />
                            <Button label={mode === 'export' ? 'Not now' : 'Cancel'} variant="ghost" onPress={mode === 'export' ? onSkip : onClose} />
                        </View>
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

function Field({ label, value, onChange, placeholder, prefix, autoFocus }: {
    label: string; value: string; onChange: (v: string) => void; placeholder: string; prefix?: string; autoFocus?: boolean;
}) {
    const { c } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <View style={{ gap: 6 }}>
            <Text style={[s.label, { color: c.textTertiary }]}>{label}</Text>
            <View style={[s.input, { backgroundColor: c.surface, borderColor: c.borderSubtle }]}>
                {prefix ? <Text style={[s.inputText, { color: c.textTertiary }]}>{prefix}</Text> : null}
                <TextInput
                    value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.textTertiary}
                    autoCapitalize={prefix ? 'none' : 'sentences'} autoCorrect={!prefix} autoFocus={autoFocus}
                    selectionColor={c.accentInk} style={[s.inputText, { flex: 1, color: c.text }]}
                />
            </View>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    fill: { flex: 1, justifyContent: 'flex-end' },
    sheet: {
        maxHeight: '92%', backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 10, paddingHorizontal: 20,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 6 },
    preview: { borderRadius: radius.sm, overflow: 'hidden', backgroundColor: '#0A0A12' },
    avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
    photo: { width: 64, height: 64, borderRadius: radius.xs, overflow: 'hidden' },
    busy: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
    label: { fontFamily: font.monoMedium, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' },
    input: { flexDirection: 'row', alignItems: 'center', height: 48, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 14, gap: 2 },
    inputText: { fontFamily: font.sans, fontSize: 16 },
    rows: { backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.borderSubtle, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52 },
});
