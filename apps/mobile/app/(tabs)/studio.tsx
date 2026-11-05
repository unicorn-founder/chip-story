// app/(tabs)/studio.tsx
//
// Studio (Figma "v2 · Studio — templates & drafts"): everything you post.
// Hand reel drafts come first, to pick one up again; then templates, which
// fill themselves from your latest event and open the editor
// (app/editor.tsx) on the story, the stack chart poster or the recap collage; the hand
// reel opens its own flow (app/hand/).

import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Badge } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { Card, SectionLabel, formatNumber } from '@/components/cs/layout';
import { TAB_BAR_CLEARANCE } from '@/components/ui/custom-tab-bar';
import { fetchEventsWithSnapshots, latestSnapshot, type EventWithSnapshots } from '@/services/events';
import { HAND_REEL_ROUTE } from '@/lib/hand/routes';
import { HandDraftsRow } from '@/components/hand/drafts-row';

const RESULT_WORD = { busted: 'bust', cashed: 'cash', won: 'win' } as const;

export default function StudioScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [events, setEvents] = useState<EventWithSnapshots[] | null>(null);

    useFocusEffect(useCallback(() => {
        fetchEventsWithSnapshots().then(setEvents).catch(() => setEvents([]));
    }, []));

    if (!events) return <View style={[s.container, s.centered]}><ActivityIndicator color={c.accentInk} /></View>;

    // The most recent event with at least one stack drives every template.
    const source = [...events]
        .filter((e) => e.stack_snapshots.length > 0)
        .sort((a, b) => new Date(latestSnapshot(b)!.created_at).getTime() - new Date(latestSnapshot(a)!.created_at).getTime())[0];
    const last = source ? latestSnapshot(source) : null;
    const withPhotos = events.flatMap((e) => e.stack_snapshots.filter((x) => x.photo_url).map((x) => ({ e, x })))
        .sort((a, b) => new Date(b.x.created_at).getTime() - new Date(a.x.created_at).getTime())
        .slice(0, 6);

    const openStory = (snapshotId: string) => router.push({ pathname: '/editor', params: { snapshotId } });

    const finished = !!source?.result;
    const openRecap = () => source && router.push({ pathname: '/editor', params: { eventId: source.id, template: 'recap' } });

    return (
        <ScrollView style={s.container} contentContainerStyle={[s.content, { paddingTop: insets.top, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]} showsVerticalScrollIndicator={false}>
            <View style={s.title}><Text style={t.displayL}>Studio</Text></View>
            <HandDraftsRow />

            {!source || !last ? (
                // First run (Figma "v2 · Studio — first run"): the templates, each saying what it needs.
                <>
                    <View style={{ gap: 8 }}>
                        <Text style={t.titleL}>Turn tonight into a post</Text>
                        <Text style={[t.bodyM, { color: c.textSecondary }]}>
                            Templates fill themselves from your events: stack, chart, result, hands. Pick one and tweak it in the editor.
                        </Text>
                    </View>
                    <View style={s.templates}>
                        <Template icon="image" title="Stack story" sub="Your latest scan with the numbers on it" onPress={() => router.push('/capture')} />
                        <Template icon="zap" title="Hand reel" sub="A filmed hand with cards, action and equity" badge="New" onPress={() => router.push(HAND_REEL_ROUTE)} />
                        <Template icon="trophy" title="Recap" sub="Cashed, busted or won, with your photos" onPress={() => router.push('/add-event')} />
                    </View>
                </>
            ) : (
                <>
                    {/* A finished event suggests its recap; "your 0 stack" after a bust is no story. */}
                    <Card style={s.suggest} onPress={finished ? openRecap : () => openStory(last.id)}>
                        {last.photo_url ? <Image source={{ uri: last.photo_url }} style={s.suggestThumb} /> : (
                            <View style={[s.suggestThumb, { backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }]}>
                                <Icon name="chart-line" size={24} color={c.accentInk} />
                            </View>
                        )}
                        <View style={{ flex: 1, gap: 6 }}>
                            <Text style={[t.overline, { color: c.accentInk }]}>From {source.name}</Text>
                            <Text style={t.titleM}>{finished ? `Your ${RESULT_WORD[source.result!]} is ready as a recap` : `Your ${formatNumber(last.total_value)} stack is ready as a story`}</Text>
                            <Text style={[t.labelS, { color: c.textSecondary }]}>Open in the editor →</Text>
                        </View>
                    </Card>

                    <SectionLabel label="Start from" />
                    <View style={s.templates}>
                        <Template icon="image" title="Stack story" sub="Your latest stack with the numbers on it" onPress={() => openStory(last.id)} />
                        <Template icon="trending-up" title="Stack chart" sub={`${source.name} as a poster`} onPress={() => router.push({ pathname: '/editor', params: { eventId: source.id, template: 'chart' } })} />
                        <Template icon="trophy" title="Recap" sub="Your run and result, as a collage" onPress={openRecap} />
                        <Template icon="zap" title="Hand reel" sub="Any hand you filmed, with cards, action and equity" badge="New" onPress={() => router.push(HAND_REEL_ROUTE)} />
                    </View>

                    {withPhotos.length > 0 ? (
                        <>
                            <SectionLabel label="Recent stacks" />
                            <View style={s.grid}>
                                {withPhotos.map(({ e, x }) => (
                                    <Pressable key={x.id} style={s.tile} onPress={() => openStory(x.id)} accessibilityLabel={`Story from ${e.name}`}>
                                        <Image source={{ uri: x.photo_url! }} style={StyleSheet.absoluteFill} />
                                        <View style={[s.tileLabel, { backgroundColor: c.glass }]}>
                                            <Text style={[t.numS, { color: c.text }]} numberOfLines={1}>{formatNumber(x.total_value)}</Text>
                                        </View>
                                    </Pressable>
                                ))}
                            </View>
                        </>
                    ) : null}
                </>
            )}
        </ScrollView>
    );
}

function Template({ icon, title, sub, onPress, badge }: { icon: IconName; title: string; sub: string; onPress?: () => void; badge?: string }) {
    const { c, t } = useTheme();
    return (
        <Card onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, opacity: onPress ? 1 : 0.6 }}>
            <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={icon} size={22} color={c.accentInk} />
            </View>
            <View style={{ flex: 1, gap: 3 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={t.titleM}>{title}</Text>
                    {badge ? <Badge label={badge} tone="neutral" /> : null}
                </View>
                <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={2}>{sub}</Text>
            </View>
            {onPress ? <Icon name="chevron-right" size={18} color={c.textTertiary} /> : null}
        </Card>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    centered: { alignItems: 'center', justifyContent: 'center' },
    content: { paddingHorizontal: 20, gap: 16 },
    title: { paddingTop: 10, minHeight: 64, justifyContent: 'center' },
    suggest: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderColor: c.accentInk, borderWidth: 1.5, borderRadius: radius.xl },
    suggestThumb: { width: 64, height: 96, borderRadius: 12 },
    templates: { gap: 10 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tile: { width: '31.8%', aspectRatio: 9 / 14, borderRadius: radius.md, overflow: 'hidden', backgroundColor: c.raised, justifyContent: 'flex-end' },
    tileLabel: { margin: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.xs, alignSelf: 'flex-start' },
});
