// app/hand/reading.tsx
//
// Hand reel — reading the cards (Figma 62:1287): progress of the background
// read as it streams in, and the cards once they are read. "Leave it running"
// closes the screen without stopping anything — the read lives in
// lib/hand/read.ts and the draft store, and the editor picks it up. When the
// read is done this screen moves on: to the card fix-up if anything is
// missing, else to the players (a bet hand) or straight to the editor.

import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button, IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Card, StatePanel } from '@/components/cs/layout';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { HAND_ROUTES, nextAfterCards } from '@/lib/hand/routes';
import { askToNotify, startRead } from '@/lib/hand/read';
import { problemSlots, updateHandDraft, useHandDraft, type HandDraft } from '@/lib/hand/store';
import { clock } from '@/lib/hand/timeline';
import { frameUri } from '@/lib/hand/video';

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
    return [
        { label: frameCount ? `${frameCount} frames sampled` : 'Sampling frames', state: at >= 1 ? 'done' : at === 0 ? 'active' : 'todo' },
        // On a slow connection the upload is the long part; it gets its own line so it doesn't look stuck.
        { label: at >= 2 ? 'Sent to the reader' : 'Sending it to the reader', state: state(1) },
        {
            label: result
                ? (result.others?.length ? `${result.others.length + 2} hands found · a ${result.others.length + 2}-way pot`
                    : `Your hand found · ${far ? (far.t < 1 ? 'opponent face up from the start' : `opponent shows at ${clock(far.t)}`) : 'opponent never shown'}`)
                : 'Finding the hands',
            state: at >= 3 ? 'done' : at >= 2 ? 'active' : 'todo',
        },
        {
            label: result
                ? result.startStreet !== 'preflop' && (flop ?? 0) < 0.5 ? 'Board: flop on the table from the start'
                    : `Board: ${[flop !== null ? `flop ${clock(flop)}` : null, turn !== null ? `turn ${clock(turn)}` : null, river !== null ? `river ${clock(river)}` : null].filter(Boolean).join(' · ') || (result.board.some(Boolean) ? 'read, but not when each card fell' : 'not dealt in the clip')}`
                : 'Reading the board',
            state: state(3),
        },
        { label: result?.equity ? 'Equity worked out per street' : result ? 'Equity once the missing cards are in' : 'Working out equity per street', state: at >= 4 ? 'done' : 'todo' },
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
    useEffect(() => {
        if (finished) return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [finished]);

    if (!d) {
        return (
            <View style={[s.container, { justifyContent: 'center', paddingTop: insets.top }]}>
                <StatePanel title="No hand in progress" body="Pick a clip to make a hand reel." actionLabel="Pick a clip" onAction={() => router.replace(HAND_ROUTES.pick)} />
            </View>
        );
    }

    const done = d.read.step === 'done';
    const failed = d.read.step === 'error';
    const me = d.players[0], opps = d.players.slice(1);
    const hero = d.frames ? frameUri(d.frames.dir, Math.floor(d.frames.count / 2)) : d.clip.thumbUri;
    const problems = problemSlots(d).length;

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
                    <IconButton icon="close" variant="glass" onPress={() => router.back()} accessibilityLabel="Close" style={{ position: 'absolute', left: 16, top: insets.top + 8 }} />
                </View>
                <View style={s.body}>
                    <View style={{ gap: 8 }}>
                        <Text style={t.displayM}>{done ? 'Cards read' : failed ? 'Couldn’t read it' : 'Reading the cards'}</Text>
                        <Text style={[t.bodyM, { color: c.textSecondary }]}>
                            {failed ? d.read.error : done ? 'Check them, then make it a reel.'
                                : `${d.read.startedAt ? `${clock(Math.max(0, (now - d.read.startedAt) / 1000))} so far. ` : ''}Usually under a minute. You can leave — it keeps going, and your draft is on your timeline when you come back.`}
                        </Text>
                    </View>

                    <Card style={s.cards}>
                        <CardLine label="Me">
                            {me.cards.map((code, i) => <PlayingCard key={i} code={code} flagged={done && !!code && !me.sure[i]} tone={done ? 'needed' : 'pending'} />)}
                        </CardLine>
                        {opps.map((opp, k) => (
                            <CardLine key={k} label={opps.length > 1 ? opp.name : 'Opponent'}>
                                {opp.cards.map((code, i) => <PlayingCard key={i} code={code} flagged={done && !!code && !opp.sure[i]} tone={done ? 'needed' : 'pending'} />)}
                            </CardLine>
                        ))}
                        <CardLine label="Board">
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

            <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
                {done ? (
                    <Button label={problems ? `Check ${problems} card${problems === 1 ? '' : 's'}` : d.kind === 'betting' ? 'Next: who was in the hand' : 'Make the reel'} onPress={() => router.replace(nextAfterCards(d))} />
                ) : failed ? (
                    <>
                        <Button label="Try again" icon="rotate" onPress={() => startRead(d.id)} />
                        <Button label="Enter the cards myself" variant="ghost" onPress={manual} />
                    </>
                ) : (
                    <Button label="Leave it running" variant="ghost" onPress={() => { void askToNotify(); router.back(); }} />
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
    body: { paddingHorizontal: 20, paddingTop: 20, gap: 20 },
    cards: { padding: 16, gap: 12, borderRadius: radius.lg },
    step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    stepDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' },
    footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, gap: 4, backgroundColor: c.canvas },
});
