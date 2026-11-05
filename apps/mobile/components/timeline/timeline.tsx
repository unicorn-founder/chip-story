// components/timeline/timeline.tsx
//
// An event's timeline (Figma "v2 · Components / Timeline"): a thin rail with a
// node per entry, newest first. Stacks are a line of numbers, photos run full
// width, hand reels are a card with the clip, the hands and the equity, notes a
// quote. Blinds going up, the start and the finish are small marks on the rail.
// Entries come from components/timeline/build.ts; the screen decides what a
// tap does.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { abbreviate, formatNumber } from '@/components/cs/layout';
import { PlayingCard } from '@/components/hand/playing-card';
import { frameUri } from '@/lib/hand/video';
import type { HandDraft } from '@/lib/hand/store';
import type { Snapshot, EventRow } from '@/services/events';
import { money, netResult, ordinal } from '@/services/events';
import type { Moment } from '@/services/moments';
import { reelSummary, type TimelineEntry } from '@/components/timeline/build';

const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const dayOf = (at: number) => new Date(at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export interface TimelineHandlers {
    onStack: (snap: Snapshot) => void;
    onReel: (d: HandDraft) => void;
    onReelLongPress?: (d: HandDraft) => void;
    onMomentLongPress?: (m: Moment) => void;
}

export function Timeline({ entries, event, empty, ...handlers }: TimelineHandlers & {
    entries: TimelineEntry[];
    event: EventRow;
    empty?: string;
}) {
    const { c, t } = useTheme();
    if (entries.length === 0 || (entries.length === 1 && entries[0].kind === 'start' && empty)) {
        return <Text style={[t.bodyM, { color: c.textTertiary }]}>{empty ?? 'Nothing here yet.'}</Text>;
    }
    const multiDay = new Set(entries.map((e) => new Date(e.at).toDateString())).size > 1;
    return (
        <View>
            {entries.map((e, i) => {
                const prev = entries[i - 1];
                const newDay = multiDay && (!prev || new Date(prev.at).toDateString() !== new Date(e.at).toDateString());
                return (
                    <React.Fragment key={e.id}>
                        {newDay ? <Text style={[t.caption, styles.day, { color: c.textTertiary }]}>{dayOf(e.at)}</Text> : null}
                        <Row entry={e} event={event} last={i === entries.length - 1} handlers={handlers} />
                    </React.Fragment>
                );
            })}
        </View>
    );
}

function Row({ entry: e, event, last, handlers }: { entry: TimelineEntry; event: EventRow; last: boolean; handlers: TimelineHandlers }) {
    const { c } = useTheme();
    const small = e.kind === 'blinds' || e.kind === 'start';
    const node = {
        stack: c.accent, reel: c.accent, photo: c.textSecondary, note: c.amber, blinds: null, start: null,
        finish: event.result === 'busted' ? c.negative : c.positive,
    }[e.kind];
    return (
        <View style={styles.row}>
            <View style={[styles.rail, { paddingTop: small ? 5 : 4 }]}>
                <View
                    style={[
                        small ? styles.nodeSmall : styles.node,
                        node ? { backgroundColor: node, borderColor: c.canvas } : { borderColor: c.textTertiary, borderWidth: 1.5 },
                    ]}
                />
                {!last ? <View style={[styles.line, { backgroundColor: c.borderSubtle }]} /> : null}
            </View>
            <View style={[styles.body, { paddingBottom: last ? 4 : small ? 20 : 26 }]}>
                <Entry e={e} event={event} handlers={handlers} />
            </View>
        </View>
    );
}

function Meta({ at, label }: { at: number; label: string }) {
    const { c, t } = useTheme();
    return <Text style={[t.caption, { color: c.textTertiary }]}>{`${timeOf(at)}  ·  ${label}`}</Text>;
}

function Entry({ e, event, handlers }: { e: TimelineEntry; event: EventRow; handlers: TimelineHandlers }) {
    const { c, t } = useTheme();
    switch (e.kind) {
        case 'stack': {
            const s = e.snap;
            const busted = s.total_value === 0;
            return (
                <Pressable onPress={() => handlers.onStack(s)} style={({ pressed }) => [{ gap: 8 }, pressed && { opacity: 0.7 }]}>
                    <Meta at={e.at} label={busted ? 'Busted' : s.source === 'typed' ? 'Stack typed' : 'Stack scanned'} />
                    <View style={styles.stackRow}>
                        {busted ? <Text style={t.titleM}>Out of chips</Text> : <Text style={t.numL}>{formatNumber(s.total_value)}</Text>}
                        {e.delta ? (
                            <Text style={[t.numS, { color: e.delta > 0 ? c.positive : c.negative }]}>
                                {e.delta > 0 ? '+' : '−'}{formatNumber(Math.abs(e.delta))}
                            </Text>
                        ) : null}
                        <View style={{ flex: 1 }} />
                        {s.big_blind && !busted ? <Text style={[t.numS, { color: c.textTertiary }]}>{(s.total_value / s.big_blind).toFixed(1)} BB</Text> : null}
                        {s.photo_url ? <Image source={{ uri: s.photo_url }} style={[styles.scanThumb, { backgroundColor: c.raised }]} contentFit="cover" /> : null}
                    </View>
                    {s.notes ? <Text style={[t.bodyS, { color: c.textSecondary }]}>{s.notes}</Text> : null}
                </Pressable>
            );
        }
        case 'blinds':
            return <Small at={e.at} text={`Blinds up to ${abbreviate(e.bigBlind / 2)} / ${abbreviate(e.bigBlind)}`} />;
        case 'start':
            return <Small at={e.at} text={e.stack ? `Started with ${formatNumber(e.stack)}` : 'Started'} />;
        case 'finish': {
            const net = netResult(event);
            const place = event.finish_place ? `${ordinal(event.finish_place)}${event.field_size ? ` of ${formatNumber(event.field_size)}` : ''}` : null;
            const word = event.result === 'busted' ? 'Busted' : event.result === 'won' ? 'Won' : 'Cashed';
            return (
                <View style={{ gap: 8 }}>
                    <Meta at={e.at} label="Finished" />
                    <View style={styles.stackRow}>
                        <Text style={t.titleM}>{place ? `${word} · ${place}` : word}</Text>
                        <View style={{ flex: 1 }} />
                        {net != null ? <Text style={[t.numL, { color: net >= 0 ? c.positive : c.negative }]}>{money(net, event.currency, true)}</Text> : null}
                    </View>
                </View>
            );
        }
        case 'photo':
            return (
                <Pressable onLongPress={() => handlers.onMomentLongPress?.(e.moment)} style={{ gap: 10 }}>
                    <Meta at={e.at} label="Photo" />
                    <Image source={{ uri: e.moment.photo_url ?? undefined }} style={[styles.photo, { backgroundColor: c.raised }]} contentFit="cover" transition={150} />
                    {e.moment.body ? <Text style={[t.bodyM, { color: c.textSecondary }]}>{e.moment.body}</Text> : null}
                </Pressable>
            );
        case 'note':
            return (
                <Pressable onLongPress={() => handlers.onMomentLongPress?.(e.moment)} style={{ gap: 10 }}>
                    <Meta at={e.at} label="Note" />
                    <View style={styles.quote}>
                        <View style={[styles.quoteBar, { backgroundColor: c.amber }]} />
                        <Text style={[t.bodyM, { flex: 1 }]}>{e.moment.body}</Text>
                    </View>
                </Pressable>
            );
        case 'reel':
            return (
                <View style={{ gap: 10 }}>
                    <Meta at={e.at} label="Hand reel" />
                    <ReelCard d={e.draft} onPress={() => handlers.onReel(e.draft)} onLongPress={() => handlers.onReelLongPress?.(e.draft)} />
                </View>
            );
    }
}

function Small({ at, text }: { at: number; text: string }) {
    const { c, t } = useTheme();
    return (
        <View style={styles.small}>
            <Text style={[t.caption, { color: c.textTertiary }]}>{timeOf(at)}</Text>
            <Text style={[t.caption, { color: c.textSecondary }]}>{text}</Text>
        </View>
    );
}

function ReelCard({ d, onPress, onLongPress }: { d: HandDraft; onPress: () => void; onLongPress: () => void }) {
    const { c, t } = useTheme();
    const r = reelSummary(d);
    const thumb = d.frames ? frameUri(d.frames.dir, Math.floor(d.frames.count / 2)) : d.clip.thumbUri;
    const secs = Math.round(d.clip.duration);
    const outcome = r.reading ? 'Reading the cards…' : r.failed ? 'Couldn’t read it' : r.outcome === 'won' ? 'Won the pot' : r.outcome === 'lost' ? 'Lost the pot' : r.outcome === 'split' ? 'Split pot' : null;
    const outcomeColor = r.outcome === 'won' ? c.positive : r.outcome === 'lost' ? c.negative : c.textTertiary;
    return (
        <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [styles.reel, { backgroundColor: c.surface }, pressed && { opacity: 0.85 }]}>
            <View style={[styles.reelThumb, { backgroundColor: c.raised }]}>
                {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                <View style={styles.play}><Icon name="play" size={14} color="#FFFFFF" /></View>
                <View style={styles.duration}><Text style={styles.durationText}>{`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`}</Text></View>
            </View>
            <View style={styles.reelText}>
                {r.me ? (
                    <View style={styles.hands}>
                        <PlayingCard code={r.me[0]} size="s" />
                        <PlayingCard code={r.me[1]} size="s" />
                        {r.them ? (
                            <>
                                <Text style={[t.caption, { color: c.textTertiary, marginHorizontal: 2 }]}>vs</Text>
                                <PlayingCard code={r.them[0]} size="s" />
                                <PlayingCard code={r.them[1]} size="s" />
                            </>
                        ) : null}
                    </View>
                ) : null}
                <View style={{ gap: 2 }}>
                    <Text style={t.labelL} numberOfLines={2}>{r.title}</Text>
                    {outcome ? <Text style={[t.labelS, { color: outcomeColor }]}>{outcome}</Text> : null}
                </View>
                {r.equity ? (
                    <View style={{ gap: 6, marginTop: 'auto' }}>
                        <View style={styles.bar}>
                            <View style={{ flex: Math.max(r.equity[0], 1), backgroundColor: c.accent, borderRadius: 3 }} />
                            <View style={{ flex: Math.max(r.equity[1], 1), backgroundColor: c.raised, borderRadius: 3 }} />
                        </View>
                        <View style={styles.eqLabels}>
                            <Text style={[t.numS, { color: c.accentInk }]}>{`You ${r.equity[0]}%`}</Text>
                            <Text style={[t.numS, { color: c.textTertiary }]}>{`${r.equity[1]}%`}</Text>
                        </View>
                    </View>
                ) : null}
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    day: { paddingBottom: 12, paddingLeft: 26 },
    row: { flexDirection: 'row', gap: 12 },
    rail: { width: 12, alignItems: 'center' },
    node: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, marginTop: -2 },
    nodeSmall: { width: 8, height: 8, borderRadius: 4 },
    line: { flex: 1, width: 1.5, marginTop: 6 },
    body: { flex: 1, minWidth: 0 },
    stackRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    scanThumb: { width: 36, height: 36, borderRadius: 9 },
    small: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    photo: { width: '100%', aspectRatio: 16 / 10, borderRadius: 20 },
    quote: { flexDirection: 'row', gap: 12 },
    quoteBar: { width: 3, borderRadius: 2 },
    reel: { flexDirection: 'row', gap: 14, padding: 8, borderRadius: 22 },
    reelThumb: { width: 96, height: 170, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
    play: {
        width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingLeft: 2,
        backgroundColor: 'rgba(0,0,0,0.45)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)',
    },
    duration: { position: 'absolute', left: 8, bottom: 8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.55)' },
    durationText: { color: '#FFFFFF', fontFamily: 'GeistMono_400Regular', fontSize: 11 },
    reelText: { flex: 1, paddingVertical: 6, gap: 12 },
    hands: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    bar: { flexDirection: 'row', height: 6, gap: 2 },
    eqLabels: { flexDirection: 'row', justifyContent: 'space-between' },
});
