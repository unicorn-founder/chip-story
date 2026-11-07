// components/onboarding/visuals.tsx
//
// The pictures inside each onboarding step (Figma "Onboarding v4 — Poker
// Creator AI", page "Onboarding v3 — Poker Creator (draft)", row at y=1200),
// drawn in code so they follow the light/dark theme and scale with the screen.
// Each takes the width it should fill. The phone-screen mockups inside them
// (reels, posters, the lock screen) stay dark in both themes, as on the site.

import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import { chipColor, font } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { PlayingCard } from '@/components/hand/playing-card';
import { onColor } from '@/lib/hand/style';
import type { Blocker } from '@/services/onboarding';

export const STACK_PHOTO = require('../../assets/images/onboarding-stacks.jpg');

const RED = '#E5484D';
const VIOLET = '#6A4BF0';
const DARK = ['#24244A', '#0C0C16'] as const;
/** The default look's colours: the Poker Creator preset (lib/hand/style.ts). */
export const DEFAULT_LOOK = { primary: '#7C5CFF', secondary: '#FFFFFF' };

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
            <View style={mock.hook}><Text style={mock.hookText}>93% … and then the river</Text></View>
            <View style={mock.runout}>
                {player(['9c', 'As'], 'Opponent', '41k · 20 BB', '7%', false)}
                {player(['Ah', '5c'], 'You', '30k · 15 BB', '93%', true)}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                    {['2s', '7c', '5d', 'Ts'].map((k) => <PlayingCard key={k} code={k} size="s" />)}
                    <View style={{ flex: 1 }} />
                    <Text style={mock.pot}>61k</Text>
                </View>
                <View style={mock.location}><Text style={mock.locationText}>King’s Resort, Rozvadov</Text></View>
            </View>
            <View style={mock.rail}>
                {([['heart', '12.4k'], ['message', '318'], ['send', '1.1k']] as [IconName, string][]).map(([i, n]) => (
                    <View key={i} style={{ alignItems: 'center', gap: 2 }}>
                        <Icon name={i} size={20} color="#FFFFFF" />
                        <Text style={mock.railText}>{n}</Text>
                    </View>
                ))}
            </View>
            <View style={mock.caption}>
                <Text style={mock.handle}>@riverrat</Text>
                <Text style={mock.captionText}>32% preflop. Then the river 😮‍💨</Text>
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
                <Text style={mock.stickerLabel}>CURRENT STACK</Text>
                <Text style={mock.stickerNum}>30,000</Text>
                <Text style={mock.stickerUp}>▲ 13.7% · 61 BB</Text>
            </View>
        </LinearGradient>
    );
}

function PosterMock() {
    return (
        <View style={[mock.screen, { width: POSTER.w, height: POSTER.h, backgroundColor: '#0C0C16', padding: 14 }]}>
            <Text style={mock.posterTitle}>WSOP Main Event</Text>
            <Text style={mock.posterNum}>68,200</Text>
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
                {['Hand reels', 'Stack updates', 'Recaps', 'Vlogs'].map((p) => (
                    <View key={p} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle }}>
                        <Text style={[t.labelS, { color: c.textSecondary, fontSize: 12 }]}>{p}</Text>
                    </View>
                ))}
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- 02 problem

export function ProblemMoments() {
    const { c, t } = useTheme();
    const moments = [['LEVEL 4', 'Doubled up with A-5'], ['LEVEL 9', '93% to 0% on the river'], ['BREAK', 'Stack at 68,200, 61 BB'], ['LEVEL 16', 'Final two tables']];
    return (
        <Card>
            <View style={styles.between}>
                <Mono color={c.textTertiary}>LAST NIGHT · KING’S RESORT</Mono>
                <Mono color={c.textTertiary}>4 MOMENTS</Mono>
            </View>
            {moments.map(([when, what]) => (
                <React.Fragment key={when}>
                    <Divider />
                    <View style={[styles.row, { gap: 8 }]}>
                        <View style={{ width: 66 }}><Mono color={c.textTertiary} size={10}>{when}</Mono></View>
                        <Text style={[t.labelM, { flex: 1, fontSize: 14 }]}>{what}</Text>
                        <Tag label="Not posted" fg={c.amber} bg={c.amberSoft} />
                    </View>
                </React.Fragment>
            ))}
            <Divider />
            <View style={[styles.row, { gap: 10 }]}>
                <Icon name="image" size={18} color={c.textTertiary} />
                <Text style={[t.bodyS, { flex: 1, color: c.textSecondary }]}>14 clips sitting in your camera roll</Text>
                <Mono color={c.amber}>0 POSTED</Mono>
            </View>
        </Card>
    );
}

// ---------------------------------------------------------------- 04 insight

export const BLOCKER_FIX: Record<Blocker, { said: string; fix: string }> = {
    editing: { said: 'Editing takes too long', fix: 'Auto edit' },
    details: { said: 'Getting the details right', fix: 'AI reads cards and chips' },
    ideas: { said: 'Not sure what to post', fix: 'Ready-made formats' },
    busy: { said: 'I’m busy playing', fix: 'Built as you play' },
};

export function InsightVisual({ blockers }: { blockers: Blocker[] }) {
    const { c, t } = useTheme();
    const bar = (label: string, value: string, fill: number, note: string, accent: boolean) => (
        <View style={{ gap: 8 }}>
            <View style={styles.between}>
                <Text style={t.labelM}>{label}</Text>
                <Text style={[t.numM, { fontSize: 15, color: accent ? c.accentInk : c.text }]}>{value}</Text>
            </View>
            <View style={{ height: 12, borderRadius: 6, backgroundColor: c.sunken, overflow: 'hidden' }}>
                <View style={{ width: `${fill * 100}%`, height: 12, borderRadius: 6, backgroundColor: accent ? c.accent : c.textTertiary }} />
            </View>
            <Text style={[t.bodyS, { color: c.textTertiary }]}>{note}</Text>
        </View>
    );
    return (
        <View style={{ gap: 14 }}>
            <View style={{ gap: 8 }}>
                {blockers.map((b) => (
                    <View key={b} style={[styles.row, { backgroundColor: c.surface, borderColor: c.borderSubtle, borderWidth: 1, borderRadius: 14, paddingVertical: 11, paddingLeft: 14, paddingRight: 10, gap: 8 }]}>
                        <Text style={[t.bodyS, { flex: 1, fontSize: 14, color: c.textTertiary, textDecorationLine: 'line-through' }]}>{BLOCKER_FIX[b].said}</Text>
                        <Icon name="chevron-right" size={16} color={c.textTertiary} />
                        <Tag label={BLOCKER_FIX[b].fix} fg={c.accentInk} bg={c.accentSoft} icon="sparkles" />
                    </View>
                ))}
            </View>
            <Card style={{ gap: 18 }}>
                <Mono color={c.textTertiary}>TIME TO MAKE ONE POST</Mono>
                {bar('In an editing app', '2 h+', 0.98, 'Cut · type in cards and counts · graphics', false)}
                {bar('With Poker Creator AI', '2 min', 0.05, 'Film or snap · check · post', true)}
            </Card>
        </View>
    );
}

// ---------------------------------------------------------------- 05 formats

function FormatPreview({ kind }: { kind: string }) {
    const recap = (
        <>
            <View style={{ position: 'absolute', left: 6, top: 6, flexDirection: 'row', flexWrap: 'wrap', width: 86, gap: 4 }}>
                {[0, 1, 2, 3].map((i) => <Thumb key={i} w={38} h={23} photo style={{ borderRadius: 4 }} />)}
            </View>
            <View style={[mock.stamp, { right: 10, top: 12 }]}>
                <Text style={mock.stampBig}>23rd</Text>
                <Text style={mock.stampSmall}>of 412</Text>
            </View>
        </>
    );
    switch (kind) {
        case 'reels':
            return (
                <Thumb w="100%" h={62}>
                    <View style={[mock.hook, { left: 8, top: 8, right: undefined, paddingVertical: 3, paddingHorizontal: 6, borderRadius: 6 }]}>
                        <Text style={{ fontFamily: font.display, fontSize: 9, color: '#FFFFFF' }}>93% … the river</Text>
                    </View>
                    <View style={{ position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', gap: 3 }}>
                        {['Ah', '5c', '2s', '7c', '5d'].map((k) => <PlayingCard key={k} code={k} size="xs" />)}
                    </View>
                    <Text style={[mock.pot, { position: 'absolute', right: 10, bottom: 10, fontSize: 11, color: '#34D27B' }]}>61k</Text>
                </Thumb>
            );
        case 'stacks':
            return (
                <Thumb w="100%" h={62}>
                    <View style={{ position: 'absolute', left: 8, bottom: 8 }}>
                        <Chips heights={[[chipColor.white, 26], [chipColor.red, 36], [chipColor.green, 44], [chipColor.black, 30], [chipColor.yellow, 22]]} />
                    </View>
                    <View style={{ position: 'absolute', left: 72, top: 16 }}>
                        <Text style={{ fontFamily: font.monoMedium, fontSize: 13, color: '#FFFFFF' }}>30,000</Text>
                        <Text style={{ fontFamily: font.monoMedium, fontSize: 9, color: '#34D27B' }}>▲ 61 BB</Text>
                    </View>
                </Thumb>
            );
        case 'recaps':
            return <Thumb w="100%" h={62}>{recap}</Thumb>;
        case 'vlogs':
            return (
                <Thumb w="100%" h={62} photo dim={0.45}>
                    <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}><PlayButton /></View>
                    <Text style={{ position: 'absolute', left: 7, bottom: 5, fontFamily: font.monoMedium, fontSize: 8, color: '#FFFFFF' }}>DAY 1 · 3:40</Text>
                </Thumb>
            );
        case 'posters':
            return (
                <Thumb w="100%" h={62}>
                    <Text style={{ position: 'absolute', left: 8, top: 6, fontFamily: font.monoMedium, fontSize: 11, color: '#FFFFFF' }}>68,200</Text>
                    <Svg width="100%" height={36} viewBox="0 0 124 36" preserveAspectRatio="none" style={{ position: 'absolute', left: 0, bottom: 4 }}>
                        <Path d="M4 32 C 16 28, 22 34, 32 24 S 50 26, 60 14 S 84 20, 96 10 S 114 4, 122 2" stroke="#A08CFF" strokeWidth={1.6} fill="none" />
                    </Svg>
                </Thumb>
            );
        default:
            return (
                <Thumb w="100%" h={62} photo>
                    <View style={[mock.storySticker, { left: 30, top: 20 }]}><Text style={mock.storyStickerText}>Final table!</Text></View>
                </Thumb>
            );
    }
}

export function FormatsGrid({ width }: { width: number }) {
    const { c, t } = useTheme();
    const tiles: [string, string, string, boolean?][] = [
        ['reels', 'Hand reels', 'FROM A CLIP'], ['stacks', 'Stack updates', 'FROM ONE PHOTO'],
        ['recaps', 'Tournament recaps', 'FROM YOUR DAY'], ['vlogs', 'Vlogs', 'FROM YOUR CLIPS', true],
        ['posters', 'Chart posters', 'FROM YOUR COUNTS'], ['stories', 'Stories', 'FROM ANY MOMENT'],
    ];
    const tileW = (width - 10) / 2;
    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {tiles.map(([kind, title, from, soon]) => (
                <View key={kind} style={{ width: tileW, padding: 8, paddingBottom: 10, gap: 7, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle }}>
                    <FormatPreview kind={kind} />
                    <View style={{ paddingLeft: 2, gap: 1 }}>
                        <View style={[styles.row, { gap: 6 }]}>
                            <Text style={[t.labelM, { fontFamily: font.sansSemiBold, fontSize: 14 }]} numberOfLines={1}>{title}</Text>
                            {soon ? <Mono color={c.amber} size={9}>SOON</Mono> : null}
                        </View>
                        <Mono color={c.textTertiary} size={10}>{from}</Mono>
                    </View>
                </View>
            ))}
        </View>
    );
}

// ---------------------------------------------------------------- 06 read

export function ReadVisual() {
    const { c, t } = useTheme();
    const meta = (thumb: React.ReactNode, title: string, sub: string, done: string) => (
        <View style={[styles.row, { gap: 12 }]}>
            {thumb}
            <View style={{ flex: 1, gap: 2 }}>
                <Text style={t.labelL}>{title}</Text>
                <Mono color={c.textSecondary}>{sub}</Mono>
            </View>
            <Tag label={done} fg={c.positive} bg={c.positiveSoft} icon="check" />
        </View>
    );
    const line = (label: string, right: React.ReactNode) => (
        <View style={styles.between}>
            <Text style={[t.bodyS, { fontSize: 14, color: c.textSecondary }]}>{label}</Text>
            {right}
        </View>
    );
    return (
        <View style={{ gap: 10 }}>
            <Card style={{ paddingVertical: 14, gap: 10 }}>
                {meta(
                    <Thumb w={40} h={56} style={{ borderRadius: 8, alignItems: 'center', justifyContent: 'center' }}><Icon name="play" size={16} color="#FFFFFF" /></Thumb>,
                    'All-in, Rozvadov', '0:48 · READ IN 41 S', 'Read',
                )}
                <Divider />
                {line('Hands', (
                    <View style={[styles.row, { gap: 4 }]}>
                        <PlayingCard code="Ah" size="s" /><PlayingCard code="5c" size="s" />
                        <Text style={[t.labelS, { color: c.textTertiary, marginHorizontal: 2 }]}>vs</Text>
                        <PlayingCard code="As" size="s" /><PlayingCard code="9c" size="s" />
                    </View>
                ))}
                {line('Your equity', (
                    <Text style={[t.numS, { fontFamily: font.monoMedium, color: c.text }]}>
                        32% → 85% → 93% → <Text style={{ color: RED }}>0%</Text>
                    </Text>
                ))}
            </Card>
            <Card style={{ paddingVertical: 14, gap: 10 }}>
                {meta(
                    <Thumb w={40} h={56} style={{ borderRadius: 8 }}>
                        <View style={{ position: 'absolute', left: 6, bottom: 8 }}><Chips w={8} heights={[[chipColor.white, 22], [chipColor.red, 30], [chipColor.green, 36]]} /></View>
                    </Thumb>,
                    'Stack at the break', '5 STACKS · 34 CHIPS', 'Counted',
                )}
                <Divider />
                {line('Chips', (
                    <View style={[styles.row, { gap: 10 }]}>
                        {([[chipColor.white, 12], [chipColor.red, 9], [chipColor.green, 8], [chipColor.black, 5]] as [string, number][]).map(([col, n]) => (
                            <View key={col} style={[styles.row, { gap: 4 }]}>
                                <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: col, borderWidth: 1, borderColor: c.borderStrong }} />
                                <Text style={[t.numS, { fontFamily: font.monoMedium, fontSize: 12 }]}>×{n}</Text>
                            </View>
                        ))}
                    </View>
                ))}
                {line('Your stack', (
                    <Text style={[t.numM, { fontSize: 14 }]}>30,000<Text style={{ color: c.textSecondary }}> · 61 BB</Text></Text>
                ))}
            </Card>
            <View style={[styles.row, { gap: 10, padding: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: c.accentSoft }]}>
                <Icon name="sparkles" size={18} color={c.accentInk} />
                <Text style={[t.labelS, { flex: 1, color: c.accentInk, lineHeight: 18 }]}>Not sure about a card or a chip? We flag it, and you fix it in a tap.</Text>
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- 07 timeline

export function TimelineVisual() {
    const { c, t } = useTheme();
    const items: [IconName, string, string, string][] = [
        ['film', 'Hand reel', 'LEVEL 4 · 13:05', 'Doubled up'],
        ['trending-up', 'Stack update', 'BREAK · 15:40', '68,200'],
        ['image', 'Photo', 'LEVEL 9 · 17:20', 'The feature table'],
        ['notebook', 'Note', 'LEVEL 16 · 22:10', 'Final two tables'],
    ];
    const made = (title: string, preview: React.ReactNode, soon?: boolean) => (
        <View style={{ flex: 1, padding: 8, paddingBottom: 10, gap: 7, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle }}>
            {preview}
            <View style={[styles.between, { paddingLeft: 2 }]}>
                <Text style={[t.labelM, { fontFamily: font.sansSemiBold, fontSize: 14 }]}>{title}</Text>
                {soon ? <Mono color={c.amber} size={10}>SOON</Mono> : (
                    <View style={[styles.row, { gap: 3 }]}>
                        <Icon name="check" size={12} color={c.positive} />
                        <Mono color={c.positive} size={10}>READY</Mono>
                    </View>
                )}
            </View>
        </View>
    );
    return (
        <View style={{ gap: 10 }}>
            <Card style={{ paddingVertical: 14, gap: 10 }}>
                <View style={styles.between}>
                    <Mono color={c.textTertiary}>WSOP CIRCUIT · DAY 1</Mono>
                    <View style={[styles.row, { gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: c.negativeSoft }]}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.negative }} />
                        <Mono color={c.negative} size={10}>LIVE</Mono>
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
                {made('Day 1 recap', <FormatPreview kind="recaps" />)}
                {made('Day 1 vlog', (
                    <Thumb w="100%" h={62} photo dim={0.45}>
                        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}><PlayButton /></View>
                        <Text style={{ position: 'absolute', left: 7, bottom: 5, fontFamily: font.monoMedium, fontSize: 9, color: '#FFFFFF' }}>3:40</Text>
                    </Thumb>
                ), true)}
            </View>
        </View>
    );
}

// ---------------------------------------------------------------- 10 is this you?

export type ConfirmState = 'loading' | 'found' | 'missing';

export function ConfirmVisual({ state, handle, platformName, avatar, colors }: {
    state: ConfirmState;
    handle: string;
    platformName: string;
    avatar: string | null;
    colors: { primary: string; secondary: string | null; name: string } | null;
}) {
    const { c, t } = useTheme();
    if (state === 'loading') {
        return (
            <Card style={{ alignItems: 'center', paddingVertical: 36, gap: 14 }}>
                <ActivityIndicator color={c.accentInk} />
                <Text style={[t.bodyM, { color: c.textSecondary, textAlign: 'center' }]}>{`Looking for @${handle} on ${platformName}…`}</Text>
            </Card>
        );
    }
    const look = colors ?? { ...DEFAULT_LOOK, name: 'Poker Creator' };
    const swatches = [look.primary, look.secondary].filter((x): x is string => !!x);
    const ink = onColor(look.primary);
    return (
        <View style={{ gap: 14 }}>
            <Card style={[styles.row, { paddingVertical: 12, paddingHorizontal: 14, gap: 12 }]}>
                {avatar ? (
                    <Image source={{ uri: avatar }} style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: look.primary }} />
                ) : (
                    <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.raised, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.borderStrong, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name="image" size={24} color={c.textTertiary} />
                    </View>
                )}
                <View style={{ flex: 1, gap: 2 }}>
                    <Text style={t.titleM} numberOfLines={1}>{`@${handle}`}</Text>
                    <Mono color={c.textTertiary} size={10}>{platformName.toUpperCase()}</Mono>
                </View>
            </Card>
            <Mono color={c.textTertiary}>{colors ? 'YOUR LOOK, FROM YOUR PHOTO' : avatar ? 'NO CLEAR COLOURS IN IT, SO THE DEFAULT LOOK' : 'UNTIL THEN, THE DEFAULT LOOK'}</Mono>
            <Card style={[styles.row, { padding: 12, paddingRight: 14, gap: 14 }]}>
                <Thumb w={92} h={140} photo dim={0.25}>
                    <View style={{ position: 'absolute', left: 7, top: 8, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, backgroundColor: look.primary }}>
                        <Text style={{ fontFamily: font.display, fontSize: 9, color: ink }}>Doubled up 🔥</Text>
                    </View>
                    <View style={{ position: 'absolute', left: 7, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingLeft: 4, paddingRight: 7, borderRadius: 8, backgroundColor: look.primary }}>
                        {avatar ? <Image source={{ uri: avatar }} style={{ width: 14, height: 14, borderRadius: 7 }} /> : <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: ink }} />}
                        <Text style={{ fontFamily: font.display, fontSize: 9, color: ink, maxWidth: 56 }} numberOfLines={1}>{`@${handle}`}</Text>
                    </View>
                </Thumb>
                <View style={{ flex: 1, gap: 8 }}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                        {swatches.map((s) => <View key={s} style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: s, borderWidth: 1, borderColor: c.borderStrong }} />)}
                    </View>
                    <Text style={[t.titleM, { fontSize: 16 }]}>{look.name}</Text>
                    <Text style={[t.bodyS, { color: c.textSecondary }]}>
                        {colors ? 'The main colours in your photo, on your plates, captions and end card.' : 'Violet and white. Add a photo with some colour and its colours replace these.'}
                    </Text>
                </View>
            </Card>
        </View>
    );
}

// ---------------------------------------------------------------- 11 notifications

export function LockScreenVisual({ width }: { width: number }) {
    return (
        <View style={{ width, height: 330, borderRadius: 28, overflow: 'hidden', backgroundColor: '#0C0C16' }}>
            <Image source={STACK_PHOTO} blurRadius={24} contentFit="cover" style={StyleSheet.absoluteFill} />
            <LinearGradient colors={['rgba(12,12,22,0.35)', 'rgba(42,31,107,0.75)']} style={StyleSheet.absoluteFill} />
            <View style={{ alignItems: 'center', paddingTop: 30 }}>
                <Text style={{ fontFamily: font.sansSemiBold, fontSize: 14, color: 'rgba(255,255,255,0.85)' }}>Saturday 8 November</Text>
                <Text style={{ fontFamily: font.display, fontSize: 64, lineHeight: 70, letterSpacing: -2, color: '#FFFFFF' }}>22:14</Text>
            </View>
            <View style={{ position: 'absolute', left: 12, right: 12, bottom: 40 }}>
                {/* An older notification, peeking out from under the new one. */}
                <View style={{ position: 'absolute', left: 10, right: 10, bottom: -12, height: 40, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.4)' }} />
                <View style={lock.note}>
                <View style={lock.appIcon}><Icon name="sparkles" size={20} color="#FFFFFF" /></View>
                <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.between}>
                        <Text style={[lock.small, { fontFamily: font.sansSemiBold }]}>Poker Creator AI</Text>
                        <Text style={[lock.small, { color: '#8E93A8' }]}>now</Text>
                    </View>
                    <Text style={lock.title}>Your hand reel is ready 🎬</Text>
                    <Text style={lock.body}>The all-in from Rozvadov is cut, with the runout. Tap to post.</Text>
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
    storySticker: { position: 'absolute', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: chipColor.yellow, transform: [{ rotate: '-5deg' }] },
    storyStickerText: { fontFamily: font.display, fontSize: 10, color: '#11142A' },
});

const lock = StyleSheet.create({
    note: { flexDirection: 'row', gap: 12, padding: 12, paddingRight: 14, borderRadius: 22, backgroundColor: '#F5F6FA' },
    appIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: VIOLET, alignItems: 'center', justifyContent: 'center' },
    small: { fontFamily: font.sans, fontSize: 13, lineHeight: 16, color: '#565B73' },
    title: { fontFamily: font.sansSemiBold, fontSize: 15, lineHeight: 19, color: '#11142A' },
    body: { fontFamily: font.sans, fontSize: 13, lineHeight: 17, color: '#565B73' },
});

