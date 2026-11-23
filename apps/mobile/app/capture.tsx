// app/capture.tsx
//
// The Add sheet (Figma "v2 · Add sheet", with Tell a hand from 337:134),
// opened by the + in the tab bar and by Event detail's "Add": the one place
// anything is added to an event's timeline. Scanning the stack is the big
// card; typing it, a photo, a hand reel, telling a hand (a table replay,
// app/hand/tell.tsx) and a note are the grid; starting a new event sits at
// the bottom. It adds to
// `eventId` when given, otherwise to the live event; Scan and Type pick an
// event first when there is neither, and a photo or note needs one.

import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';
import { fetchEventsWithSnapshots, pickLiveEvent, type EventWithSnapshots } from '@/services/events';
import { HAND_REEL_ROUTE } from '@/lib/hand/routes';
import { tellRoute } from '@/lib/replay/routes';
import { t as i18n } from '@/lib/i18n';

const STACKS_PHOTO = require('@/assets/images/stacks-header.jpg');
const copy = i18n.chips.add;

export default function CaptureRoute() {
    return (
        <AppThemeProvider>
            <AddSheet />
        </AppThemeProvider>
    );
}

function AddSheet() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const { eventId } = useLocalSearchParams<{ eventId?: string }>();
    const [target, setTarget] = useState<EventWithSnapshots | null>(null);
    const slide = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        Animated.timing(slide, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
        fetchEventsWithSnapshots()
            .then((all) => setTarget(all.find((e) => e.id === eventId) ?? pickLiveEvent(all)))
            .catch(() => {});
    }, [slide, eventId]);

    // Slides down and fades the backdrop before the screen goes, like every sheet (cs/sheet-modal).
    const close = () => Animated.timing(slide, { toValue: 1, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => router.back());
    const go = (path: Href) => {
        void Haptics.selectionAsync();
        router.replace(path);
    };
    const moment = (kind: 'photo' | 'note') => target ? () => go({ pathname: '/add-moment', params: { kind, eventId: target.id } } as Href) : undefined;

    return (
        <View style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay, opacity: slide.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
                <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={i18n.common.close} />
            </Animated.View>
            <Animated.View
                style={[
                    styles.sheet,
                    { backgroundColor: c.surface, paddingBottom: insets.bottom + 18 },
                    { transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 700] }) }] },
                ]}
            >
                <SheetGrabber />
                <View style={styles.head}>
                    <View style={{ flex: 1, gap: 3 }}>
                        <Text style={t.titleL}>{copy.title}</Text>
                        <Text style={[t.caption, { color: c.textTertiary }]} numberOfLines={1}>
                            {target ? target.name : copy.pickEventNext}
                        </Text>
                    </View>
                    <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={i18n.common.close} hitSlop={10} style={[styles.close, { backgroundColor: c.raised }]}>
                        <Icon name="close" size={16} color={c.textSecondary} />
                    </Pressable>
                </View>

                <Pressable
                    onPress={() => go(target ? { pathname: '/select-event', params: { eventId: target.id } } : '/select-event')}
                    accessibilityRole="button"
                    accessibilityLabel={copy.scan}
                    style={({ pressed }) => [styles.scan, pressed && { opacity: 0.9 }]}
                >
                    <LinearGradient colors={['#7857FA', '#4A2BC7']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                    <Image source={STACKS_PHOTO} style={styles.scanPhoto} resizeMode="cover" />
                    <LinearGradient
                        colors={['#6140E0', 'rgba(97,64,224,0.15)', 'rgba(97,64,224,0)']}
                        locations={[0, 0.6, 1]}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={styles.scanPhoto}
                    />
                    <View style={styles.scanCopy}>
                        <View style={styles.scanIcon}><Icon name="scan" size={20} color="#FFFFFF" /></View>
                        <View style={{ gap: 2 }}>
                            <Text style={[t.titleM, { color: '#FFFFFF' }]}>{copy.scan}</Text>
                            <Text style={[t.bodyS, { color: 'rgba(255,255,255,0.75)' }]}>{copy.scanSub}</Text>
                        </View>
                    </View>
                </Pressable>

                <View style={styles.grid}>
                    <Tile icon="pencil" title={copy.type} sub={copy.typeSub} onPress={() => go(target ? { pathname: '/type-stack', params: { eventId: target.id } } : '/type-stack')} />
                    <Tile icon="image" title={copy.photo} sub={target ? copy.photoSub : copy.needsEvent} onPress={moment('photo')} />
                </View>
                <View style={styles.grid}>
                    <Tile icon="film" title={copy.reel} sub={copy.reelSub} onPress={() => go(HAND_REEL_ROUTE)} />
                    <Tile icon="sparkles" title={i18n.replay.add.tile} sub={i18n.replay.add.tileSub} badge={i18n.replay.add.new} highlight onPress={() => go(tellRoute(target))} />
                </View>
                <View style={styles.grid}>
                    <Tile icon="notebook" title={copy.note} sub={target ? copy.noteSub : copy.needsEvent} onPress={moment('note')} short />
                </View>

                <Pressable onPress={() => go('/add-event')} accessibilityRole="button" style={({ pressed }) => [styles.newEvent, pressed && { opacity: 0.7 }]}>
                    <Icon name="plus" size={16} color={c.textSecondary} />
                    <Text style={[t.labelM, { color: c.textSecondary }]}>{copy.newEvent}</Text>
                </Pressable>
            </Animated.View>
        </View>
    );
}

/** `highlight`: the new thing, drawn in the accent (Figma 337:134's Tell a hand); `short`: a full-width row, icon beside the words. */
function Tile({ icon, title, sub, onPress, badge, highlight = false, short = false }: { icon: IconName; title: string; sub: string; onPress?: () => void; badge?: string; highlight?: boolean; short?: boolean }) {
    const { c, t } = useTheme();
    const disabled = !onPress;
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            style={({ pressed }) => [
                styles.tile, short && styles.tileShort, { backgroundColor: c.raised },
                highlight && { backgroundColor: c.accentSoft, borderWidth: 1.5, borderColor: c.accent },
                disabled && { opacity: 0.45 }, pressed && { opacity: 0.85 },
            ]}
        >
            <View style={[styles.tileIcon, { backgroundColor: highlight ? c.accent : c.accentSoft }]}>
                <Icon name={icon} size={20} color={highlight ? '#FFFFFF' : c.accentInk} />
            </View>
            {badge ? <View style={[styles.badge, { backgroundColor: c.accent }]}><Text style={[t.labelS, { color: '#FFFFFF', fontSize: 10 }]}>{badge}</Text></View> : null}
            <View style={{ gap: 2, flex: short ? 1 : undefined }}>
                <Text style={t.labelL}>{title}</Text>
                <Text style={[t.bodyS, { color: highlight ? c.accentInk : c.textTertiary }]} numberOfLines={highlight ? 2 : 1}>{sub}</Text>
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    sheet: {
        position: 'absolute', left: 0, right: 0, bottom: 0,
        borderTopLeftRadius: 34, borderTopRightRadius: 34,
        paddingTop: 10, paddingHorizontal: 16, gap: 10,
    },
    head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, paddingTop: 10, paddingBottom: 6 },
    close: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    scan: { height: 128, borderRadius: 24, overflow: 'hidden', justifyContent: 'center' },
    scanPhoto: { position: 'absolute', top: 0, bottom: 0, right: 0, width: '42%' },
    scanCopy: { padding: 18, gap: 14 },
    scanIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
    grid: { flexDirection: 'row', gap: 10 },
    tile: { flex: 1, height: 124, padding: 16, borderRadius: 22, justifyContent: 'space-between' },
    tileIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    tileShort: { height: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 14 },
    badge: { position: 'absolute', top: 16, right: 16, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
    newEvent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 12, paddingBottom: 4 },
});
