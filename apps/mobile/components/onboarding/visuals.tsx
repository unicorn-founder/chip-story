// components/onboarding/visuals.tsx
//
// The pictures inside each onboarding step (Figma "Onboarding v5 — shorter,
// from the cofounder notes", page "Onboarding v3 — Poker Creator (draft)", row
// at y=4600), drawn in code so they follow the light/dark theme and scale with the screen.
// The exception is step 3's before and after, which plays real video. Each takes the
// width it should fill. The phone-screen mockups inside them
// (reels, posters, the lock screen) stay dark in both themes, as on the site.
// The demo posts speak the app's language; the people and places in them keep
// their names.

import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { VideoView, useVideoPlayer } from 'expo-video';
import Svg, { Path } from 'react-native-svg';
import { chipColor, font } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { PlayingCard } from '@/components/hand/playing-card';
import { formatNumber, t as i18n } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';

const copy = i18n.account.visuals;

export const STACK_PHOTO = require('../../assets/images/onboarding-stacks.jpg');

const VIOLET = '#6A4BF0';
const DARK = ['#24244A', '#0C0C16'] as const;

// ---------------------------------------------------------------- building blocks

function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
    const { c } = useTheme();
    return <View style={[{ backgroundColor: c.surface, borderColor: c.borderSubtle, borderWidth: 1, borderRadius: 22, padding: 16, gap: 12 }, style]}>{children}</View>;
}

function Divider() {
    const { c } = useTheme();
    return <View style={{ height: 1, backgroundColor: c.borderSubtle }} />;
}

function Mono({ children, color, size = 11 }: { children: React.ReactNode; color: string; size?: number }) {
    return <Text style={{ fontFamily: font.monoMedium, fontSize: size, lineHeight: size + 3, letterSpacing: size * 0.06, color }}>{children}</Text>;
}

function Tag({ label, fg, bg, icon }: { label: string; fg: string; bg: string; icon?: IconName }) {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: bg }}>
            {icon ? <Icon name={icon} size={13} color={fg} /> : null}
            <Text style={{ fontFamily: font.sansSemiBold, fontSize: 12, lineHeight: 15, color: fg }}>{label}</Text>
        </View>
    );
}

function IconChip({ name, size = 30 }: { name: IconName; size?: number }) {
    const { c } = useTheme();
    return (
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={name} size={size * 0.5} color={c.accentInk} />
        </View>
    );
}

function Chips({ heights, w = 9, gap = 2 }: { heights: [string, number][]; w?: number; gap?: number }) {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap }}>
            {heights.map(([col, h], i) => <View key={i} style={{ width: w, height: h, borderRadius: 2, backgroundColor: col }} />)}
        </View>
    );
}

/** A dark, rounded thumbnail; children are laid over it. */
function Thumb({ w, h, photo, dim = 0, children, style }: { w: number | `${number}%`; h: number; photo?: boolean; dim?: number; children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
    return (
        <View style={[{ width: w, height: h, borderRadius: 12, overflow: 'hidden' }, style]}>
            {photo ? <Image source={STACK_PHOTO} contentFit="cover" style={StyleSheet.absoluteFill} /> : <LinearGradient colors={DARK} style={StyleSheet.absoluteFill} />}
            {dim > 0 ? <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(12,12,22,${dim})` }]} /> : null}
            {children}
        </View>
    );
}

function PlayButton({ size = 26 }: { size?: number }) {
    return (
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="play" size={size * 0.45} color="#11142A" />
        </View>
    );
}

/** Lays out a mock built at `base` size, scaled to `width`. */
function Scaled({ base, width, children, style }: { base: { w: number; h: number }; width: number; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
    const s = width / base.w;
    return (
        <View style={[{ width, height: base.h * s }, style]}>
            <View style={{ position: 'absolute', width: base.w, height: base.h, left: (width - base.w) / 2, top: (base.h * s - base.h) / 2, transform: [{ scale: s }] }}>
                {children}
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- 01 welcome

const REEL = { w: 262, h: 380 };
const STORY = { w: 190, h: 320 };
const POSTER = { w: 170, h: 250 };

function ReelMock() {
    const player = (cards: [string, string], name: string, stack: string, eq: string, you: boolean) => (
        <View style={[mock.player, you && { borderColor: '#A08CFF', borderWidth: 1.5 }]}>
            <View style={{ flexDirection: 'row', gap: 3 }}>{cards.map((k) => <PlayingCard key={k} code={k} size="s" />)}</View>
            <View style={{ flex: 1 }}>
                <Text style={mock.name}>{name}</Text>
                <Text style={mock.meta}>{stack}</Text>
            </View>
            <Text style={[mock.eq, you && { color: '#34D27B' }]}>{eq}</Text>
        </View>
    );
    return (
        <LinearGradient colors={['#2A1F6B', '#0C0C16']} style={[mock.screen, { width: REEL.w, height: REEL.h }]}>
            <View style={mock.hook}><Text style={mock.hookText}>{copy.hook}</Text></View>
            <View style={mock.runout}>
                {player(['9c', 'As'], copy.opponent, '41k · 20 BB', '7%', false)}
                {player(['Ah', '5c'], poker.you, '30k · 15 BB', '93%', true)}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                    {['2s', '7c', '5d', 'Ts'].map((k) => <PlayingCard key={k} code={k} size="s" />)}
                    <View style={{ flex: 1 }} />
                    <Text style={mock.pot}>61k</Text>
                </View>
                <View style={mock.location}><Text style={mock.locationText}>King’s Resort, Rozvadov</Text></View>
            </View>
            <View style={mock.rail}>
                {([['heart', `${formatNumber(12.4)}k`], ['message', '318'], ['send', `${formatNumber(1.1)}k`]] as [IconName, string][]).map(([i, n]) => (
                    <View key={i} style={{ alignItems: 'center', gap: 2 }}>
                        <Icon name={i} size={20} color="#FFFFFF" />
                        <Text style={mock.railText}>{n}</Text>
                    </View>
                ))}
            </View>
            <View style={mock.caption}>
                <Text style={mock.handle}>@riverrat</Text>
                <Text style={mock.captionText}>{copy.caption}</Text>
            </View>
        </LinearGradient>
    );
}

function StoryMock() {
    return (
        <LinearGradient colors={['#1D3A2A', '#0B1610']} style={[mock.screen, { width: STORY.w, height: STORY.h }]}>
            <View style={{ position: 'absolute', left: 24, bottom: 120 }}>
                <Chips w={28} gap={6} heights={[[chipColor.white, 70], [chipColor.red, 92], [chipColor.green, 114], [chipColor.black, 70], [chipColor.yellow, 92]]} />
            </View>
            <View style={mock.sticker}>
                <Text style={mock.stickerLabel}>{copy.currentStack}</Text>
                <Text style={mock.stickerNum}>{formatNumber(30000)}</Text>
                <Text style={mock.stickerUp}>{`▲ ${formatNumber(13.7)}% · 61 BB`}</Text>
            </View>
        </LinearGradient>
    );
}

function PosterMock() {
    return (
        <View style={[mock.screen, { width: POSTER.w, height: POSTER.h, backgroundColor: '#0C0C16', padding: 14 }]}>
            <Text style={mock.posterTitle}>WSOP Main Event</Text>
            <Text style={mock.posterNum}>{formatNumber(68200)}</Text>
            <Svg width={170} height={110} viewBox="0 0 170 110" style={{ position: 'absolute', left: 0, top: 96 }}>
                <Path d="M0 90 C 18 84, 26 100, 44 72 S 70 76, 86 44 S 120 70, 136 30 S 158 8, 170 6" stroke="#A08CFF" strokeWidth={3} fill="none" strokeLinecap="round" />
            </Svg>
            <Text style={mock.posterBrand}>Poker Creator AI</Text>
        </View>
    );
}

/** `maxHeight` keeps the welcome screen, which doesn't scroll, inside small phones. */
export function WelcomeHero({ width, maxHeight }: { width: number; maxHeight: number }) {
    const { c, t } = useTheme();
    const reelW = Math.min(width * 0.57, ((maxHeight - 50) * REEL.w) / REEL.h);
    const reelH = reelW * (REEL.h / REEL.w);
    const sideW = reelW * 0.75;
    return (
        <View style={{ width, height: reelH + 50 }}>
            <Scaled base={STORY} width={sideW} style={{ position: 'absolute', left: -22, top: reelH * 0.2, transform: [{ rotate: '-7deg' }] }}><StoryMock /></Scaled>
            <Scaled base={POSTER} width={sideW} style={{ position: 'absolute', right: -22, top: reelH * 0.16, transform: [{ rotate: '7deg' }] }}><PosterMock /></Scaled>
            <Scaled base={REEL} width={reelW} style={{ position: 'absolute', left: (width - reelW) / 2, top: 0 }}><ReelMock /></Scaled>
            <View style={{ position: 'absolute', top: reelH + 16, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
                {copy.pills.map((p) => (
                    <View key={p} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle }}>
                        <Text style={[t.labelS, { color: c.textSecondary, fontSize: 12 }]}>{p}</Text>
                    </View>
                ))}
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- 02 great hands, no time

/** How long after the step mounts the bars start: once its slide-in (step-shell.tsx) has settled. */
const BARS_DELAY = 300;

export function TimeToPost() {
    const { c, t } = useTheme();
    const editing = useRef(new Animated.Value(0)).current;
    const app = useRef(new Animated.Value(0)).current;

    // Both posts start together: ours is done almost at once, the editing app's crawls on.
    // With Reduce Motion on, the bars are simply full.
    useEffect(() => {
        const run = Animated.parallel([
            Animated.timing(app, { toValue: 1, duration: 450, delay: BARS_DELAY, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
            Animated.timing(editing, { toValue: 1, duration: 2400, delay: BARS_DELAY, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
        ]);
        let cancelled = false;
        AccessibilityInfo.isReduceMotionEnabled()
            .catch(() => false)
            .then((reduce) => {
                if (cancelled) return;
                if (reduce) {
                    app.setValue(1);
                    editing.setValue(1);
                } else {
                    run.start();
                }
            });
        return () => {
            cancelled = true;
            run.stop();
        };
    }, [app, editing]);

    const bar = (label: string, value: string, fill: number, progress: Animated.Value, note: string, accent: boolean) => (
        <View style={{ gap: 8 }}>
            <View style={styles.between}>
                <Text style={t.labelM}>{label}</Text>
                <Text style={[t.numM, { fontSize: 15, color: accent ? c.accentInk : c.text }]}>{value}</Text>
            </View>
            <View style={{ height: 12, borderRadius: 6, backgroundColor: c.sunken, overflow: 'hidden' }}>
                <Animated.View
                    style={{
                        width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', `${fill * 100}%`] }),
                        height: 12, borderRadius: 6, backgroundColor: accent ? c.accent : c.textTertiary,
                    }}
                />
            </View>
            <Text style={[t.bodyS, { color: c.textTertiary }]}>{note}</Text>
        </View>
    );
    return (
        <Card style={{ gap: 18 }}>
            <Mono color={c.textTertiary}>{copy.timeToPost}</Mono>
            {bar(copy.inEditingApp, copy.editingTime, 0.98, editing, copy.editingSteps, false)}
            {bar(copy.withApp, copy.appTime, 0.05, app, copy.appSteps, true)}
        </Card>
    );
}

// ---------------------------------------------------------------- 03 boring clip in, great reel out

/** A note in the accent's soft tint, with an icon in front. */
function Hint({ icon, text }: { icon: IconName; text: string }) {
    const { c, t } = useTheme();
    return (
        <View style={[styles.row, { gap: 10, padding: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: c.accentSoft }]}>
            <Icon name={icon} size={18} color={c.accentInk} />
            <Text style={[t.labelS, { flex: 1, color: c.accentInk, lineHeight: 18 }]}>{text}</Text>
        </View>
    );
}

// A real hand from our own account (hand-clips and reel_drafts, 81e7c997…): the
// phone clip as filmed, and its reel in the default look, rendered on 2026-11-15 by
// the backend exporter (lib/reel-export renderReel, with the style kit the draft
// has since been put in taken off by applyKit) because the stored export from
// 2026-11-11 predates its suit font. Both are cut to the same 12.4 s (11.0–23.4 s:
// flop to the river and the win, no faces) at 432×768 without sound, so the two
// loop in step.
const EXAMPLE_CLIP = require('../../assets/video/onboarding-clip-before.mp4');
const EXAMPLE_REEL = require('../../assets/video/onboarding-clip-after.mp4');

/** A silent loop that leaves whatever the phone is playing alone. */
function Loop({ source, w, h }: { source: number; w: number; h: number }) {
    const player = useVideoPlayer(source, (p) => {
        p.loop = true;
        p.muted = true;
        p.audioMixingMode = 'mixWithOthers';
        p.play();
    });
    return (
        <View style={{ width: w, height: h, borderRadius: 16, overflow: 'hidden', backgroundColor: DARK[1] }}>
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsVideoFrameAnalysis={false} pointerEvents="none" />
        </View>
    );
}

/** The raw clip next to the reel made of it, playing side by side. */
export function ExampleVisual({ width }: { width: number }) {
    const { c, t } = useTheme();
    const arrowW = 28;
    const w = Math.min((width - arrowW) / 2, 150);
    const h = w * (16 / 9);
    const label = (title: string, sub: string) => (
        <View style={{ alignItems: 'center', gap: 4, marginTop: 10 }}>
            <Text style={[t.labelM, { color: c.textSecondary }]}>{title}</Text>
            <Mono color={c.textTertiary} size={10}>{sub}</Mono>
        </View>
    );
    return (
        <View style={{ gap: 14 }}>
            <View style={[styles.row, { justifyContent: 'center' }]}>
                <View style={{ alignItems: 'center' }}>
                    <Loop source={EXAMPLE_CLIP} w={w} h={h} />
                    {label(copy.yourClip, copy.rawClip)}
                </View>
                <View style={{ width: arrowW, height: h, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={[t.labelL, { color: c.textTertiary }]}>→</Text>
                </View>
                <View style={{ alignItems: 'center' }}>
                    <Loop source={EXAMPLE_REEL} w={w} h={h} />
                    {label(copy.ourExample, copy.finishedReel)}
                </View>
            </View>
            <Hint icon="sparkles" text={copy.readNote} />
        </View>
    );
}

// ---------------------------------------------------------------- 04 snap your stack at every break

export function SnapVisual() {
    const { c, t } = useTheme();
    const line = (label: string, right: React.ReactNode) => (
        <View style={styles.between}>
            <Text style={[t.bodyS, { fontSize: 14, color: c.textSecondary }]}>{label}</Text>
            {right}
        </View>
    );
    const breaks: [number, number][] = [[1, 12500], [2, 22000], [3, 30000]];
    return (
        <View style={{ gap: 10 }}>
            <Card style={{ paddingVertical: 14, gap: 10 }}>
                <View style={[styles.row, { gap: 12 }]}>
                    <Thumb w={40} h={56} style={{ borderRadius: 8 }}>
                        <View style={{ position: 'absolute', left: 6, bottom: 8 }}><Chips w={8} heights={[[chipColor.white, 22], [chipColor.red, 30], [chipColor.green, 36]]} /></View>
                    </Thumb>
                    <View style={{ flex: 1, gap: 2 }}>
                        <Text style={t.labelL}>{copy.breakAt(3, '17:40')}</Text>
                        <Mono color={c.textSecondary}>{copy.stackMeta}</Mono>
                    </View>
                    <Tag label={copy.counted} fg={c.positive} bg={c.positiveSoft} icon="check" />
                </View>
                <Divider />
                {line(copy.chips, (
                    <View style={[styles.row, { gap: 10 }]}>
                        {([[chipColor.white, 12], [chipColor.red, 9], [chipColor.green, 8], [chipColor.black, 5]] as [string, number][]).map(([col, n]) => (
                            <View key={col} style={[styles.row, { gap: 4 }]}>
                                <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: col, borderWidth: 1, borderColor: c.borderStrong }} />
                                <Text style={[t.numS, { fontFamily: font.monoMedium, fontSize: 12 }]}>×{n}</Text>
                            </View>
                        ))}
                    </View>
                ))}
                {line(copy.yourStack, (
                    <Text style={[t.numM, { fontSize: 14 }]}>{formatNumber(30000)}<Text style={{ color: c.textSecondary }}> · 61 BB</Text></Text>
                ))}
            </Card>
            <View style={{ flexDirection: 'row', gap: 8 }}>
                {breaks.map(([n, stack]) => {
                    const latest = n === breaks.length;
                    return (
                        <View key={n} style={{ flex: 1, gap: 4, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 14, backgroundColor: c.surface, borderWidth: latest ? 1.5 : 1, borderColor: latest ? c.accentInk : c.borderSubtle }}>
                            <Mono color={c.textTertiary} size={10}>{copy.breakN(n)}</Mono>
                            <Text style={[t.numM, { fontSize: 15 }]}>{formatNumber(stack)}</Text>
                        </View>
                    );
                })}
            </View>
            <Hint icon="shield" text={copy.security} />
            <Hint icon="instagram" text={copy.social} />
        </View>
    );
}

// ---------------------------------------------------------------- 05 your tournament in a timeline

export function TimelineVisual() {
    const { c, t } = useTheme();
    const items: [IconName, string, string, string][] = [
        ['film', copy.handReel, `${copy.level(4)} · 13:05`, copy.doubledUp],
        ['trending-up', copy.stackUpdate, `${copy.break} · 15:40`, formatNumber(68200)],
        ['image', copy.photo, `${copy.level(9)} · 17:20`, copy.featureTable],
        ['notebook', copy.note, `${copy.level(16)} · 22:10`, copy.finalTwo],
    ];
    const made = (title: string, preview: React.ReactNode, soon?: boolean) => (
        <View style={{ flex: 1, padding: 8, paddingBottom: 10, gap: 7, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle }}>
            {preview}
            <View style={[styles.between, { paddingLeft: 2 }]}>
                <Text style={[t.labelM, { fontFamily: font.sansSemiBold, fontSize: 14 }]}>{title}</Text>
                {soon ? <Mono color={c.amber} size={10}>{copy.soon}</Mono> : (
                    <View style={[styles.row, { gap: 3 }]}>
                        <Icon name="check" size={12} color={c.positive} />
                        <Mono color={c.positive} size={10}>{copy.ready}</Mono>
                    </View>
                )}
            </View>
        </View>
    );
    return (
        <View style={{ gap: 10 }}>
            <Card style={{ paddingVertical: 14, gap: 10 }}>
                <View style={styles.between}>
                    <Mono color={c.textTertiary}>{copy.event}</Mono>
                    <View style={[styles.row, { gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: c.negativeSoft }]}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.negative }} />
                        <Mono color={c.negative} size={10}>{copy.live}</Mono>
                    </View>
                </View>
                {items.map(([icon, kind, when, what]) => (
                    <React.Fragment key={kind}>
                        <Divider />
                        <View style={[styles.row, { gap: 12 }]}>
                            <IconChip name={icon} />
                            <View style={{ flex: 1, gap: 1 }}>
                                <Text style={[t.labelM, { fontFamily: font.sansSemiBold, fontSize: 14 }]}>{kind}</Text>
                                <Mono color={c.textTertiary} size={10}>{when}</Mono>
                            </View>
                            <Text style={[t.bodyS, { color: c.textSecondary }]}>{what}</Text>
                        </View>
                    </React.Fragment>
                ))}
            </Card>
            <View style={{ flexDirection: 'row', gap: 10 }}>
                {made(copy.dayRecap, (
                    <Thumb w="100%" h={62}>
                        <View style={{ position: 'absolute', left: 6, top: 6, flexDirection: 'row', flexWrap: 'wrap', width: 86, gap: 4 }}>
                            {[0, 1, 2, 3].map((i) => <Thumb key={i} w={38} h={23} photo style={{ borderRadius: 4 }} />)}
                        </View>
                        <View style={[mock.stamp, { right: 10, top: 12 }]}>
                            <Text style={mock.stampBig}>{copy.place}</Text>
                            <Text style={mock.stampSmall}>{copy.ofField}</Text>
                        </View>
                    </Thumb>
                ))}
                {made(copy.dayVlog, (
                    <Thumb w="100%" h={62} photo dim={0.45}>
                        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}><PlayButton /></View>
                        <Text style={{ position: 'absolute', left: 7, bottom: 5, fontFamily: font.monoMedium, fontSize: 9, color: '#FFFFFF' }}>3:40</Text>
                    </Thumb>
                ), true)}
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- 06 trial reminder

/** The lock screen two days before the trial ends, with the reminder the app schedules (services/trial.ts). */
export function LockScreenVisual({ width, date, title, body }: { width: number; date: string; title: string; body: string }) {
    return (
        <View style={{ width, height: 330, borderRadius: 28, overflow: 'hidden', backgroundColor: '#0C0C16' }}>
            <Image source={STACK_PHOTO} blurRadius={24} contentFit="cover" style={StyleSheet.absoluteFill} />
            <LinearGradient colors={['rgba(12,12,22,0.35)', 'rgba(42,31,107,0.75)']} style={StyleSheet.absoluteFill} />
            <View style={{ alignItems: 'center', paddingTop: 30 }}>
                <Text style={{ fontFamily: font.sansSemiBold, fontSize: 14, color: 'rgba(255,255,255,0.85)' }}>{date}</Text>
                <Text style={{ fontFamily: font.display, fontSize: 64, lineHeight: 70, letterSpacing: -2, color: '#FFFFFF' }}>9:41</Text>
            </View>
            <View style={{ position: 'absolute', left: 12, right: 12, bottom: 28 }}>
                {/* An older notification, peeking out from under the new one. */}
                <View style={{ position: 'absolute', left: 10, right: 10, bottom: -12, height: 40, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.4)' }} />
                <View style={lock.note}>
                <View style={lock.appIcon}><Icon name="sparkles" size={20} color="#FFFFFF" /></View>
                <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.between}>
                        <Text style={[lock.small, { fontFamily: font.sansSemiBold }]}>Poker Creator AI</Text>
                        <Text style={[lock.small, { color: '#8E93A8' }]}>{copy.now}</Text>
                    </View>
                    <Text style={lock.title}>{title}</Text>
                    <Text style={lock.body}>{body}</Text>
                </View>
                </View>
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- styles

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center' },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});

const mock = StyleSheet.create({
    screen: { borderRadius: 28, overflow: 'hidden' },
    hook: { position: 'absolute', left: 22, right: 22, top: 26, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: VIOLET },
    hookText: { fontFamily: font.display, fontSize: 20, lineHeight: 24, color: '#FFFFFF', textAlign: 'center' },
    runout: { position: 'absolute', left: 12, top: 104, width: 204, gap: 6, padding: 9, borderRadius: 14, backgroundColor: 'rgba(10,10,10,0.82)' },
    player: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 5, borderRadius: 9, backgroundColor: 'rgba(255,255,255,0.05)' },
    name: { fontFamily: font.sansSemiBold, fontSize: 12, color: '#F3F3FA' },
    meta: { fontFamily: font.mono, fontSize: 8, color: '#8B8EA8' },
    eq: { fontFamily: font.monoMedium, fontSize: 14, color: '#F3F3FA' },
    pot: { fontFamily: font.monoMedium, fontSize: 18, color: '#F3F3FA' },
    location: { borderRadius: 5, backgroundColor: VIOLET, paddingVertical: 4, paddingHorizontal: 6 },
    locationText: { fontFamily: font.sansSemiBold, fontSize: 9, color: '#FFFFFF' },
    rail: { position: 'absolute', right: 10, top: 140, gap: 12 },
    railText: { fontFamily: font.sansSemiBold, fontSize: 10, color: '#FFFFFF' },
    caption: { position: 'absolute', left: 14, bottom: 14, gap: 2 },
    handle: { fontFamily: font.display, fontSize: 11, color: '#FFFFFF' },
    captionText: { fontFamily: font.sans, fontSize: 10, color: 'rgba(255,255,255,0.85)' },
    sticker: { position: 'absolute', left: 16, bottom: 22, padding: 10, borderRadius: 12, backgroundColor: 'rgba(10,10,10,0.75)' },
    stickerLabel: { fontFamily: font.monoMedium, fontSize: 8, letterSpacing: 0.8, color: '#A7A9C0' },
    stickerNum: { fontFamily: font.monoMedium, fontSize: 30, lineHeight: 34, color: '#FFFFFF' },
    stickerUp: { fontFamily: font.monoMedium, fontSize: 10, color: '#34D27B' },
    posterTitle: { fontFamily: font.display, fontSize: 16, color: '#FFFFFF' },
    posterNum: { fontFamily: font.monoMedium, fontSize: 22, color: '#A08CFF', marginTop: 4 },
    posterBrand: { position: 'absolute', right: 12, bottom: 12, fontFamily: font.sansSemiBold, fontSize: 9, color: '#A08CFF' },
    stamp: { position: 'absolute', alignItems: 'center', paddingVertical: 4, paddingHorizontal: 7, borderRadius: 8, backgroundColor: VIOLET, transform: [{ rotate: '6deg' }] },
    stampBig: { fontFamily: font.display, fontSize: 12, lineHeight: 13, color: '#FFFFFF' },
    stampSmall: { fontFamily: font.monoMedium, fontSize: 8, color: 'rgba(255,255,255,0.85)' },
});

const lock = StyleSheet.create({
    note: { flexDirection: 'row', gap: 12, padding: 12, paddingRight: 14, borderRadius: 22, backgroundColor: '#F5F6FA' },
    appIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: VIOLET, alignItems: 'center', justifyContent: 'center' },
    small: { fontFamily: font.sans, fontSize: 13, lineHeight: 16, color: '#565B73' },
    title: { fontFamily: font.sansSemiBold, fontSize: 15, lineHeight: 19, color: '#11142A' },
    body: { fontFamily: font.sans, fontSize: 13, lineHeight: 17, color: '#565B73' },
});

