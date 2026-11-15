// app/hand/review.tsx
//
// Hand reel — check the read: the clip, played here rather than in Photos, with
// what the read went by. Each moment it found (each hand turned face up, the
// flop, the turn, the river) with the frame it read the cards from and the
// cards it read there, the unsure ones ringed; what the reader noted about the
// clip, with the frames it names; and every frame it looked at. A moment, a
// named frame or any frame in the strip jumps the clip there, and the clip
// stays in view at the top. The notes are the reader's own, in English.
// Reached from the reading screen's "Watch the clip".

import React, { useMemo } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { font, radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge } from '@/components/cs/controls';
import { Card, NavBar, SectionLabel, StatePanel } from '@/components/cs/layout';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { HAND_ROUTES } from '@/lib/hand/routes';
import type { CardCode } from '@/lib/hand/equity';
import { useHandDraft, type HandDraft, type RunoutResult } from '@/lib/hand/store';
import { clock } from '@/lib/hand/timeline';
import { frameUri } from '@/lib/hand/video';
import { lang, t as tr } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';
import { playerName } from '@/lib/i18n/hand/names';

const copy = tr.hand.review;
const THUMB = { w: 54, h: 96 };
const STRIP = { w: 46, h: 82, gap: 6 };

type At = { frame: number; t: number };

interface Moment {
    key: string;
    title: string;
    /** Where the read saw it; null when it never did. */
    at: At | null;
    cards: (CardCode | null)[];
    sure: boolean[];
}

/** Each hand turned face up and each street, in the order the clip shows them; what was never seen last. */
function momentsOf(d: HandDraft, r: RunoutResult): Moment[] {
    const me = d.players[0];
    const name = (i: number) => {
        const p = d.players[i];
        if (i === 0) return me?.me ? tr.hand.me : playerName(p?.name ?? '');
        return d.players.length > 2 || !me?.me ? playerName(p?.name ?? '') : tr.hand.opponent;
    };
    // A street already on the table when the clip starts has no reveal: it shows from the first frame.
    const dealt = (at: At | null, cards: (CardCode | null)[]) => at ?? (cards.some(Boolean) ? { frame: 0, t: 0 } : null);
    const list: Moment[] = [
        { key: 'near', title: name(0), at: r.shown.near, cards: r.near, sure: r.sure.near },
        { key: 'far', title: name(1), at: r.shown.far, cards: r.far, sure: r.sure.far },
        ...(r.others ?? []).map((o, k) => ({ key: `other-${k}`, title: name(k + 2), at: o.shown, cards: o.cards, sure: o.sure })),
        { key: 'flop', title: poker.flop, at: dealt(r.reveals.flop, r.board.slice(0, 3)), cards: r.board.slice(0, 3), sure: r.sure.board.slice(0, 3) },
        { key: 'turn', title: poker.turn, at: dealt(r.reveals.turn, r.board.slice(3, 4)), cards: r.board.slice(3, 4), sure: r.sure.board.slice(3, 4) },
        { key: 'river', title: poker.river, at: dealt(r.reveals.river, r.board.slice(4, 5)), cards: r.board.slice(4, 5), sure: r.sure.board.slice(4, 5) },
    ];
    return list.sort((a, b) => (a.at?.t ?? Infinity) - (b.at?.t ?? Infinity));
}

/** The frames a note names ("frame 84", "frames 108, 124 and 126", "frames 66-81": both ends), in order, once each. */
function framesNamed(note: string, count: number): number[] {
    const out = new Set<number>();
    for (const m of note.matchAll(/\bframes?\s+(\d+(?:\s*(?:[-–]|,|and|&)\s*\d+)*)/gi)) {
        for (const n of m[1].matchAll(/\d+/g)) out.add(Number(n[0]));
    }
    return [...out].filter((f) => f >= 0 && f < count);
}

export default function HandReviewRoute() {
    return (
        <AppThemeProvider>
            <HandReview />
        </AppThemeProvider>
    );
}

function HandReview() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const d = useHandDraft();
    const player = useVideoPlayer(d?.clip.uri ?? null, (p) => { p.loop = false; });

    const r = d?.read.result ?? null;
    const frames = d?.frames ?? null;
    const moments = useMemo(() => (d && r ? momentsOf(d, r) : []), [d, r]);
    const used = useMemo(() => new Set(moments.flatMap((m) => (m.at ? [m.at.frame] : []))), [moments]);

    if (!d) {
        return (
            <View style={[s.container, { justifyContent: 'center', paddingTop: insets.top }]}>
                <StatePanel title={tr.hand.noHand} body={tr.hand.noHandBody} actionLabel={tr.hand.pickClip} onAction={() => router.replace(HAND_ROUTES.pick)} />
            </View>
        );
    }

    /** Jumps the clip to `at` and holds it there, so the moment can be looked at. */
    const jump = (at: number) => {
        player.currentTime = Math.max(0, at);
        player.pause();
    };
    const timeOf = (frame: number) => (frames ? frame / frames.fps : 0);
    const thumb = (frame: number, size: { w: number; h: number }, ring = false) => (frames ? (
        <Image source={{ uri: frameUri(frames.dir, frame) }} contentFit="cover" style={[{ width: size.w, height: size.h, borderRadius: 8, backgroundColor: c.sunken }, ring && { borderWidth: 2, borderColor: c.accent }]} />
    ) : null);
    const notes = r?.notes ?? [];
    const stillReading = d.read.step !== 'done' && d.read.step !== 'error';

    return (
        <View style={s.container}>
            <View style={{ paddingTop: insets.top }}>
                <NavBar title={copy.title} onBack={() => router.back()} />
            </View>
            <View style={[s.player, { height: Math.min(((width - 40) * 16) / 9, height * 0.42) }]}>
                <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls allowsVideoFrameAnalysis={false} />
            </View>

            <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: insets.bottom + 32, gap: 24 }}>
                <Text style={[t.bodyS, { color: c.textTertiary }]}>
                    {stillReading ? copy.stillReading : d.read.step === 'error' ? copy.failed : copy.tapToJump}
                </Text>

                {r ? (
                    <View style={{ gap: 10 }}>
                        <SectionLabel label={copy.found} />
                        <Card style={s.moments}>
                            {moments.map((m, i) => {
                                const unsure = m.cards.some((code, k) => !code || !m.sure[k]);
                                const row = (
                                    <View style={s.moment}>
                                        {m.at ? thumb(m.at.frame, THUMB) : <View style={[s.missing, { width: THUMB.w, height: THUMB.h }]} />}
                                        <View style={{ flex: 1, gap: 6 }}>
                                            <View style={s.between}>
                                                <Text style={t.labelL}>{m.title}</Text>
                                                {unsure ? <Badge label={copy.unsure} tone="amber" /> : null}
                                            </View>
                                            <Text style={[s.mono, { color: c.textTertiary }]}>{m.at ? copy.seenAt(clock(m.at.t), m.at.frame) : copy.notSeen}</Text>
                                            <CardRow>
                                                {m.cards.map((code, k) => <PlayingCard key={k} code={code} size="s" flagged={!!code && !m.sure[k]} tone="needed" />)}
                                            </CardRow>
                                        </View>
                                    </View>
                                );
                                return (
                                    <React.Fragment key={m.key}>
                                        {i > 0 ? <View style={s.divider} /> : null}
                                        {m.at ? (
                                            <Pressable onPress={() => jump(m.at!.t)} accessibilityRole="button" accessibilityLabel={`${m.title} · ${clock(m.at.t)}`} style={({ pressed }) => pressed && { opacity: 0.7 }}>
                                                {row}
                                            </Pressable>
                                        ) : row}
                                    </React.Fragment>
                                );
                            })}
                        </Card>
                    </View>
                ) : null}

                {notes.length ? (
                    <View style={{ gap: 10 }}>
                        <SectionLabel label={copy.notes} hint={lang === 'en' ? undefined : copy.inEnglish} />
                        {notes.map((note, i) => {
                            const named = frames ? framesNamed(note, frames.count) : [];
                            return (
                                <Card key={i} style={s.note}>
                                    <Text style={[t.bodyM, { color: c.textSecondary }]}>{note}</Text>
                                    {named.length ? (
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: STRIP.gap }}>
                                            {named.map((f) => (
                                                <Pressable key={f} onPress={() => jump(timeOf(f))} accessibilityRole="button" accessibilityLabel={copy.frameAt(f, clock(timeOf(f)))} style={{ alignItems: 'center', gap: 4 }}>
                                                    {thumb(f, STRIP)}
                                                    <Text style={[s.mono, { color: c.textTertiary }]}>{f}</Text>
                                                </Pressable>
                                            ))}
                                        </ScrollView>
                                    ) : null}
                                </Card>
                            );
                        })}
                    </View>
                ) : null}

                {frames ? (
                    <View style={{ gap: 10 }}>
                        <SectionLabel label={copy.frames(frames.count)} />
                        <FlatList
                            horizontal
                            data={Array.from({ length: frames.count }, (_, i) => i)}
                            keyExtractor={(i) => String(i)}
                            showsHorizontalScrollIndicator={false}
                            initialNumToRender={10}
                            windowSize={5}
                            getItemLayout={(_, i) => ({ length: STRIP.w + STRIP.gap, offset: (STRIP.w + STRIP.gap) * i, index: i })}
                            renderItem={({ item: f }) => (
                                <Pressable onPress={() => jump(timeOf(f))} accessibilityRole="button" accessibilityLabel={copy.frameAt(f, clock(timeOf(f)))} style={{ width: STRIP.w, marginRight: STRIP.gap, alignItems: 'center', gap: 4 }}>
                                    {thumb(f, STRIP, used.has(f))}
                                    <Text style={[s.mono, { color: used.has(f) ? c.accentInk : c.textTertiary }]}>{clock(timeOf(f))}</Text>
                                </Pressable>
                            )}
                        />
                    </View>
                ) : null}
            </ScrollView>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    player: { marginHorizontal: 20, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000' },
    moments: { padding: 14, gap: 12, borderRadius: radius.lg },
    moment: { flexDirection: 'row', gap: 14, alignItems: 'center' },
    missing: { borderRadius: 8, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.borderStrong },
    divider: { height: 1, backgroundColor: c.borderSubtle },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    note: { padding: 14, gap: 12, borderRadius: radius.lg },
    mono: { fontFamily: font.monoMedium, fontSize: 11, letterSpacing: 0.4 },
});
