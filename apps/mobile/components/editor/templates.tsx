// components/editor/templates.tsx
//
// What fills the canvas under the layers, per template:
//   story  — the stack photo (or a library photo); typed stacks get a plain card
//   chart  — the stack chart poster (Figma "v2 · Editor — stack chart template")
//   recap  — the photo collage with a result stamp (Figma "— recap template")
// Laid out at BASE_W and scaled to the canvas like the layers.

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { font } from '@/constants/design';
import { abbreviate } from '@/components/cs/layout';
import { formatNumber, t } from '@/lib/i18n';
import { money, type EventResult } from '@/services/events';
import { BASE_W, type ChartTheme } from './model';
import { dateRange, daysPlayed, historyTo, place, type EditorData, type EditorSnap } from './data';
import { Graph } from './stickers';

const CHART_SKINS: Record<ChartTheme, { bg: string; text: string; sub: string; line: string; tile: string }> = {
    ink: { bg: '#0C0C16', text: '#F3F3FA', sub: '#8B8EA8', line: '#8C70FF', tile: '#1F1F33' },
    paper: { bg: '#FFFFFF', text: '#11142A', sub: '#6B7088', line: '#5D3BE7', tile: '#F1F2F7' },
    night: { bg: '#0B1020', text: '#EEF0FF', sub: '#8B93B8', line: '#8C7BFF', tile: '#141B33' },
    violet: { bg: '#5D3BE7', text: '#FFFFFF', sub: 'rgba(255,255,255,0.72)', line: '#FFFFFF', tile: 'rgba(255,255,255,0.14)' },
};

export const CHART_SWATCH: Record<ChartTheme, string> = { ink: '#0C0C16', paper: '#FFFFFF', night: '#0B1020', violet: '#5D3BE7' };

export function StoryBackground({ snap, photoUri, height }: { snap: EditorSnap | null; photoUri: string | null; height: number }) {
    const uri = photoUri ?? snap?.photo_url ?? null;
    if (uri) return <ExpoImage source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={150} />;
    // A typed stack has no photo: a quiet dark card with the chip count big.
    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#111111', alignItems: 'center', justifyContent: 'center' }]}>
            <Text style={{ fontFamily: font.monoMedium, fontSize: height * 0.012 + 8, color: '#4A4A4A', letterSpacing: 2 }}>{t.editor.art.typedStack}</Text>
        </View>
    );
}

export function ChartPoster({ data, theme, height }: { data: EditorData; theme: ChartTheme; height: number }) {
    const s = CHART_SKINS[theme] ?? CHART_SKINS.ink;
    const ev = data.event;
    const last = data.snapshots[data.snapshots.length - 1] ?? null;
    const values = historyTo(data, last);
    const peak = values.length ? Math.max(...values) : 0;
    const net = ev.payout != null && ev.buy_in != null ? ev.payout - ev.buy_in : null;
    const r = t.editor.results;
    const headline = ev.result
        ? [ev.finish_place ? place(ev.finish_place) : ev.result === 'busted' ? r.busted : null, net != null ? money(net, ev.currency ?? 'USD', true) : null].filter(Boolean).join(' · ')
        : last ? formatNumber(last.total_value) : '—';
    const label = ev.result ? (ev.result === 'won' ? r.wonIt : ev.result === 'cashed' ? r.finished : r.busted) : t.editor.art.currentStack;
    const accent = theme === 'violet' ? s.text : s.line;
    const chartH = Math.max(120, height * 0.36);

    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: s.bg }]}>
            <View style={{ paddingHorizontal: 20, paddingTop: 28, gap: 4 }}>
                <Text style={{ fontFamily: font.display, fontSize: 28, lineHeight: 31, letterSpacing: -0.9, color: s.text }} numberOfLines={2}>{ev.name}</Text>
                <Text style={{ fontFamily: font.sans, fontSize: 12, color: s.sub }}>{[ev.location, dateRange(data)].filter(Boolean).join(' · ')}</Text>
            </View>
            <View style={{ paddingHorizontal: 20, paddingTop: 22, gap: 4 }}>
                <Text style={{ fontFamily: font.monoMedium, fontSize: 9, letterSpacing: 1, color: s.sub, textTransform: 'uppercase' }}>{label}</Text>
                <Text style={{ fontFamily: font.monoMedium, fontSize: 24, letterSpacing: -0.8, color: accent }}>{headline}</Text>
            </View>
            <View style={{ flex: 1, justifyContent: 'center' }}>
                <Graph values={values.length > 1 ? values : [0, 0]} color={s.line} width={BASE_W} height={chartH} strokeWidth={3} fillOpacity={theme === 'violet' ? 0.2 : 0.3} />
            </View>
            {/* 260pt of row: three stats and the brand only fit with 12pt gaps. */}
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 20, paddingBottom: 22, gap: 12 }}>
                <PosterStat label={t.editor.art.buyIn} value={ev.buy_in != null ? money(ev.buy_in, ev.currency ?? 'USD') : '—'} skin={s} />
                <PosterStat label={t.editor.art.peak} value={peak ? abbreviate(peak) : '—'} skin={s} />
                <PosterStat label={t.editor.art.updates} value={formatNumber(data.snapshots.length)} skin={s} />
                <Text style={{ marginLeft: 'auto', fontFamily: font.sansSemiBold, fontSize: 11, color: accent }} numberOfLines={1}>Poker Creator</Text>
            </View>
        </View>
    );
}

function PosterStat({ label, value, skin }: { label: string; value: string; skin: { text: string; sub: string } }) {
    return (
        <View style={{ gap: 2 }}>
            <Text style={{ fontFamily: font.monoMedium, fontSize: 14, color: skin.text }}>{value}</Text>
            <Text style={{ fontFamily: font.mono, fontSize: 8, letterSpacing: 0.8, color: skin.sub, textTransform: 'uppercase' }}>{label}</Text>
        </View>
    );
}

const STAMP: Record<EventResult, { word: string; color: string }> = {
    cashed: { get word() { return t.editor.results.cashed; }, color: '#1F9D57' },
    busted: { get word() { return t.editor.results.busted; }, color: '#E5483B' },
    won: { get word() { return t.editor.results.wonIt; }, color: '#5D3BE7' },
};

export function RecapCollage({ data, result, photos, height }: { data: EditorData; result: EventResult; photos: number; height: number }) {
    const ev = data.event;
    const withPhotos = data.snapshots.filter((s) => s.photo_url);
    // Spread the picks across the event rather than taking the last few.
    const picks = pickSpread(withPhotos, photos);
    const net = ev.payout != null && ev.buy_in != null ? ev.payout - ev.buy_in : null;
    const stamp = STAMP[result];
    const tilts = [-3, 2.5, 2, -2.5, -1.5, 3];
    const cols = picks.length > 2 ? 2 : 1;
    const tileW = cols === 2 ? (BASE_W - 48) / 2 : BASE_W - 56;
    const rows = Math.ceil(picks.length / cols) || 1;
    // Photos fill the space above the result card (about 118 tall with its margin).
    const photoArea = height - 22 - 132;
    const tileH = Math.min(tileW * 1.6, (photoArea - 10 * (rows - 1)) / rows);

    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#0C0C16' }]}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, paddingTop: 22, paddingHorizontal: 16 }}>
                {picks.length > 0 ? picks.map((p, i) => (
                    <View key={p.id} style={{ width: tileW, height: tileH, borderRadius: 12, overflow: 'hidden', transform: [{ rotate: `${tilts[i % tilts.length]}deg` }], borderWidth: 3, borderColor: '#F5F5F5' }}>
                        <ExpoImage source={{ uri: p.photo_url! }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
                    </View>
                )) : (
                    <View style={{ width: BASE_W - 32, height: photoArea, borderRadius: 16, backgroundColor: '#1A1A1A', justifyContent: 'center' }}>
                        <Graph values={historyTo(data, null)} color="#8C70FF" width={BASE_W - 32} height={height * 0.3} />
                    </View>
                )}
            </View>

            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 22, height: photoArea, alignItems: 'center', justifyContent: 'center' }}>
                {/* Longer words (EN PREMIOS, ELIMINATO) shrink to fit rather than wrap. */}
                <View style={{ maxWidth: BASE_W - 40, transform: [{ rotate: '-8deg' }], borderWidth: 4, borderColor: stamp.color, borderRadius: 12, backgroundColor: 'rgba(245,245,245,0.94)', paddingHorizontal: 16, paddingVertical: 4 }}>
                    <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.display, fontSize: 40, lineHeight: 48, letterSpacing: 2, color: stamp.color, textTransform: 'uppercase' }}>{stamp.word}</Text>
                </View>
            </View>

            <View style={{ position: 'absolute', left: 14, right: 14, bottom: 16, borderRadius: 16, backgroundColor: '#1F1F33', padding: 14, gap: 8 }}>
                <Text style={{ fontFamily: font.sansSemiBold, fontSize: 15, color: '#F5F5F5' }} numberOfLines={1}>{ev.name}</Text>
                <View style={{ flexDirection: 'row', gap: 16 }}>
                    <RecapStat value={ev.finish_place ? place(ev.finish_place) : result === 'busted' ? t.editor.art.out : '—'} label={ev.field_size ? t.editor.art.ofField(formatNumber(ev.field_size)) : t.editor.art.place} />
                    <RecapStat value={net != null ? money(net, ev.currency ?? 'USD', true) : '—'} label={t.editor.art.net} accent={net != null && net >= 0} negative={net != null && net < 0} />
                    <RecapStat value={t.editor.art.days(daysPlayed(data))} label={t.editor.art.played(daysPlayed(data))} />
                </View>
            </View>
        </View>
    );
}

function RecapStat({ value, label, accent = false, negative = false }: { value: string; label: string; accent?: boolean; negative?: boolean }) {
    return (
        <View style={{ gap: 2 }}>
            <Text style={{ fontFamily: font.monoMedium, fontSize: 15, color: accent ? '#34D27B' : negative ? '#FF6B6B' : '#F3F3FA' }}>{value}</Text>
            <Text style={{ fontFamily: font.mono, fontSize: 8, letterSpacing: 0.8, color: '#8A8A8A', textTransform: 'uppercase' }}>{label}</Text>
        </View>
    );
}

function pickSpread<T>(items: T[], n: number): T[] {
    if (items.length <= n) return items;
    return Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / Math.max(1, n - 1))]);
}
