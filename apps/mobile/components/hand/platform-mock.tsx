// components/hand/platform-mock.tsx
//
// What a platform draws over a posted reel, mocked up on the reel's 360×640
// canvas so the editor can show the reel as it will look in Instagram Reels,
// Instagram Stories or TikTok: the header or tabs, the button column, the
// username, caption and audio rows, the progress and reply bars. Generic
// shapes and icons in white — no logos, no bitmaps of the apps — laid inside
// the zones lib/hand/platforms defines, so the mock and the coverage check
// agree. Zones a layer runs into are tinted red. Preview only: never exported.

import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Icon, type IconName } from '@/components/cs/icon';
import { CANVAS_H, CANVAS_W } from '@/components/hand/reel-overlay';
import { platformOf, type PlatformId, type Zone } from '@/lib/hand/platforms';
import { t } from '@/lib/i18n';

const WHITE = '#FFFFFF';
const DIM = 'rgba(255,255,255,0.72)';
const SHADOW = { textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 };

export function PlatformMock({ platform, hot = [] }: {
    platform: PlatformId;
    /** Ids of this platform's zones a layer runs into: tinted red. */
    hot?: string[];
}) {
    const p = platformOf(platform);
    const Body = { 'ig-reels': Reels, 'ig-stories': Stories, tiktok: TikTok }[platform];
    return (
        <View style={s.canvas} pointerEvents="none">
            <LinearGradient colors={['rgba(0,0,0,0.28)', 'transparent']} style={[s.fade, { top: 0, height: 90 }]} />
            <LinearGradient colors={['transparent', 'rgba(0,0,0,0.5)']} style={[s.fade, { bottom: 0, height: 190 }]} />
            {p.zones.filter((z) => hot.includes(z.id)).map((z) => <View key={z.id} style={[s.hot, box(z)]} />)}
            <Body />
        </View>
    );
}

/** A zone's box on the canvas. */
const box = (z: Zone): ViewStyle => ({ left: z.x * CANVAS_W, top: z.y * CANVAS_H, width: z.w * CANVAS_W, height: z.h * CANVAS_H });

const Bar = ({ w, style }: { w: number; style?: ViewStyle }) => <View style={[s.bar, { width: w }, style]} />;

function Button({ icon, count, size = 27 }: { icon: IconName; count?: string; size?: number }) {
    return (
        <View style={s.button}>
            <Icon name={icon} size={size} color={WHITE} />
            {count ? <Text style={[s.count, SHADOW]}>{count}</Text> : null}
        </View>
    );
}

const Avatar = ({ size, style }: { size: number; style?: ViewStyle }) => (
    <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.35)', borderWidth: 1.5, borderColor: WHITE }, style]} />
);

/** The bottom tab bar both apps put under a full-screen video. */
function TabBar({ icons, middle }: { icons: IconName[]; middle?: React.ReactNode }) {
    return (
        <View style={s.tabs}>
            {icons.map((ic, i) => (i === 2 && middle ? <React.Fragment key={i}>{middle}</React.Fragment> : <Icon key={i} name={ic} size={21} color={WHITE} />))}
        </View>
    );
}

function Reels() {
    return (
        <>
            <View style={[s.row, { position: 'absolute', top: 30, left: 16, right: 16, justifyContent: 'space-between' }]}>
                <View style={[s.row, { gap: 4 }]}>
                    <Text style={[s.title, SHADOW]}>Reels</Text>
                    <Icon name="chevron-down" size={16} color={WHITE} />
                </View>
                <Icon name="camera" size={22} color={WHITE} />
            </View>
            <View style={[s.column, { left: 314, top: 318 }]}>
                <Button icon="heart" count="12.4K" />
                <Button icon="message" count="318" />
                <Button icon="send" count="1,204" />
                <Button icon="more" size={22} />
                <View style={s.audio} />
            </View>
            <View style={{ position: 'absolute', left: 14, right: 60, top: 512, gap: 7 }}>
                <View style={[s.row, { gap: 8 }]}>
                    <Avatar size={26} />
                    <Bar w={74} style={{ height: 8 }} />
                    <View style={s.follow}><Text style={s.followText}>{t.hand.mock.follow}</Text></View>
                </View>
                <Bar w={220} />
                <View style={[s.row, { gap: 6 }]}>
                    <Icon name="music" size={11} color={WHITE} />
                    <Bar w={110} style={{ height: 5, opacity: 0.8 }} />
                </View>
            </View>
            <TabBar icons={['home', 'search', 'plus', 'film', 'user']} middle={<View style={s.plusSquare}><Icon name="plus" size={15} color={WHITE} /></View>} />
        </>
    );
}

function Stories() {
    return (
        <>
            <View style={[s.row, { position: 'absolute', top: 10, left: 8, right: 8, gap: 3 }]}>
                {[1, 0.4, 0.4].map((o, i) => <View key={i} style={[s.progress, { opacity: o }]} />)}
            </View>
            <View style={[s.row, { position: 'absolute', top: 22, left: 12, right: 12, gap: 8 }]}>
                <Avatar size={28} />
                <Bar w={70} style={{ height: 8 }} />
                <Text style={[s.small, { color: DIM }]}>{t.hand.mock.ago}</Text>
                <View style={{ flex: 1 }} />
                <Icon name="more" size={20} color={WHITE} />
                <Icon name="close" size={22} color={WHITE} />
            </View>
            <View style={[s.row, { position: 'absolute', left: 12, right: 12, top: 584, gap: 14 }]}>
                <View style={s.reply}><Text style={[s.small, { color: DIM }]}>{t.hand.mock.sendMessage}</Text></View>
                <Icon name="heart" size={24} color={WHITE} />
                <Icon name="send" size={23} color={WHITE} />
            </View>
        </>
    );
}

function TikTok() {
    return (
        <>
            <View style={[s.row, { position: 'absolute', top: 26, left: 14, right: 14, justifyContent: 'space-between' }]}>
                <Text style={[s.live, SHADOW]}>{t.hand.mock.live}</Text>
                <View style={[s.row, { gap: 16 }]}>
                    <Text style={[s.tab, { color: DIM }, SHADOW]}>{t.hand.mock.following}</Text>
                    <View style={{ alignItems: 'center', gap: 3 }}>
                        <Text style={[s.tab, SHADOW]}>{t.hand.mock.forYou}</Text>
                        <View style={s.underline} />
                    </View>
                </View>
                <Icon name="search" size={21} color={WHITE} />
            </View>
            <View style={[s.column, { left: 312, top: 244, gap: 16 }]}>
                <View style={{ alignItems: 'center', marginBottom: 4 }}>
                    <Avatar size={38} />
                    <View style={s.plusDot}><Icon name="plus" size={10} color={WHITE} /></View>
                </View>
                <Button icon="heart" count="84.1K" />
                <Button icon="message" count="1,024" />
                <Button icon="bookmark" count="5,310" />
                <Button icon="share" count="2,281" />
                <View style={s.disc} />
            </View>
            <View style={{ position: 'absolute', left: 14, right: 64, top: 506, gap: 7 }}>
                <Bar w={90} style={{ height: 9 }} />
                <Bar w={230} />
                <Bar w={170} />
                <View style={[s.row, { gap: 6 }]}>
                    <Icon name="music" size={11} color={WHITE} />
                    <Bar w={120} style={{ height: 5, opacity: 0.8 }} />
                </View>
            </View>
            <TabBar icons={['home', 'users', 'plus', 'message', 'user']} middle={<View style={s.plusPill}><Icon name="plus" size={15} color="#0A0A0A" /></View>} />
        </>
    );
}

const s = StyleSheet.create({
    canvas: { position: 'absolute', left: 0, top: 0, width: CANVAS_W, height: CANVAS_H, overflow: 'hidden' },
    fade: { position: 'absolute', left: 0, right: 0 },
    hot: { position: 'absolute', backgroundColor: 'rgba(255,59,48,0.26)', borderWidth: 1.5, borderColor: 'rgba(255,59,48,0.9)', borderStyle: 'dashed' },
    row: { flexDirection: 'row', alignItems: 'center' },
    column: { position: 'absolute', width: 44, alignItems: 'center', gap: 14 },
    button: { alignItems: 'center', gap: 2 },
    count: { fontSize: 10, fontWeight: '600', color: WHITE },
    title: { fontSize: 21, fontWeight: '700', color: WHITE },
    small: { fontSize: 12, fontWeight: '500' },
    bar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.85)' },
    follow: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: WHITE },
    followText: { fontSize: 10, fontWeight: '600', color: WHITE },
    audio: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: WHITE, backgroundColor: 'rgba(255,255,255,0.3)' },
    tabs: {
        position: 'absolute', left: 0, right: 0, bottom: 0, height: 44, paddingBottom: 6, flexDirection: 'row', alignItems: 'center',
        justifyContent: 'space-around', backgroundColor: 'rgba(0,0,0,0.55)',
    },
    plusSquare: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: WHITE, alignItems: 'center', justifyContent: 'center' },
    plusPill: { width: 36, height: 24, borderRadius: 7, backgroundColor: WHITE, alignItems: 'center', justifyContent: 'center' },
    progress: { flex: 1, height: 2.5, borderRadius: 2, backgroundColor: WHITE },
    reply: { flex: 1, height: 36, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.75)', justifyContent: 'center', paddingHorizontal: 16 },
    live: { fontSize: 11, fontWeight: '700', color: WHITE },
    tab: { fontSize: 15, fontWeight: '700', color: WHITE },
    underline: { width: 22, height: 2.5, borderRadius: 2, backgroundColor: WHITE },
    plusDot: { position: 'absolute', bottom: -7, width: 16, height: 16, borderRadius: 8, backgroundColor: '#FF3B5C', alignItems: 'center', justifyContent: 'center' },
    disc: { width: 30, height: 30, borderRadius: 15, borderWidth: 6, borderColor: '#2A2A2A', backgroundColor: 'rgba(255,255,255,0.4)' },
});
