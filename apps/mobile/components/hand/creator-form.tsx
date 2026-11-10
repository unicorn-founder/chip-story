// components/hand/creator-form.tsx
//
// The creator profile, edited: the end card previewed large with every
// template as a thumbnail to pick from, the Instagram @handle and photo, the
// line under the handle, the two brand colours and the call to action. Shared
// by Profile → Your brand (app/creator.tsx) and the editor's sheet (first export,
// End card); both keep it with setCreator. Everything previews live.

import React, { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as MediaLibrary from 'expo-media-library';
import * as Haptics from 'expo-haptics';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Avatar, CANVAS_H, CANVAS_W } from '@/components/hand/reel-overlay';
import { END_CARDS, EndCard, endCardOf } from '@/components/hand/end-card';
import { cleanHandle, keepAvatar, type CreatorProfile, type OutroTemplate } from '@/lib/hand/creator';
import { SWATCHES, isHex, normalizeHex, type ReelStyle } from '@/lib/hand/style';
import { t as tr } from '@/lib/i18n';

const PREVIEW_W = 168;
const THUMB_W = 72;

export function CreatorForm({ value, onChange, background, reelStyle, autoFocus = false, card = true }: {
    value: CreatorProfile;
    onChange: (next: CreatorProfile) => void;
    /** A reel's last frame, under the previews; a felt green without one. */
    background: string | null;
    reelStyle?: ReelStyle;
    autoFocus?: boolean;
    /** The end card preview and templates; Your brand shows the end card editor's own instead. */
    card?: boolean;
}) {
    const { c, t } = useTheme();
    const [photos, setPhotos] = useState<MediaLibrary.Asset[] | null>(null);
    const [picking, setPicking] = useState<string | null>(null);
    const set = (patch: Partial<CreatorProfile>) => onChange({ ...value, ...patch });
    const shown: CreatorProfile = { ...value, handle: cleanHandle(value.handle) || tr.hand.creator.sampleHandle };
    const handle = cleanHandle(value.handle);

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
            set({ avatar: await keepAvatar(info.localUri ?? info.uri, a.width, a.height) });
            setPhotos(null);
            void Haptics.selectionAsync();
        } catch {
            // A photo that can't be read: keep the current one.
        } finally {
            setPicking(null);
        }
    }

    return (
        <View style={{ gap: 22 }}>
            {card ? (<>
            <View style={{ alignItems: 'center', gap: 8 }}>
                <Preview creator={shown} width={PREVIEW_W} background={background} reelStyle={reelStyle} />
                <Text style={[t.bodyS, { color: c.textTertiary }]}>{tr.hand.creator.afterClip(endCardOf(value.outro).name)}</Text>
            </View>

            <Section label={tr.hand.creator.endCard}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} style={{ marginHorizontal: -20 }}>
                    <View style={{ width: 10 }} />
                    {END_CARDS.map((tpl) => {
                        const on = tpl.id === value.outro;
                        return (
                            <Pressable key={tpl.id} onPress={() => { void Haptics.selectionAsync(); set({ outro: tpl.id as OutroTemplate }); }}
                                style={{ alignItems: 'center', gap: 5 }} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={tr.hand.creator.endCardA11y(tpl.name)}>
                                <View style={[s.thumb, { borderColor: on ? c.accentInk : 'transparent' }]}>
                                    <Preview creator={{ ...shown, outro: tpl.id }} width={THUMB_W} background={background} reelStyle={reelStyle} />
                                </View>
                                <Text style={[s.thumbName, { color: on ? c.accentInk : c.textSecondary }]}>{tpl.name}</Text>
                            </Pressable>
                        );
                    })}
                    <View style={{ width: 10 }} />
                </ScrollView>
            </Section>
            </>) : null}

            <Section label="Instagram">
                <View style={s.avatarRow}>
                    <Avatar uri={value.avatar} handle={handle || '?'} size={56} />
                    <Pressable onPress={() => void openPhotos()} hitSlop={8} accessibilityRole="button">
                        <Text style={[t.labelM, { color: c.accentInk }]}>{photos ? tr.hand.creator.closePhotos : value.avatar ? tr.hand.creator.changePhoto : tr.hand.creator.choosePhoto}</Text>
                    </Pressable>
                    {value.avatar && !photos ? (
                        <Pressable onPress={() => set({ avatar: null })} hitSlop={8} accessibilityRole="button">
                            <Text style={[t.labelM, { color: c.textTertiary }]}>{tr.common.remove}</Text>
                        </Pressable>
                    ) : null}
                </View>
                {photos ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        {photos.map((a) => (
                            <Pressable key={a.id} onPress={() => void pick(a)} style={[s.photo, { backgroundColor: c.surface }]} accessibilityLabel={tr.hand.creator.usePhoto(a.filename)}>
                                <Image source={{ uri: a.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                                {picking === a.id ? <View style={[StyleSheet.absoluteFill, s.busy]}><ActivityIndicator color="#FFFFFF" /></View> : null}
                            </Pressable>
                        ))}
                    </ScrollView>
                ) : null}
                <Field prefix="@" value={value.handle} onChange={(v) => set({ handle: v })} placeholder={tr.hand.creator.handlePlaceholder} autoFocus={autoFocus}
                    action={handle ? { label: tr.hand.creator.check, onPress: () => void Linking.openURL(`https://www.instagram.com/${encodeURIComponent(handle)}/`) } : undefined} />
                <Field label={tr.hand.creator.underName} value={value.platforms} onChange={(v) => set({ platforms: v })} placeholder={tr.hand.creator.underNamePlaceholder} />
            </Section>

            <Section label={tr.hand.creator.colours}>
                <ColorRow label={tr.hand.creator.primary} hint={tr.hand.creator.primaryHint} value={value.primary} onChange={(v) => set({ primary: v })} />
                <ColorRow label={tr.hand.creator.secondary} hint={tr.hand.creator.secondaryHint} value={value.secondary} onChange={(v) => set({ secondary: v })} />
            </Section>

            <Section label={tr.hand.creator.cta}>
                <Field value={value.cta} onChange={(v) => set({ cta: v })} placeholder={tr.hand.creator.ctaPlaceholder} />
            </Section>
        </View>
    );
}

/** The end card on the canvas, scaled to `width`, over the background (blurred where the template blurs it). */
export function Preview({ creator, width, background, reelStyle }: { creator: CreatorProfile; width: number; background: string | null; reelStyle?: ReelStyle }) {
    const k = width / CANVAS_W;
    const blur = endCardOf(creator.outro).blur;
    return (
        <View style={{ width, height: width * (CANVAS_H / CANVAS_W), borderRadius: width > 100 ? 14 : 8, overflow: 'hidden' }}>
            {background
                ? <Image source={{ uri: background }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={blur ? Math.max(3, width / 14) : 0} transition={0} />
                : <LinearGradient colors={['#1F5C45', '#0B241B']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />}
            <View style={{ width: CANVAS_W, height: CANVAS_H, transform: [{ scale: k }], transformOrigin: 'top left' }}>
                <EndCard creator={creator} reelStyle={reelStyle} />
            </View>
        </View>
    );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
    const { c } = useTheme();
    return (
        <View style={{ gap: 10 }}>
            <Text style={[s.label, { color: c.textTertiary }]}>{label}</Text>
            {children}
        </View>
    );
}

function Field({ label, value, onChange, placeholder, prefix, autoFocus, action }: {
    label?: string; value: string; onChange: (v: string) => void; placeholder: string; prefix?: string; autoFocus?: boolean;
    action?: { label: string; onPress: () => void };
}) {
    const { c } = useTheme();
    return (
        <View style={{ gap: 6 }}>
            {label ? <Text style={[s.sublabel, { color: c.textSecondary }]}>{label}</Text> : null}
            <View style={[s.input, { backgroundColor: c.surface, borderColor: c.borderSubtle }]}>
                {prefix ? <Text style={[s.inputText, { color: c.textTertiary }]}>{prefix}</Text> : null}
                <TextInput
                    value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.textTertiary}
                    autoCapitalize={prefix ? 'none' : 'sentences'} autoCorrect={!prefix} autoFocus={autoFocus}
                    selectionColor={c.accentInk} style={[s.inputText, { flex: 1, color: c.text }]}
                />
                {action ? (
                    <Pressable onPress={action.onPress} hitSlop={8} accessibilityRole="link">
                        <Text style={[s.inputAction, { color: c.accentInk }]}>{action.label}</Text>
                    </Pressable>
                ) : null}
            </View>
        </View>
    );
}

/** "Auto" (the reel style's colour), the swatches, and a hex field for any other. */
function ColorRow({ label, hint, value, onChange }: { label: string; hint: string; value: string | null; onChange: (v: string | null) => void }) {
    const { c } = useTheme();
    const [hex, setHex] = useState('');
    const commit = () => { if (isHex(hex)) { onChange(normalizeHex(hex)); setHex(''); } };
    const current = value?.toUpperCase() ?? null;
    const custom = !!current && !SWATCHES.includes(current);
    const ring = { borderColor: c.accentInk, borderWidth: 2.5 };
    return (
        <View style={{ gap: 7 }}>
            <Text style={[s.sublabel, { color: c.textSecondary }]}>{label}<Text style={{ color: c.textTertiary }}>{`  ·  ${hint}`}</Text></Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, alignItems: 'center' }} keyboardShouldPersistTaps="handled">
                <Pressable onPress={() => onChange(null)} accessibilityLabel={tr.hand.creator.automatic(label)}
                    style={[s.auto, { backgroundColor: c.surface, borderColor: current === null ? c.accentInk : c.borderSubtle }, current === null && { borderWidth: 2 }]}>
                    <Text style={[s.autoText, { color: current === null ? c.accentInk : c.textSecondary }]}>{tr.hand.creator.auto}</Text>
                </Pressable>
                {SWATCHES.map((col) => (
                    <Pressable key={col} onPress={() => { void Haptics.selectionAsync(); onChange(col); }} accessibilityLabel={`${label}: ${col}`}
                        style={[s.swatch, { backgroundColor: col, borderColor: c.borderSubtle }, current === col && ring]} />
                ))}
                <View style={[s.hexBox, { backgroundColor: c.surface, borderColor: custom ? c.accentInk : c.borderSubtle }]}>
                    {custom ? <View style={[s.hexDot, { backgroundColor: current! }]} /> : <Text style={[s.hexHash, { color: c.textTertiary }]}>#</Text>}
                    <TextInput value={hex} onChangeText={setHex} placeholder={custom ? current!.slice(1) : 'hex'}
                        placeholderTextColor={c.textTertiary} autoCapitalize="characters" autoCorrect={false} maxLength={7}
                        style={[s.hexInput, { color: c.text }]} returnKeyType="done" onSubmitEditing={commit} onBlur={commit} />
                </View>
            </ScrollView>
        </View>
    );
}

const s = StyleSheet.create({
    label: { fontFamily: font.monoMedium, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' },
    sublabel: { fontFamily: font.sansMedium, fontSize: 13 },
    thumb: { borderWidth: 2.5, borderRadius: 11, padding: 1.5 },
    thumbName: { fontFamily: font.sansMedium, fontSize: 11 },
    avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
    photo: { width: 64, height: 64, borderRadius: radius.xs, overflow: 'hidden' },
    busy: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
    input: { flexDirection: 'row', alignItems: 'center', height: 48, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 14, gap: 2 },
    inputText: { fontFamily: font.sans, fontSize: 16 },
    inputAction: { fontFamily: font.sansSemiBold, fontSize: 14, marginLeft: 8 },
    auto: { height: 32, paddingHorizontal: 12, borderRadius: radius.full, borderWidth: 1, justifyContent: 'center' },
    autoText: { fontFamily: font.sansMedium, fontSize: 13 },
    swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1 },
    hexBox: { height: 32, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: radius.full, borderWidth: 1 },
    hexDot: { width: 16, height: 16, borderRadius: 8 },
    hexHash: { fontFamily: font.monoMedium, fontSize: 13 },
    hexInput: { width: 66, padding: 0, fontFamily: font.monoMedium, fontSize: 13 },
});
