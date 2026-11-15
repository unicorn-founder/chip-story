// app/hand/reading.tsx
//
// Hand reel — reading the cards (Figma 62:1287): progress of the background
// read as it streams in, and the cards once they are read. "Leave it running"
// closes the screen without stopping anything — the read lives in
// lib/hand/read.ts and the draft store, and the editor picks it up. The X
// stops it instead, after asking: the read is cancelled on the phone and the
// server and the hand is dropped (read.ts cancelRead). "Watch the clip" opens
// the clip with the frames the read went by (app/hand/review.tsx). When the
// read is done this screen moves on: to the card fix-up if anything is
// missing, else to the players (a bet hand) or straight to the editor.

import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button, IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Card, StatePanel } from '@/components/cs/layout';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { HandChatSheet } from '@/components/hand/hand-chat-sheet';
import { applyOps } from '@/lib/hand/chat';
import { HAND_ROUTES, nextAfterCards } from '@/lib/hand/routes';
import { askToNotify, cancelRead, startRead } from '@/lib/hand/read';
import { problemSlots, updateHandDraft, useHandDraft, type HandDraft } from '@/lib/hand/store';
import { clock } from '@/lib/hand/timeline';
import { frameUri } from '@/lib/hand/video';
import { t as tr } from '@/lib/i18n';
import { playerName } from '@/lib/i18n/hand/names';

export default function HandReadingRoute() {
    return (
        <AppThemeProvider>
            <HandReading />
        </AppThemeProvider>
    );
}

type StepState = 'done' | 'active' | 'todo';

function steps(d: HandDraft): { label: string; state: StepState }[] {
    const { step, frameCount, result } = d.read;
    const order = ['sampling', 'uploading', 'overview', 'board', 'done'] as const;
    const at = step === 'error' ? -1 : order.indexOf(step);
    const state = (i: number): StepState => (at > i ? 'done' : at === i ? 'active' : 'todo');
    const far = result?.shown.far;
    const { flop, turn, river } = d.reveals;
    const r = tr.hand.reading;
    const times = ([['flop', flop], ['turn', turn], ['river', river]] as const)
        .flatMap(([street, when]) => (when !== null ? [r.streetAt(street, clock(when))] : [])).join(' · ');
    return [
        { label: frameCount ? r.framesSampled(frameCount) : r.sampling, state: at >= 1 ? 'done' : at === 0 ? 'active' : 'todo' },
        // On a slow connection the upload is the long part; it gets its own line so it doesn't look stuck.
        { label: at >= 2 ? r.sent : r.sending, state: state(1) },
        {
            label: result
                // Filmed from the rail: count the hands actually read, with no "your hand".
                ? (result.hero === false ? r.handsFound([result.near, result.far, ...(result.others ?? []).map((x) => x.cards)].filter((cs) => cs.some(Boolean)).length)
                    : result.others?.length ? r.handsFound(result.others.length + 2)
                    : r.yourHandFound(far ? (far.t < 1 ? r.oppFaceUp : r.oppShowsAt(clock(far.t))) : r.oppNeverShown))
                : tr.hand.findingHands,
            state: at >= 3 ? 'done' : at >= 2 ? 'active' : 'todo',
        },
        {
            label: result
                ? result.startStreet !== 'preflop' && (flop ?? 0) < 0.5 ? r.boardFromStart
                    : times ? r.boardAt(times) : result.board.some(Boolean) ? r.boardUntimed : r.boardNotDealt
                : tr.hand.readingBoard,
            state: state(3),
        },
        { label: result?.equity ? r.equityDone : result ? r.equityPending : r.equityWorking, state: at >= 4 ? 'done' : 'todo' },
    ];
}

function HandReading() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const d = useHandDraft();
    // Seeing the outcome here counts as having looked at it: the in-app banner stops.
    const id = d?.id;
    const finished = d?.read.step === 'done' || d?.read.step === 'error';
    useEffect(() => {
        if (id && finished) updateHandDraft((x) => (x.readSeen ? x : { ...x, readSeen: true }), id);
    }, [id, finished]);
    // A clock while it reads, so a long read visibly keeps going.
    const [now, setNow] = useState(() => Date.now());
    const [chatOpen, setChatOpen] = useState(false);
    useEffect(() => {
        if (finished) return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [finished]);

    if (!d) {
        return (
            <View style={[s.container, { justifyContent: 'center', paddingTop: insets.top }]}>
                <StatePanel title={tr.hand.noHand} body={tr.hand.noHandBody} actionLabel={tr.hand.pickClip} onAction={() => router.replace(HAND_ROUTES.pick)} />
            </View>
        );
    }

    const done = d.read.step === 'done';
    const failed = d.read.step === 'error';
    const me = d.players[0], opps = d.players.slice(1);
    const hero = d.frames ? frameUri(d.frames.dir, Math.floor(d.frames.count / 2)) : d.clip.thumbUri;
    const problems = problemSlots(d).length;

    // While it reads, the X stops it for good (after asking); once it's done or failed, it only closes.
    const close = () => {
        if (done || failed) { router.back(); return; }
        Alert.alert(tr.hand.reading.stopTitle, tr.hand.reading.stopBody, [
            { text: tr.hand.reading.keepReading, style: 'cancel' },
            { text: tr.hand.reading.stop, style: 'destructive', onPress: () => { void cancelRead(d.id); router.back(); } },
        ]);
    };

    const manual = () => {
        // Skip the reader: the user fills every card in by hand.
        updateHandDraft((x) => ({ ...x, kind: 'betting' }));
        router.replace(HAND_ROUTES.fix);
    };

    return (
        <View style={s.container}>
            <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 150 }}>
                <View style={s.hero}>
                    {hero ? <Image source={{ uri: hero }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.2)' }]} />
                    <IconButton icon="close" variant="glass" onPress={close} accessibilityLabel={tr.common.close} style={{ position: 'absolute', left: 16, top: insets.top + 8 }} />
                    <Pressable onPress={() => router.push(HAND_ROUTES.review)} accessibilityRole="button" style={({ pressed }) => [s.watch, pressed && { opacity: 0.8 }]}>
                        <Icon name="play" size={16} color="#FFFFFF" />
                        <Text style={[t.labelM, { color: '#FFFFFF' }]}>{tr.hand.review.watch}</Text>
                    </Pressable>
                </View>
                <View style={s.body}>
                    <View style={{ gap: 8 }}>
                        <Text style={t.displayM}>{done ? tr.hand.reading.cardsRead : failed ? tr.hand.couldntRead : tr.hand.readingCards}</Text>
                        <Text style={[t.bodyM, { color: c.textSecondary }]}>
                            {failed ? d.read.error : done ? tr.hand.reading.checkThem
                                : tr.hand.reading.waiting(d.read.startedAt ? clock(Math.max(0, (now - d.read.startedAt) / 1000)) : null)}
                        </Text>
                    </View>

                    {!done && !failed ? (
                        // The read takes a minute or two: time to tell the hand, so the reel has the betting when the cards land.
                        <View style={s.chat}>
                            <View style={s.chatHead}>
                                <View style={s.chatIcon}><Icon name="sparkles" size={18} color={c.onAccent} /></View>
                                <View style={{ flex: 1, gap: 2 }}>
                                    <Text style={t.labelL}>{tr.hand.chat.whileReading}</Text>
                                    <Text style={[t.bodyS, { color: c.textSecondary }]}>{tr.hand.chat.whileReadingBody}</Text>
                                </View>
                            </View>
                            {/* Looks like the chat's own field, and opens it. */}
                            <Pressable onPress={() => setChatOpen(true)} style={({ pressed }) => [s.chatField, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={tr.hand.chat.whileReading}>
                                <Text style={[t.bodyM, { flex: 1, color: c.textTertiary }]} numberOfLines={1}>{tr.hand.chat.placeholder}</Text>
                                <View style={s.chatSend}><Icon name="send" size={16} color={c.onAccent} /></View>
                            </Pressable>
                        </View>
                    ) : null}

                    <Card style={s.cards}>
                        {done ? (
                            <>
                                <CardLine label={me.me ? tr.hand.me : playerName(me.name)}>
                                    {me.cards.map((code, i) => <PlayingCard key={i} code={code} flagged={!!code && !me.sure[i]} tone="needed" />)}
                                </CardLine>
                                {opps.map((opp, k) => (
                                    <CardLine key={k} label={opps.length > 1 || !me.me ? playerName(opp.name) : tr.hand.opponent}>
                                        {opp.cards.map((code, i) => <PlayingCard key={i} code={code} flagged={!!code && !opp.sure[i]} tone="needed" />)}
                                    </CardLine>
                                ))}
                            </>
                        ) : !failed ? (
                            // How many hands there are is part of what the read finds out (a
                            // three-way all-in is three), so no seats are drawn until it has.
                            <CardLine label={tr.hand.editor.players}>
                                <Text style={[t.bodyM, { color: c.textSecondary }]}>{tr.hand.findingHands}</Text>
                            </CardLine>
                        ) : null}
                        <CardLine label={tr.hand.board}>
                            {d.board.map((code, i) => <PlayingCard key={i} code={code} flagged={done && !!code && !d.boardSure[i]} tone={done ? 'needed' : 'pending'} />)}
                        </CardLine>
                    </Card>

                    {!failed ? (
                        <View style={{ gap: 14 }}>
                            {steps(d).map((st) => (
                                <View key={st.label} style={s.step}>
                                    <View style={[s.stepDot, st.state === 'done' && { backgroundColor: c.accent, borderColor: c.accent }, st.state === 'active' && { borderColor: c.accentInk, borderStyle: 'dashed' }]}>
                                        {st.state === 'done' ? <Icon name="check" size={13} color={c.onAccent} /> : null}
                                    </View>
                                    <Text style={[t.bodyM, { flex: 1, color: st.state === 'todo' ? c.textTertiary : c.text }]}>{st.label}</Text>
                                </View>
                            ))}
                        </View>
                    ) : null}
                </View>
            </ScrollView>

            <HandChatSheet
                visible={chatOpen}
                draftId={d.id}
                onApply={(ops) => updateHandDraft((x) => applyOps(x, ops).next, d.id)}
                onRestore={(before) => updateHandDraft(() => before, d.id)}
                onClose={() => setChatOpen(false)}
            />

            <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
                {done ? (
                    <Button label={problems ? tr.hand.reading.checkCards(problems) : tr.hand.makeReel} onPress={() => router.replace(nextAfterCards(d))} />
                ) : failed ? (
                    <>
                        <Button label={tr.common.tryAgain} icon="rotate" onPress={() => startRead(d.id)} />
                        <Button label={tr.hand.reading.enterMyself} variant="ghost" onPress={manual} />
                    </>
                ) : (
                    <Button label={tr.hand.reading.leaveRunning} variant="ghost" onPress={() => { void askToNotify(); router.back(); }} />
                )}
            </View>
        </View>
    );
}

function CardLine({ label, children }: { label: string; children: React.ReactNode }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[t.bodyM, { width: 96, color: c.textSecondary }]}>{label}</Text>
            <CardRow>{children}</CardRow>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    hero: { height: 300, backgroundColor: c.sunken },
    watch: {
        position: 'absolute', right: 16, bottom: 16, flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingVertical: 9, paddingHorizontal: 14, borderRadius: radius.full, backgroundColor: 'rgba(12,12,22,0.62)',
    },
    body: { paddingHorizontal: 20, paddingTop: 20, gap: 20 },
    cards: { padding: 16, gap: 12, borderRadius: radius.lg },
    chat: { gap: 12, padding: 14, borderRadius: radius.lg, backgroundColor: c.accentSoft, borderWidth: 1, borderColor: `${c.accent}40` },
    chatHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    chatField: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6, paddingLeft: 14, borderRadius: radius.full, backgroundColor: c.surface },
    chatSend: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
    chatIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
    step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    stepDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' },
    footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, gap: 4, backgroundColor: c.canvas },
});
