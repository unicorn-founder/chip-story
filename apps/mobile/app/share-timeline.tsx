// app/share-timeline.tsx
//
// Share from Live: what the event has collected so far, as files to post. The
// stack graph (the editor's chart poster, rendered to a story image), the
// event's photos and its hand reels start ticked; stack photos — the chip
// scans — are there to add one or several. Share sends the ticked files
// through the system sheet (components/timeline/share.ts). Each group runs
// newest first, as the timeline does.
//
//   /share-timeline?eventId=…

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { radius } from '@/constants/design';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { NavBar, StatePanel, formatNumber } from '@/components/cs/layout';
import { ChartPoster } from '@/components/editor/templates';
import { ASPECT, BASE_W, OUTPUT } from '@/components/editor/model';
import { loadEditorData, type EditorData } from '@/components/editor/data';
import { renderImage } from '@/components/editor/export';
import { draftsForEvent, reelSummary, reelTime } from '@/components/timeline/build';
import { downloadPhoto, exportedReel, reelFile, shareFiles } from '@/components/timeline/share';
import { fetchEvent, type EventWithSnapshots } from '@/services/events';
import { fetchMoments, type Moment } from '@/services/moments';
import { frameUri } from '@/lib/hand/video';
import { useHandDrafts, type HandDraft } from '@/lib/hand/store';

export default function ShareTimelineRoute() {
    return (
        <AppThemeProvider>
            <ShareTimeline />
        </AppThemeProvider>
    );
}

const POSTER_H = BASE_W * ASPECT.story;
const PREVIEW_W = 84;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function ShareTimeline() {
    const { eventId } = useLocalSearchParams<{ eventId: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const { c, t } = useTheme();
    const allDrafts = useHandDrafts();
    const poster = useRef<View>(null);
    const [event, setEvent] = useState<EventWithSnapshots | null>(null);
    const [data, setData] = useState<EditorData | null>(null);
    const [moments, setMoments] = useState<Moment[]>([]);
    const [edited, setEdited] = useState<Set<string>>(new Set());
    const [failed, setFailed] = useState(false);
    const [picked, setPicked] = useState<Set<string> | null>(null);
    const [sharing, setSharing] = useState(false);

    useEffect(() => {
        Promise.all([fetchEvent(eventId), loadEditorData({ eventId }), fetchMoments([eventId])])
            .then(([e, d, m]) => {
                if (!e) throw new Error('missing');
                setEvent(e);
                setData(d);
                setMoments(m);
            })
            .catch(() => setFailed(true));
    }, [eventId]);

    // Newest first, like the timeline.
    const reels = useMemo(() => (event ? draftsForEvent(allDrafts, event).sort((a, b) => reelTime(b) - reelTime(a)) : []), [allDrafts, event]);
    const photos = moments.filter((m) => m.kind === 'photo' && m.photo_url).reverse();
    const stacks = (event?.stack_snapshots ?? []).filter((s) => s.photo_url).reverse();
    const hasGraph = (data?.snapshots.length ?? 0) > 0;

    // Which reels have an edited export to send instead of the raw clip.
    useEffect(() => {
        void Promise.all(reels.map(async (d) => ((await exportedReel(d)) ? d.id : null)))
            .then((ids) => setEdited(new Set(ids.filter((x): x is string => !!x))));
    }, [reels]);

    // Graph, photos and reels start ticked; stack photos are opt-in.
    useEffect(() => {
        if (!event || !data || picked) return;
        setPicked(new Set([
            ...(hasGraph ? ['graph'] : []),
            ...photos.map((m) => `photo:${m.id}`),
            ...reels.map((d) => `reel:${d.id}`),
        ]));
    }, [event, data, picked, hasGraph, photos, reels]);

    const on = picked ?? new Set<string>();
    function toggle(key: string) {
        void Haptics.selectionAsync();
        setPicked((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    }
    function setMany(keys: string[], value: boolean) {
        void Haptics.selectionAsync();
        setPicked((prev) => {
            const next = new Set(prev);
            keys.forEach((k) => (value ? next.add(k) : next.delete(k)));
            return next;
        });
    }

    const pickedReels = reels.filter((d) => on.has(`reel:${d.id}`));
    const pickedPhotos = photos.filter((m) => on.has(`photo:${m.id}`));
    const pickedStacks = stacks.filter((s) => on.has(`stack:${s.id}`));
    const graphOn = hasGraph && on.has('graph');
    const count = (graphOn ? 1 : 0) + pickedReels.length + pickedPhotos.length + pickedStacks.length;
    const summary = [
        graphOn ? 'Stack graph' : null,
        pickedReels.length ? plural(pickedReels.length, 'reel') : null,
        pickedPhotos.length ? plural(pickedPhotos.length, 'photo') : null,
        pickedStacks.length ? plural(pickedStacks.length, 'stack photo') : null,
    ].filter(Boolean).join(' · ');

    async function share() {
        if (!event || count === 0) return;
        setSharing(true);
        try {
            const files: (string | null)[] = [];
            if (graphOn && poster.current) files.push((await renderImage(poster.current, OUTPUT.story)).uri);
            for (const d of pickedReels) files.push(await reelFile(d));
            for (const m of pickedPhotos) files.push(await downloadPhoto(m.photo_url!, m.id));
            for (const s of pickedStacks) files.push(await downloadPhoto(s.photo_url!, s.id));
            await shareFiles(files.filter((f): f is string => !!f).map((f) => (f.startsWith('file://') ? f : `file://${f}`)), event.name);
        } catch (e) {
            Alert.alert('Could not share', e instanceof Error ? e.message : 'Please try again.');
        } finally {
            setSharing(false);
        }
    }

    const tile = (width - 40 - 12) / 3;
    const nothing = event && data && !hasGraph && reels.length === 0 && photos.length === 0 && stacks.length === 0;

    return (
        <View style={[styles.fill, { backgroundColor: c.canvas }]}>
            {/* The graph at full story size, under the screen, for renderImage to capture. */}
            {data && hasGraph ? (
                <View ref={poster} collapsable={false} style={styles.poster}>
                    <ChartPoster data={data} theme="ink" height={POSTER_H} />
                </View>
            ) : null}
            <View style={[StyleSheet.absoluteFill, { backgroundColor: c.canvas, paddingTop: 8 }]}>
                <NavBar title="Share" subtitle={event?.name} onBack={() => router.back()} backIcon="close" />
                {failed ? (
                    <View style={styles.centered}><StatePanel kind="error" title="Could not load the event" body="Please try again." /></View>
                ) : !event || !data ? (
                    <View style={styles.centered}><ActivityIndicator color={c.accentInk} /></View>
                ) : nothing ? (
                    <View style={styles.centered}>
                        <StatePanel title="Nothing to share yet" body="Stacks, photos and hand reels from this event show up here." />
                    </View>
                ) : (
                    <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
                        {hasGraph ? (
                            <Pressable
                                onPress={() => toggle('graph')}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: graphOn }}
                                style={[styles.graph, { backgroundColor: c.surface, borderColor: graphOn ? c.accent : c.borderSubtle }]}
                            >
                                <View style={styles.preview}>
                                    <View style={{ width: BASE_W, height: POSTER_H, transform: [{ scale: PREVIEW_W / BASE_W }] }}>
                                        <ChartPoster data={data} theme="ink" height={POSTER_H} />
                                    </View>
                                </View>
                                <View style={{ flex: 1, gap: 4 }}>
                                    <Text style={t.labelL}>Stack graph</Text>
                                    <Text style={[t.bodyS, { color: c.textSecondary }]}>
                                        {graphLine(data)}
                                    </Text>
                                    <Text style={[t.caption, { color: c.textTertiary }]}>Story image, 9:16</Text>
                                </View>
                                <Tick on={graphOn} />
                            </Pressable>
                        ) : null}

                        {reels.length > 0 ? (
                            <Section title="Hand reels" keys={reels.map((d) => `reel:${d.id}`)} on={on} setMany={setMany}>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginHorizontal: -20 }}>
                                    <View style={{ width: 12 }} />
                                    {reels.map((d) => (
                                        <ReelTile key={d.id} d={d} edited={edited.has(d.id)} on={on.has(`reel:${d.id}`)} onPress={() => toggle(`reel:${d.id}`)} />
                                    ))}
                                    <View style={{ width: 12 }} />
                                </ScrollView>
                            </Section>
                        ) : null}

                        {photos.length > 0 ? (
                            <Section title="Photos" keys={photos.map((m) => `photo:${m.id}`)} on={on} setMany={setMany}>
                                <View style={styles.grid}>
                                    {photos.map((m) => (
                                        <PhotoTile key={m.id} uri={m.photo_url!} size={tile} on={on.has(`photo:${m.id}`)} onPress={() => toggle(`photo:${m.id}`)} />
                                    ))}
                                </View>
                            </Section>
                        ) : null}

                        {stacks.length > 0 ? (
                            <Section title="Stack photos" keys={stacks.map((s) => `stack:${s.id}`)} on={on} setMany={setMany}>
                                <View style={styles.grid}>
                                    {stacks.map((s) => (
                                        <PhotoTile
                                            key={s.id}
                                            uri={s.photo_url!}
                                            size={tile}
                                            label={formatNumber(s.total_value)}
                                            on={on.has(`stack:${s.id}`)}
                                            onPress={() => toggle(`stack:${s.id}`)}
                                        />
                                    ))}
                                </View>
                            </Section>
                        ) : null}
                    </ScrollView>
                )}
                <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16), borderTopColor: c.borderSubtle }]}>
                    {count > 0 ? <Text style={[t.caption, { color: c.textTertiary, textAlign: 'center' }]}>{summary}</Text> : null}
                    <Button
                        label={count ? `Share ${plural(count, 'item')}` : 'Pick something to share'}
                        icon="share"
                        onPress={() => void share()}
                        loading={sharing}
                        disabled={count === 0}
                    />
                </View>
            </View>
        </View>
    );
}

function graphLine(data: EditorData): string {
    const first = data.event.starting_stack ?? data.snapshots[0]?.total_value;
    const last = data.snapshots[data.snapshots.length - 1]?.total_value;
    const range = first != null && last != null ? `${formatNumber(first)} → ${formatNumber(last)}` : null;
    return [range, plural(data.snapshots.length, 'update')].filter(Boolean).join(' · ');
}

/** A heading with All / None for its tiles. */
function Section({ title, keys, on, setMany, children }: {
    title: string; keys: string[]; on: Set<string>; setMany: (keys: string[], value: boolean) => void; children: React.ReactNode;
}) {
    const { c, t } = useTheme();
    const all = keys.every((k) => on.has(k));
    return (
        <View style={{ gap: 10 }}>
            <View style={styles.sectionHead}>
                <Text style={[t.overline, { color: c.textTertiary }]}>{`${title} · ${keys.length}`}</Text>
                <Pressable onPress={() => setMany(keys, !all)} hitSlop={8} accessibilityRole="button">
                    <Text style={[t.labelM, { color: c.accentInk }]}>{all ? 'None' : 'All'}</Text>
                </Pressable>
            </View>
            {children}
        </View>
    );
}

function Tick({ on, floating = false }: { on: boolean; floating?: boolean }) {
    const { c } = useTheme();
    return (
        <View
            style={[
                styles.tick,
                floating && styles.tickFloating,
                on ? { backgroundColor: c.accent, borderColor: c.accent } : { borderColor: floating ? '#FFFFFF' : c.borderStrong, backgroundColor: floating ? 'rgba(0,0,0,0.25)' : 'transparent' },
            ]}
        >
            {on ? <Icon name="check" size={14} color={c.onAccent} /> : null}
        </View>
    );
}

function PhotoTile({ uri, size, label, on, onPress }: { uri: string; size: number; label?: string; on: boolean; onPress: () => void }) {
    const { c, t } = useTheme();
    return (
        <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={{ width: size, height: size }}>
            <Image source={{ uri }} style={[styles.tileImage, { backgroundColor: c.raised, opacity: on ? 1 : 0.55 }, on && { borderColor: c.accent, borderWidth: 2.5 }]} contentFit="cover" transition={150} />
            {label ? (
                <View style={styles.tileLabel}><Text style={[t.numS, { color: '#FFFFFF' }]}>{label}</Text></View>
            ) : null}
            <Tick on={on} floating />
        </Pressable>
    );
}

function ReelTile({ d, edited, on, onPress }: { d: HandDraft; edited: boolean; on: boolean; onPress: () => void }) {
    const { c, t } = useTheme();
    const r = reelSummary(d);
    const thumb = d.frames ? frameUri(d.frames.dir, Math.floor(d.frames.count / 2)) : d.clip.thumbUri;
    return (
        <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={{ width: 112, gap: 6 }}>
            <View style={[styles.reelThumb, { backgroundColor: c.raised, opacity: on ? 1 : 0.55 }, on && { borderColor: c.accent, borderWidth: 2.5 }]}>
                {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                <View style={styles.play}><Icon name="play" size={14} color="#FFFFFF" /></View>
            </View>
            <Tick on={on} floating />
            <Text style={t.labelS} numberOfLines={1}>{r.title}</Text>
            <Text style={[t.caption, { color: c.textTertiary }]}>{edited ? 'Edited reel' : 'Original clip'}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    poster: { position: 'absolute', top: 0, left: 0, width: BASE_W, height: POSTER_H },
    body: { gap: 26, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
    graph: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: radius.lg, borderWidth: 1.5 },
    preview: { width: PREVIEW_W, height: PREVIEW_W * ASPECT.story, borderRadius: 10, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
    sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    tileImage: { width: '100%', height: '100%', borderRadius: 12 },
    tileLabel: { position: 'absolute', left: 6, bottom: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.55)' },
    tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
    tickFloating: { position: 'absolute', top: 6, right: 6 },
    reelThumb: { width: 112, height: 199, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
    play: {
        width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', paddingLeft: 2,
        backgroundColor: 'rgba(0,0,0,0.45)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)',
    },
    footer: { gap: 8, paddingTop: 12, paddingHorizontal: 20, borderTopWidth: StyleSheet.hairlineWidth },
});
