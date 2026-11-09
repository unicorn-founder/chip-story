// app/hand/pick.tsx
//
// Hand reel — pick the clip (Figma 62:1216): record the hand now, or pick one
// of the recent videos from the photo library. "Use this clip" starts the read
// in the background and moves on to the reading screen.

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { NavBar, SectionLabel, StatePanel } from '@/components/cs/layout';
import { fetchEventsWithSnapshots, pickLiveEvent } from '@/services/events';
import { HAND_ROUTES } from '@/lib/hand/routes';
import { startHand } from '@/lib/hand/read';
import { clock } from '@/lib/hand/timeline';

/** Longer clips read at a lower frame rate; past this, trimming to the hand is better. */
const MAX_CLIP_SECONDS = 180;
const PAGE = 60;
const GAP = 6;

export default function HandPickRoute() {
    return (
        <AppThemeProvider>
            <HandPick />
        </AppThemeProvider>
    );
}

function HandPick() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [access, setAccess] = useState<'asking' | 'granted' | 'denied'>('asking');
    const [assets, setAssets] = useState<MediaLibrary.Asset[]>([]);
    const [cursor, setCursor] = useState<{ after?: string; more: boolean }>({ more: true });
    const [loading, setLoading] = useState(false);
    const [selected, setSelected] = useState<MediaLibrary.Asset | null>(null);
    const [busy, setBusy] = useState(false);
    const [eventName, setEventName] = useState<string | null>(null);
    const tile = Math.floor((width - 40 - GAP * 2) / 3);

    useEffect(() => {
        fetchEventsWithSnapshots().then((e) => setEventName(pickLiveEvent(e)?.name ?? null)).catch(() => {});
    }, []);

    const load = useCallback(async (after?: string) => {
        setLoading(true);
        try {
            const page = await MediaLibrary.getAssetsAsync({
                mediaType: MediaLibrary.MediaType.video,
                sortBy: [[MediaLibrary.SortBy.creationTime, false]],
                first: PAGE,
                after,
            });
            setAssets((prev) => (after ? [...prev, ...page.assets] : page.assets));
            setCursor({ after: page.endCursor, more: page.hasNextPage });
        } catch {
            setCursor({ more: false });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        MediaLibrary.requestPermissionsAsync().then((p) => {
            const ok = p.granted || p.accessPrivileges === 'limited';
            setAccess(ok ? 'granted' : 'denied');
            if (ok) void load();
        }).catch(() => setAccess('denied'));
    }, [load]);

    async function use() {
        if (!selected) return;
        if (selected.duration > MAX_CLIP_SECONDS) {
            Alert.alert('That clip is long', `Trim it to the hand in Photos first — up to ${MAX_CLIP_SECONDS / 60} minutes reads well.`);
            return;
        }
        setBusy(true);
        try {
            // Downloads from iCloud when the original is not on the phone.
            const info = await MediaLibrary.getAssetInfoAsync(selected, { shouldDownloadFromNetwork: true });
            // iOS appends a `#…` asset token to localUri; the file itself is the part before it.
            const uri = (info.localUri ?? (selected.uri.startsWith('file://') ? selected.uri : null))?.replace(/#.*$/, '') ?? null;
            if (!uri) throw new Error('This video is not on the phone yet. Open it in Photos once, then try again.');
            startHand({ uri, duration: selected.duration, thumbUri: selected.uri, createdAt: selected.creationTime });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            router.replace(HAND_ROUTES.reading);
        } catch (e) {
            Alert.alert('Could not open the video', e instanceof Error ? e.message : 'Please try another clip.');
            setBusy(false);
        }
    }

    const header = (
        <View style={{ gap: 16, paddingBottom: 12 }}>
            <View style={{ gap: 8 }}>
                <Text style={t.displayM}>Which hand?</Text>
                <Text style={[t.bodyM, { color: c.textSecondary }]}>
                    Any hand that reaches a showdown: an all-in runout, or a hand bet street by street and turned over at the end. Faces don’t need to be in it.
                </Text>
            </View>
            <Pressable onPress={() => router.push(HAND_ROUTES.record)} style={({ pressed }) => [s.record, pressed && { opacity: 0.85 }]} accessibilityRole="button">
                <View style={s.recordTile}><Icon name="camera" size={24} color={c.onAccent} /></View>
                <View style={{ flex: 1, gap: 3 }}>
                    <Text style={t.titleM}>Record it now</Text>
                    <Text style={[t.bodyS, { color: c.textSecondary }]}>Hold steady over the table, about 30 seconds</Text>
                </View>
            </Pressable>
            <SectionLabel label="Recent videos" />
        </View>
    );

    return (
        <View style={[s.container, { paddingTop: insets.top + 4 }]}>
            <NavBar title="Hand reel" subtitle={eventName ?? undefined} onBack={() => router.back()} backIcon="close" />
            {access === 'denied' ? (
                <View style={{ flex: 1 }}>
                    <View style={{ paddingHorizontal: 20 }}>{header}</View>
                    <StatePanel
                        title="Allow your videos"
                        body="Poker Creator needs to see your videos to read a hand. Only the clip you pick is uploaded, privately to your account."
                        actionLabel="Open Settings"
                        onAction={() => void Linking.openSettings()}
                        illustration={<Icon name="film" size={40} color={c.accentInk} />}
                        style={{ marginTop: 24 }}
                    />
                </View>
            ) : (
                <FlatList
                    data={assets}
                    keyExtractor={(a) => a.id}
                    numColumns={3}
                    columnWrapperStyle={{ gap: GAP }}
                    contentContainerStyle={{ paddingHorizontal: 20, gap: GAP, paddingBottom: insets.bottom + 110 }}
                    ListHeaderComponent={header}
                    ListEmptyComponent={access === 'asking' || loading ? <ActivityIndicator color={c.accentInk} style={{ marginTop: 24 }} /> : (
                        <Text style={[t.bodyM, { color: c.textTertiary, textAlign: 'center', marginTop: 24 }]}>No videos yet. Record the hand instead.</Text>
                    )}
                    onEndReached={() => { if (cursor.more && !loading) void load(cursor.after); }}
                    onEndReachedThreshold={0.6}
                    renderItem={({ item }) => {
                        const on = selected?.id === item.id;
                        return (
                            <Pressable
                                onPress={() => { void Haptics.selectionAsync(); setSelected(on ? null : item); }}
                                accessibilityRole="button"
                                accessibilityState={{ selected: on }}
                                accessibilityLabel={`Video, ${clock(item.duration)}`}
                                style={[s.tile, { width: tile, height: Math.round(tile * 1.24) }, on && { borderColor: c.accent, borderWidth: 2.5 }]}
                            >
                                <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={item.id} />
                                {on ? <View style={s.check}><Icon name="check" size={14} color={c.onAccent} /></View> : null}
                                <View style={s.duration}><Text style={[t.numS, { color: '#FFFFFF', fontSize: 11 }]}>{clock(item.duration)}</Text></View>
                            </Pressable>
                        );
                    }}
                />
            )}
            <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
                <Button
                    label={selected ? `Use this clip · ${clock(selected.duration)}` : 'Pick a clip'}
                    onPress={use}
                    disabled={!selected}
                    loading={busy}
                />
            </View>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    record: {
        flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14,
        borderRadius: radius.lg, borderWidth: 1.5, borderColor: c.accent, backgroundColor: c.surface,
    },
    recordTile: { width: 52, height: 52, borderRadius: 14, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
    tile: { borderRadius: radius.md, overflow: 'hidden', backgroundColor: c.raised, borderWidth: 1, borderColor: c.borderSubtle },
    check: {
        position: 'absolute', top: 6, left: 6, width: 22, height: 22, borderRadius: 11,
        backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center',
    },
    duration: { position: 'absolute', right: 6, bottom: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.xs, backgroundColor: 'rgba(0,0,0,0.55)' },
    footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, backgroundColor: c.canvas },
});
