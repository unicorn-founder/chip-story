// components/onboarding/visuals.tsx
//
// The illustrations at the top of each onboarding step, drawn in code so they
// scale with the screen. Each takes the stage size it should fill.

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';
import { chipColor, color, radius, type } from '@/constants/design';
import { Icon, type IconName } from '@/components/cs/icon';
import { Badge } from '@/components/cs/controls';
import { BrandChip, FrameBrackets, Glow, PokerChip } from '@/components/cs/art';
import { CURRENCY_SYMBOL, type OnboardingAnswers, type TrackingHabit } from '@/services/onboarding';

export const STACK_PHOTO = require('../../assets/images/onboarding-stacks.jpg');

type Stage = { width: number; height: number };

const glass: ViewStyle = { backgroundColor: color.glass, borderWidth: 1, borderColor: color.borderStrong };
const card: ViewStyle = { backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderSubtle, borderRadius: radius.xl, overflow: 'hidden' };

function Pill({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
    return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius.full, paddingHorizontal: 14, paddingVertical: 8 }, glass, style]}>{children}</View>;
}

// ---------------------------------------------------------------- problem: counting

export function GuessworkVisual({ width, height }: Stage) {
    const guess = (value: string, left: number, top: number, rotate: string, struck: boolean) => (
        <Pill style={{ position: 'absolute', left, top, transform: [{ rotate }] }}>
            <Text style={[type.numL, struck && { color: color.textTertiary, textDecorationLine: 'line-through' }]}>{value}</Text>
        </Pill>
    );
    return (
        <View style={[card, { width, height, backgroundColor: color.sunken }]}>
            <Image source={STACK_PHOTO} blurRadius={4} contentFit="cover" style={[StyleSheet.absoluteFill, { opacity: 0.75 }]} />
            <View style={[styles.timer, { position: 'absolute', left: 18, top: 18 }]}>
                <Icon name="clock" size={16} color={color.amber} />
                <Text style={[type.numS, { color: color.amber }]}>Level ends in 0:42</Text>
            </View>
            {guess('24,000?', width * 0.07, height * 0.2, '6deg', true)}
            {guess('26,500?', width * 0.47, height * 0.37, '-5deg', true)}
            {guess('23,800?', width * 0.18, height * 0.56, '3deg', false)}
            <View style={[styles.bubble, { position: 'absolute', right: 16, bottom: 18 }]}>
                <Text style={[type.overline, { color: color.canvas }]}>Dealer</Text>
                <Text style={[type.labelM, { color: color.canvas }]}>“How much you got?”</Text>
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- problem: story lost

export function LostStoryVisual({ width, height }: Stage) {
    return (
        <View style={{ width, height }}>
            <Glow width={width * 0.7} height={height * 0.55} opacity={0.22} style={{ left: width * 0.15, top: height * 0.3 }} />
            <Svg width={width} height={height * 0.4} style={{ position: 'absolute', left: 0, top: height * 0.6 }}>
                {[`M0 50 L${width * 0.12} 30 L${width * 0.2} 42`, `M${width * 0.36} 22 L${width * 0.45} 34 L${width * 0.53} 8`, `M${width * 0.7} 40 L${width * 0.8} 14 L${width * 0.92} 28`].map((d) => (
                    <Path key={d} d={d} stroke="#F2F1EA" strokeOpacity={0.18} strokeWidth={2} strokeDasharray="4 6" fill="none" />
                ))}
            </Svg>
            <View style={[styles.notes, { position: 'absolute', left: width * 0.03, top: height * 0.06, transform: [{ rotate: '6deg' }] }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icon name="notebook" size={14} color={color.canvas} />
                    <Text style={[type.labelS, { color: color.canvas }]}>Notes</Text>
                </View>
                <Text style={[type.bodyS, { color: color.canvas }]}>{'Day 1 — stack ~40k??\nlost flip lvl 9\nback to 28k maybe'}</Text>
            </View>
            <View style={[styles.thumb, { position: 'absolute', right: width * 0.02, top: height * 0.08, width: width * 0.42, height: height * 0.53, transform: [{ rotate: '-8deg' }] }]}>
                <Image source={STACK_PHOTO} contentFit="cover" style={StyleSheet.absoluteFill} />
                <Pill style={{ position: 'absolute', left: 10, bottom: 10, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text style={[type.numS, { color: color.textSecondary }]}>IMG_4821</Text>
                </Pill>
            </View>
            <View style={{ position: 'absolute', left: width * 0.22, top: height * 0.68, gap: 6, transform: [{ rotate: '-2deg' }] }}>
                <View style={[styles.msg, { backgroundColor: color.raised, borderBottomLeftRadius: 4, alignSelf: 'flex-start' }]}>
                    <Text style={type.bodyM}>how deep are you?</Text>
                </View>
                <View style={[styles.msg, { backgroundColor: '#2E6EE0', borderBottomRightRadius: 4, alignSelf: 'flex-end' }]}>
                    <Text style={type.bodyM}>idk like 30? 🤷</Text>
                </View>
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- insight

const INSIGHT: Record<TrackingHabit, { label: string; icon: IconName; steps: string[]; result: string }> = {
    hand: { label: 'By hand', icon: 'hand', steps: ['Count every stack, chip by chip', 'Recount the reds — lost track', 'Multiply 5 denominations, add up'], result: '≈ 24,000?' },
    notes: { label: 'Notes app', icon: 'notebook', steps: ['Type a number between hands', 'No chart, no context', 'Lost in a sea of notes'], result: '~40k??' },
    photos: { label: 'Camera roll', icon: 'image', steps: ['Snap a photo of the stack', 'Still count it by hand later', 'Buried between 400 other photos'], result: 'IMG_4821' },
    none: { label: 'Guessing', icon: 'help', steps: ['Eyeball the stack', 'Guess your big blinds', 'Play the wrong spots'], result: '≈ 25 BB?' },
};

export const INSIGHT_COPY: Record<TrackingHabit, { title: string; italic: string; body: string }> = {
    hand: { title: 'Hand counts are slow —\nand they drift.', italic: 'they drift.', body: 'Every recount pulls your focus off the table. A photo gives you the count, then keeps it on your event timeline.' },
    notes: { title: 'Notes don’t draw\nthe curve.', italic: 'the curve.', body: 'A notes app keeps numbers, not the story. Every snapshot here lands on a chart — peaks, dips and all.' },
    photos: { title: 'Your camera roll\ncan’t count.', italic: 'can’t count.', body: 'Those photos already hold the answer. Take them in Poker Creator AI instead and get the count and value back.' },
    none: { title: 'Most players guess —\nand guess wrong.', italic: 'guess wrong.', body: 'Knowing your stack in big blinds changes how you play. One photo is all it takes.' },
};

export function InsightVisual({ width, habit }: { width: number; habit: TrackingHabit }) {
    const v = INSIGHT[habit];
    return (
        <View style={{ width, gap: 10 }}>
            <View style={[card, { borderRadius: 22, padding: 18, gap: 12 }]}>
                <View style={styles.row}>
                    <Icon name={v.icon} size={18} color={color.textTertiary} />
                    <Text style={[type.overline, { color: color.textTertiary }]}>{v.label}</Text>
                </View>
                {v.steps.map((s, i) => (
                    <View key={s} style={[styles.row, { gap: 12 }]}>
                        <View style={styles.stepNum}><Text style={[type.numS, { color: color.textSecondary }]}>{i + 1}</Text></View>
                        <Text style={[type.bodyM, { color: color.textSecondary, flex: 1 }]}>{s}</Text>
                    </View>
                ))}
                <View style={[styles.row, { justifyContent: 'space-between', paddingTop: 4 }]}>
                    <Text style={[type.overline, { color: color.textTertiary }]}>Result</Text>
                    <Text style={[type.numM, { color: color.amber }]}>{v.result}</Text>
                </View>
            </View>
            <View style={[card, { borderRadius: 22, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: color.raised, borderColor: color.accentInk, borderWidth: 1.5 }]}>
                <Glow width={200} height={120} tint={color.accentInk} opacity={0.14} style={{ right: -40, top: -40 }} />
                <View style={styles.limeTile}><Icon name="camera" size={24} color={color.onAccent} /></View>
                <View style={{ flex: 1, gap: 4 }}>
                    <View style={styles.row}>
                        <Icon name="sparkles" size={14} color={color.accent} />
                        <Text style={[type.overline, { color: color.accentInk }]}>With Poker Creator AI</Text>
                    </View>
                    <Text style={type.labelL}>One photo</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text style={type.numL}>24,500</Text>
                    <Text style={[type.numS, { color: color.textSecondary }]}>87 chips</Text>
                </View>
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- solution: count

export function CountVisual({ width, height }: Stage) {
    const frameTop = height * 0.14;
    const frameHeight = height * 0.47;
    return (
        <View style={[card, { width, height, backgroundColor: color.sunken }]}>
            <Image source={STACK_PHOTO} contentFit="cover" style={StyleSheet.absoluteFill} />
            <LinearGradient colors={['rgba(11,14,12,0.5)', 'rgba(11,14,12,0)', 'rgba(11,14,12,0)', 'rgba(11,14,12,0.95)']} locations={[0, 0.3, 0.62, 1]} style={StyleSheet.absoluteFill} />
            <FrameBrackets width={width - 32} height={frameHeight} style={{ position: 'absolute', left: 16, top: frameTop }} />
            <View style={[styles.scanLine, { position: 'absolute', left: 32, right: 32, top: frameTop + frameHeight * 0.55 }]} />
            <View style={[styles.result, glass, { position: 'absolute', left: 16, right: 16, bottom: 16 }]}>
                <View style={{ gap: 4 }}>
                    <View style={styles.row}>
                        <Icon name="sparkles" size={14} color={color.accent} />
                        <Text style={[type.overline, { color: color.accentInk }]}>AI count</Text>
                    </View>
                    <Text style={type.numL}>24,500</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <View style={{ flexDirection: 'row' }}>
                        {[chipColor.white, chipColor.red, chipColor.green, chipColor.black, chipColor.yellow].map((c, i) => (
                            <PokerChip key={c} base={c} size={20} spots={c === chipColor.white ? chipColor.blue : '#F2F1EA'} style={{ marginLeft: i ? -5 : 0 }} />
                        ))}
                    </View>
                    <Text style={[type.numS, { color: color.textSecondary }]}>87 chips · 5 stacks</Text>
                </View>
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- solution: track

const TRACK_VALUES = [60000, 54200, 57800, 66100, 61000, 52400, 59900, 71300, 64800, 68200];

function chartPath(values: number[], w: number, h: number) {
    const min = Math.min(...values) * 0.92;
    const max = Math.max(...values) * 1.04;
    // Inset by the end-point halo's radius so it is not clipped at the edges.
    const pts = values.map((v, i) => [12 + (i * (w - 24)) / (values.length - 1), h - 8 - ((v - min) / (max - min)) * (h - 24)] as const);
    const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    const area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${h} L${pts[0][0].toFixed(1)} ${h} Z`;
    return { pts, line, area };
}

export function TrackVisual({ width, height }: Stage) {
    const chartW = width - 36;
    const chartH = Math.max(90, height - 196);
    const { pts, line, area } = chartPath(TRACK_VALUES, chartW, chartH);
    const peak = pts[7];
    const last = pts[pts.length - 1];
    return (
        <View style={[card, { width, height, padding: 18, gap: 14 }]}>
            <Glow width={200} height={120} tint={color.accentInk} opacity={0.08} style={{ left: -40, top: -50 }} />
            <View style={[styles.row, { justifyContent: 'space-between', alignItems: 'flex-start' }]}>
                <View style={{ gap: 6 }}>
                    <Text style={[type.overline, { color: color.textTertiary }]}>Current stack</Text>
                    <Text style={type.numXL}>48,200</Text>
                </View>
                <Badge label="▲ 12.4%" />
            </View>
            <Text style={[type.bodyS, { color: color.textSecondary, marginTop: -6 }]}>WSOP Main Event · 9 snapshots</Text>
            <View>
                <Svg width={chartW} height={chartH}>
                    <Defs>
                        <SvgGradient id="area" x1="0" y1="0" x2="0" y2="1">
                            <Stop offset="0" stopColor={color.accent} stopOpacity={0.28} />
                            <Stop offset="1" stopColor={color.accent} stopOpacity={0} />
                        </SvgGradient>
                    </Defs>
                    {[0, 1, 2, 3].map((i) => <Path key={i} d={`M0 ${8 + (i * (chartH - 16)) / 3}H${chartW}`} stroke="#FFFFFF" strokeOpacity={0.06} strokeDasharray="3 5" />)}
                    <Path d={area} fill="url(#area)" />
                    <Path d={line} stroke={color.accent} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" fill="none" />
                    {pts.slice(1, -1).map(([x, y], i) => i + 1 === 7 ? null : <Circle key={x} cx={x} cy={y} r={2.5} fill={color.canvas} stroke={color.accent} strokeWidth={1.5} />)}
                    <Circle cx={peak[0]} cy={peak[1]} r={5} fill={color.canvas} stroke={color.amber} strokeWidth={2} />
                    <Circle cx={last[0]} cy={last[1]} r={10} fill={color.accent} fillOpacity={0.18} />
                    <Circle cx={last[0]} cy={last[1]} r={5} fill={color.accent} />
                </Svg>
                <Badge label="Peak 71.3K" tone="amber" style={{ position: 'absolute', left: Math.max(0, peak[0] - 44), top: Math.max(0, peak[1] - 30) }} />
            </View>
            <View style={styles.row}>
                {['Last 3', 'Last 5', 'Last 10', 'All'].map((l) => (
                    <View key={l} style={[styles.rangePill, l === 'All' && { backgroundColor: color.text, borderColor: color.text }]}>
                        <Text style={[type.labelS, { color: l === 'All' ? color.canvas : color.textSecondary }]}>{l}</Text>
                    </View>
                ))}
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- solution: share

export function ShareVisual({ width, height }: Stage) {
    const storyW = Math.min(214, width * 0.55);
    const storyH = Math.min(height - 8, storyW * 1.78);
    const { line, area } = chartPath([50000, 46000, 58000, 52000, 63000, 70000], storyW * 0.78, 100);
    return (
        <View style={{ width, height }}>
            <Glow width={width * 0.62} height={height * 0.55} opacity={0.25} style={{ left: width * 0.2, top: height * 0.3 }} />
            <LinearGradient
                colors={['#0F2E14', '#030A04']}
                style={[styles.poster, { width: storyW * 0.94, height: storyH * 0.94, left: width * 0.42, top: height * 0.04, transform: [{ rotate: '8deg' }] }]}
            >
                <Text style={[type.overline, { color: color.textSecondary, marginTop: storyH * 0.26 }]}>Current stack</Text>
                <Text style={type.numL}>70,000</Text>
                <Svg width={storyW * 0.78} height={100} style={{ marginTop: 18 }}>
                    <Defs>
                        <SvgGradient id="felt" x1="0" y1="0" x2="0" y2="1">
                            <Stop offset="0" stopColor="#7BD88F" stopOpacity={0.3} />
                            <Stop offset="1" stopColor="#7BD88F" stopOpacity={0} />
                        </SvgGradient>
                    </Defs>
                    <Path d={area} fill="url(#felt)" />
                    <Path d={line} stroke="#7BD88F" strokeWidth={2.5} fill="none" strokeLinejoin="round" />
                </Svg>
            </LinearGradient>
            <View style={[styles.story, { width: storyW, height: storyH, left: width * 0.08, top: 4, transform: [{ rotate: '-5deg' }] }]}>
                <Image source={STACK_PHOTO} contentFit="cover" style={StyleSheet.absoluteFill} />
                <View style={[styles.sticker, glass, { position: 'absolute', top: storyH * 0.08, alignSelf: 'center' }]}>
                    <Text style={type.labelM}>WSOP Main Event</Text>
                    <Text style={[type.numS, { color: color.textSecondary }]}>Mar 3, 2026 · 11:42 PM</Text>
                </View>
                <View style={[styles.sticker, glass, { position: 'absolute', top: storyH * 0.6, alignSelf: 'center' }]}>
                    <View style={[styles.row, { alignItems: 'baseline' }]}>
                        <Text style={type.numL}>48,200</Text>
                        <Text style={[type.numS, { color: color.textSecondary }]}>/ 60 BBs</Text>
                    </View>
                    <Text style={[type.numS, { color: color.accentInk }]}>▲ 3,400  +7.6%</Text>
                </View>
                <View style={[glass, { position: 'absolute', right: 10, bottom: 10, borderRadius: radius.full, paddingHorizontal: 8, paddingVertical: 3 }]}>
                    <Text style={[type.labelS, { color: color.accentInk }]}>Poker Creator AI</Text>
                </View>
            </View>
            <View style={[styles.shareFab, { left: width * 0.08 + storyW + 6, top: storyH - 76 }]}>
                <Icon name="share" size={24} color={color.onAccent} />
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- setup summary

const GAME_LABEL = { tournaments: 'Tournaments', cash: 'Cash games', home: 'Home games' } as const;
const HABIT_PHRASE: Record<TrackingHabit, string> = {
    hand: 'instead of counting by hand',
    notes: 'instead of typing it into notes',
    photos: 'instead of scrolling your camera roll',
    none: 'instead of guessing',
};

export function SetupVisual({ width, answers }: { width: number; answers: OnboardingAnswers }) {
    const games = answers.games.map((g) => GAME_LABEL[g]);
    const gamesTitle = games.length === 0 ? 'Every kind of game'
        : games.length === 1 ? games[0]
            : `${games.slice(0, -1).join(', ')} & ${games[games.length - 1].toLowerCase()}`;
    const rows: { icon: IconName; title: string; body: string }[] = [
        { icon: 'trophy', title: gamesTitle, body: 'Events built around buy-ins, starting stacks and levels' },
        { icon: 'camera', title: 'Photo counts', body: `Snap a row of stacks ${HABIT_PHRASE[answers.tracking ?? 'hand']}` },
        { icon: 'banknote', title: `Events in ${answers.currency} (${CURRENCY_SYMBOL[answers.currency]})`, body: 'Pre-filled every time you create one' },
    ];
    return (
        <View style={[card, { width, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 6 }]}>
            <Glow width={240} height={160} opacity={0.25} style={{ right: -40, top: -70 }} />
            <View style={[styles.row, { gap: 10, paddingBottom: 10 }]}>
                <BrandChip size={30} />
                <Text style={[type.titleM, { flex: 1 }]}>Your setup</Text>
                <Badge label="Ready" dot />
            </View>
            {rows.map((r) => (
                <View key={r.icon} style={styles.setupRow}>
                    <View style={styles.setupTile}><Icon name={r.icon} size={20} /></View>
                    <View style={{ flex: 1, gap: 3 }}>
                        <Text style={type.labelL}>{r.title}</Text>
                        <Text style={[type.bodyS, { color: color.textSecondary }]}>{r.body}</Text>
                    </View>
                    <View style={styles.check}><Icon name="check" size={14} color={color.onAccent} /></View>
                </View>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    timer: {
        flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 14, paddingVertical: 8,
        borderRadius: radius.full, backgroundColor: color.amberSoft, borderWidth: 1, borderColor: color.amber,
    },
    bubble: { backgroundColor: color.text, borderRadius: 18, borderBottomLeftRadius: 4, paddingHorizontal: 14, paddingVertical: 10, gap: 2 },
    notes: {
        width: 176, gap: 8, padding: 16, borderRadius: 18, backgroundColor: '#FAEDB8',
        shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 24, shadowOffset: { width: 0, height: 16 },
    },
    thumb: {
        borderRadius: 16, overflow: 'hidden', borderWidth: 4, borderColor: '#FFFFFF',
        shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 24, shadowOffset: { width: 0, height: 16 },
    },
    msg: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
    stepNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' },
    limeTile: { width: 48, height: 48, borderRadius: 14, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
    scanLine: { height: 2, borderRadius: 1, backgroundColor: color.accent, shadowColor: color.accent, shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } },
    result: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 14, borderRadius: 20 },
    rangePill: { height: 34, paddingHorizontal: 14, borderRadius: radius.full, justifyContent: 'center', backgroundColor: color.raised, borderWidth: 1, borderColor: color.borderSubtle },
    poster: { position: 'absolute', borderRadius: 22, paddingHorizontal: 16, overflow: 'hidden', borderWidth: 1, borderColor: color.borderStrong },
    story: {
        position: 'absolute', borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: color.borderStrong, backgroundColor: color.sunken,
        shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 40, shadowOffset: { width: 0, height: 24 },
    },
    sticker: { alignItems: 'center', gap: 2, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
    shareFab: { position: 'absolute', width: 56, height: 56, borderRadius: 28, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
    setupRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderTopWidth: 1, borderTopColor: color.borderSubtle },
    setupTile: { width: 40, height: 40, borderRadius: 12, backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' },
    check: { width: 22, height: 22, borderRadius: 11, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
});
