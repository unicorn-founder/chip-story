// components/hand/ready-sheet.tsx
//
// "Ready to post" (Figma 61:1083): the exported reel is already in Photos;
// this sheet hands it to Instagram Stories / Reels, WhatsApp, Telegram or the
// system share sheet, and offers the watermark switch, the format, and the
// switch that lets us feature the hand in our marketing (lib/hand/clip-upload).

import React from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Share from 'react-native-share';
import * as ExpoSharing from 'expo-sharing';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { IconButton } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { Divider, SheetGrabber } from '@/components/cs/layout';
import { t as tr } from '@/lib/i18n';

/** Same Facebook app id snapshot-detail uses for Instagram Stories. */
const FACEBOOK_APP_ID = '934211069229145';

type Target = { key: string; label: string; icon: IconName };
const TARGETS: Target[] = [
    { key: 'stories', label: 'Stories', icon: 'instagram' },
    { key: 'reels', label: 'Reels', icon: 'film' },
    { key: 'whatsapp', label: 'WhatsApp', icon: 'message' },
    { key: 'telegram', label: 'Telegram', icon: 'send' },
    { key: 'more', get label() { return tr.hand.ready.more; }, icon: 'more' },
];

export function ReadySheet({ visible, videoUri, posterUri, watermark, onToggleWatermark, feature, onToggleFeature, onClose }: {
    visible: boolean;
    videoUri: string | null;
    posterUri: string | null;
    watermark: boolean;
    onToggleWatermark: () => void;
    feature: boolean;
    onToggleFeature: () => void;
    onClose: () => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();

    async function share(key: string) {
        if (!videoUri) return;
        const url = videoUri;
        try {
            if (key === 'stories' && Platform.OS === 'ios') {
                await Share.shareSingle({ social: Share.Social.INSTAGRAM_STORIES, backgroundVideo: url, appId: FACEBOOK_APP_ID } as never);
            } else if (key === 'reels' || key === 'stories') {
                await Share.shareSingle({ social: Share.Social.INSTAGRAM, url, type: 'video/mp4' } as never);
            } else if (key === 'whatsapp') {
                await Share.shareSingle({ social: Share.Social.WHATSAPP, url, type: 'video/mp4' } as never);
            } else if (key === 'telegram') {
                await Share.shareSingle({ social: Share.Social.TELEGRAM, url, type: 'video/mp4' } as never);
            } else {
                await ExpoSharing.shareAsync(url, { mimeType: 'video/mp4', UTI: 'public.mpeg-4' });
            }
        } catch {
            // The app isn't installed or the user backed out: fall back to the system sheet.
            if (key !== 'more') await ExpoSharing.shareAsync(url, { mimeType: 'video/mp4', UTI: 'public.mpeg-4' }).catch(() => {});
        }
    }

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={s.fill}>
                <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} accessibilityLabel={tr.common.close} />
                <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
                    <SheetGrabber />
                    <View style={s.head}>
                        {posterUri ? <Image source={{ uri: posterUri }} style={s.poster} contentFit="cover" /> : <View style={[s.poster, { backgroundColor: c.surface }]} />}
                        <View style={{ flex: 1, gap: 4 }}>
                            <Text style={t.titleL}>{tr.hand.ready.title}</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <Icon name="check" size={14} color={c.positive} />
                                <Text style={[t.bodyS, { color: c.textSecondary }]}>{tr.hand.ready.saved}</Text>
                            </View>
                        </View>
                        <IconButton icon="close" variant="plain" onPress={onClose} accessibilityLabel={tr.common.close} />
                    </View>
                    <View style={s.targets}>
                        {TARGETS.map((x) => (
                            <Pressable key={x.key} onPress={() => share(x.key)} style={({ pressed }) => [s.target, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={tr.hand.ready.shareTo(x.label)}>
                                <View style={[s.targetTile, x.key === 'reels' || x.key === 'stories' ? { backgroundColor: c.accent } : { backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle }]}>
                                    <Icon name={x.icon} size={24} color={x.key === 'reels' || x.key === 'stories' ? c.onAccent : c.text} />
                                </View>
                                <Text style={[t.labelS, { color: c.textSecondary }]}>{x.label}</Text>
                            </Pressable>
                        ))}
                    </View>
                    <View style={s.rows}>
                        <Pressable onPress={onToggleWatermark} style={s.row} accessibilityRole="switch" accessibilityState={{ checked: watermark }}>
                            <Text style={[t.bodyM, { flex: 1 }]}>{tr.hand.ready.watermark}</Text>
                            <Text style={[t.labelM, { color: watermark ? c.accentInk : c.textTertiary }]}>{watermark ? tr.common.on : tr.common.off}</Text>
                        </Pressable>
                        <Divider />
                        <View style={s.row}>
                            <Text style={[t.bodyM, { flex: 1 }]}>{tr.hand.ready.format}</Text>
                            <Text style={[t.labelM, { color: c.textTertiary }]}>{tr.hand.ready.formatValue}</Text>
                        </View>
                        <Divider />
                        <Pressable onPress={onToggleFeature} style={[s.row, s.tallRow]} accessibilityRole="switch" accessibilityState={{ checked: feature }}>
                            <View style={{ flex: 1, gap: 2 }}>
                                <Text style={t.bodyM}>{tr.hand.ready.feature}</Text>
                                <Text style={[t.bodyS, { color: c.textSecondary }]}>{tr.hand.ready.featureBody}</Text>
                            </View>
                            <Text style={[t.labelM, { color: feature ? c.accentInk : c.textTertiary }]}>{feature ? tr.common.on : tr.common.off}</Text>
                        </Pressable>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    fill: { flex: 1, justifyContent: 'flex-end' },
    sheet: {
        backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 10, paddingHorizontal: 20, gap: 18,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 6 },
    poster: { width: 52, height: 92, borderRadius: radius.sm },
    targets: { flexDirection: 'row', justifyContent: 'space-between' },
    target: { alignItems: 'center', gap: 6 },
    targetTile: { width: 56, height: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
    rows: { backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.borderSubtle, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52 },
    tallRow: { gap: 12, paddingVertical: 12 },
});
