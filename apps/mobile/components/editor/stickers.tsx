// components/editor/stickers.tsx
//
// What a sticker or a text layer looks like on the canvas (Figma "v2 · Editor —
// story, stats tool" and "— stickers"). Drawn at BASE_W scale; the canvas scales
// them to its real width. Four themes: ink, paper, lime and violet.

import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { font } from '@/constants/design';
import { Icon } from '@/components/cs/icon';
import { PokerChip } from '@/components/cs/art';
import { abbreviate } from '@/components/cs/layout';
import { formatDate, formatNumber, formatTime, t } from '@/lib/i18n';
import { money } from '@/services/events';
import type { StickerEl, StickerTheme, TextEl, TextFont } from './model';
import { averageStack, bigBlinds, historyTo, place, previous, type EditorData, type EditorSnap } from './data';

type Skin = { bg: string; border: string; text: string; sub: string; accent: string; accentBg: string; chipBg: string };

export const SKINS: Record<StickerTheme, Skin> = {
    ink: { bg: 'rgba(12,12,22,0.86)', border: 'rgba(255,255,255,0.12)', text: '#F3F3FA', sub: '#A7A9C0', accent: '#A08CFF', accentBg: 'rgba(124,92,255,0.22)', chipBg: 'rgba(255,255,255,0.08)' },
    paper: { bg: '#FFFFFF', border: 'rgba(15,18,34,0.08)', text: '#11142A', sub: '#6B7088', accent: '#5D3BE7', accentBg: 'rgba(93,59,231,0.1)', chipBg: 'rgba(15,18,34,0.06)' },
    violet: { bg: '#5D3BE7', border: 'rgba(255,255,255,0.16)', text: '#FFFFFF', sub: 'rgba(255,255,255,0.74)', accent: '#FFFFFF', accentBg: 'rgba(255,255,255,0.18)', chipBg: 'rgba(255,255,255,0.14)' },
    lavender: { bg: '#ECE8FF', border: 'rgba(93,59,231,0.16)', text: '#1B1446', sub: '#6A6290', accent: '#5D3BE7', accentBg: 'rgba(93,59,231,0.12)', chipBg: 'rgba(93,59,231,0.08)' },
};

export const TEXT_FAMILY: Record<TextFont, { fontFamily?: string; fontWeight?: '400' | '700' | '900'; fontStyle?: 'italic' }> = {
    grotesk: { fontFamily: font.display },
    serif: { fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }), fontStyle: 'italic' },
    mono: { fontFamily: font.monoMedium },
    marker: { fontFamily: Platform.select({ ios: 'Marker Felt', default: 'casual' }), fontWeight: '700' },
    bold: { fontFamily: Platform.select({ ios: 'Futura-CondensedExtraBold', default: 'sans-serif-condensed' }), fontWeight: '900' },
};

const mono = (size: number, color: string, medium = false) => ({ fontFamily: medium ? font.monoMedium : font.mono, fontSize: size, lineHeight: size * 1.18, color });
const sans = (size: number, color: string, weight: 'regular' | 'medium' | 'bold' = 'regular') => ({
    fontFamily: weight === 'bold' ? font.display : weight === 'medium' ? font.sansMedium : font.sans,
    fontSize: size, lineHeight: size * 1.25, color,
});
const overline = (color: string) => ({ ...mono(9, color, true), letterSpacing: 1, textTransform: 'uppercase' as const });

export function TextLayer({ el }: { el: TextEl }) {
    const dark = el.color === '#11142A' || el.color === '#0A0A0A';
    return (
        <Text
            style={[
                { fontSize: 30, lineHeight: 36, color: el.color, textAlign: 'center', maxWidth: 260 },
                TEXT_FAMILY[el.font],
                el.bg && { backgroundColor: dark ? 'rgba(255,255,255,0.86)' : 'rgba(10,10,10,0.72)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, overflow: 'hidden' },
            ]}
        >
            {el.text}
        </Text>
    );
}

export function StickerLayer({ el, data, snap }: { el: StickerEl; data: EditorData; snap: EditorSnap | null }) {
    // Layouts saved before the retheme can name the old lime theme.
    const s = SKINS[el.theme] ?? SKINS.ink;
    const card = { backgroundColor: s.bg, borderColor: s.border };

    if (el.kind === 'badge') {
        return (
            <View style={[st.badge, card]}>
                <Text style={[sans(15, s.text, 'bold'), { textTransform: 'uppercase', letterSpacing: 0.6 }]}>{el.label ?? 'GG'}</Text>
            </View>
        );
    }

    if (el.kind === 'event') {
        const where = [dayLabel(data, snap), data.event.location].filter(Boolean).join(' · ');
        return (
            <View style={[st.event, card]}>
                <Text style={sans(15, s.text, 'medium')} numberOfLines={2}>{data.event.name}</Text>
                {where ? <Text style={sans(11, s.sub)} numberOfLines={1}>{where}</Text> : null}
            </View>
        );
    }

    if (el.kind === 'result') {
        const ev = data.event;
        const net = ev.payout != null && ev.buy_in != null ? ev.payout - ev.buy_in : null;
        const r = t.editor.results;
        const word = ev.result === 'won' ? r.wonIt : ev.result === 'cashed' ? r.cashed : ev.result === 'busted' ? r.busted : r.running;
        return (
            <View style={[st.card, card]}>
                <Text style={overline(s.sub)}>{word}</Text>
                <Text style={mono(26, s.text, true)}>
                    {ev.finish_place ? place(ev.finish_place) : '—'}
                    {net != null ? <Text style={mono(26, net >= 0 ? (el.theme === 'paper' || el.theme === 'lavender' ? '#16A34A' : '#34D27B') : '#FF6B6B', true)}>{`  ${money(net, ev.currency ?? 'USD', true)}`}</Text> : null}
                </Text>
                {ev.field_size ? <Text style={mono(10, s.sub)}>{t.editor.art.ofField(formatNumber(ev.field_size)).toUpperCase()}</Text> : null}
            </View>
        );
    }

    if (!snap) {
        return (
            <View style={[st.card, card]}>
                <Text style={sans(12, s.sub)}>{t.editor.art.noStack}</Text>
            </View>
        );
    }

    const bbs = bigBlinds(snap);
    const avg = averageStack(data, snap);
    const prev = previous(data, snap);

    switch (el.kind) {
        case 'stack': {
            const stats = el.stats ?? ['stack', 'bb', 'players'];
            const pills = [
                stats.includes('bb') && bbs != null ? { label: `${oneDecimal(bbs)} BB`, accent: true } : null,
                stats.includes('players') && snap.players_remaining ? { label: t.editor.art.left(formatNumber(snap.players_remaining)), accent: false } : null,
                stats.includes('avg') && avg ? { label: t.editor.art.avg(abbreviate(Math.round(avg))), accent: false } : null,
            ].filter(Boolean) as { label: string; accent: boolean }[];
            const delta = prev ? snap.total_value - prev.total_value : null;
            return (
                <View style={[st.stack, card]}>
                    <View style={st.row}>
                        <Text style={overline(s.sub)}>{t.editor.art.currentStack}</Text>
                        {delta != null && delta !== 0 ? (
                            <Text style={mono(10, delta > 0 ? (el.theme === 'paper' || el.theme === 'lavender' ? '#16A34A' : '#34D27B') : '#FF6B6B', true)}>{`${delta > 0 ? '▲' : '▼'} ${abbreviate(Math.abs(delta))}`}</Text>
                        ) : null}
                    </View>
                    {stats.includes('stack') || pills.length === 0 ? (
                        <Text style={[mono(40, s.text, true), { letterSpacing: -1.6 }]}>{formatNumber(snap.total_value)}</Text>
                    ) : null}
                    {stats.includes('chart') ? <Graph values={historyTo(data, snap)} color={s.accent} width={210} height={44} /> : null}
                    {pills.length > 0 ? (
                        <View style={st.pills}>
                            {pills.map((p) => (
                                <View key={p.label} style={[st.pill, { backgroundColor: p.accent ? s.accentBg : s.chipBg }]}>
                                    <Text style={mono(10, p.accent ? s.accent : s.sub, true)}>{p.label}</Text>
                                </View>
                            ))}
                        </View>
                    ) : null}
                </View>
            );
        }
        case 'graph':
            return (
                <View style={[st.card, card, { gap: 6 }]}>
                    <Graph values={historyTo(data, snap)} color={s.accent} width={170} height={56} />
                    <Text style={sans(11, s.sub)}>{t.editor.kinds.graph}</Text>
                </View>
            );
        case 'bb':
            return (
                <View style={[st.card, card]}>
                    <Text style={mono(30, s.accent, true)}>
                        {bbs != null ? oneDecimal(bbs) : '—'}
                        <Text style={mono(11, s.sub)}> BB</Text>
                    </Text>
                    <Text style={sans(11, s.sub)}>{t.editor.kinds.bb}</Text>
                </View>
            );
        case 'players':
            return (
                <View style={[st.card, card]}>
                    <View style={st.rowTight}>
                        <Icon name="users" size={16} color={s.sub} />
                        <Text style={mono(28, s.text, true)}>{snap.players_remaining ? formatNumber(snap.players_remaining) : '—'}</Text>
                    </View>
                    <Text style={sans(11, s.sub)}>{t.editor.kinds.players}</Text>
                </View>
            );
        case 'strip':
            return (
                <View style={[st.strip, card]}>
                    {[abbreviate(snap.total_value), bbs != null ? `${formatNumber(Math.round(bbs))} BB` : null, snap.players_remaining ? formatNumber(snap.players_remaining) : null]
                        .filter(Boolean)
                        .map((v) => (
                            <View key={v} style={[st.pill, { backgroundColor: s.chipBg }]}>
                                <Text style={mono(11, s.text, true)}>{v}</Text>
                            </View>
                        ))}
                </View>
            );
        case 'chips': {
            const colors = Object.fromEntries(data.event.event_chips.map((c) => [c.id, c.color]));
            const chips = (snap.chip_counts ?? []).filter((c) => c.count > 0).sort((a, b) => b.value - a.value).slice(0, 5);
            return (
                <View style={[st.card, card, { gap: 6 }]}>
                    <Text style={overline(s.sub)}>{t.editor.art.chips}</Text>
                    {chips.length === 0 ? <Text style={sans(12, s.sub)}>{t.editor.art.typedNoChips}</Text> : chips.map((c) => (
                        <View key={c.chip_id} style={st.rowTight}>
                            {colors[c.chip_id] ? <PokerChip base={colors[c.chip_id]!} size={14} /> : null}
                            <Text style={mono(12, s.text, true)}>{formatNumber(c.value)}</Text>
                            <Text style={mono(12, s.sub)}>×{c.count}</Text>
                        </View>
                    ))}
                </View>
            );
        }
        case 'notes':
            return (
                <View style={[st.card, card, { maxWidth: 240 }]}>
                    <Text style={sans(14, s.text)}>{snap.notes || t.editor.art.addNote}</Text>
                </View>
            );
        case 'time':
            return (
                <View style={[st.card, card]}>
                    <Text style={mono(24, s.text, true)}>{formatTime(snap.created_at, { hour: 'numeric', minute: '2-digit' })}</Text>
                    <Text style={sans(11, s.sub)}>{formatDate(snap.created_at, { weekday: 'short', month: 'short', day: 'numeric' })}</Text>
                </View>
            );
        default:
            return null;
    }
}

function dayLabel(data: EditorData, snap: EditorSnap | null): string | null {
    if (!snap) return null;
    const days = [...new Set(data.snapshots.map((s) => s.created_at.slice(0, 10)))];
    const i = days.indexOf(snap.created_at.slice(0, 10));
    if (days.length > 1 && i >= 0) return t.editor.art.day(i + 1);
    return formatDate(snap.created_at, { month: 'short', day: 'numeric' });
}

/** Big blinds to one decimal, with the language's decimal mark: 42.5 · 42,5. */
function oneDecimal(n: number): string {
    return formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** A smoothed line with a soft fill and a dot on the latest value. */
export function Graph({ values, color, width, height, strokeWidth = 2.5, dot = true, fillOpacity = 0.28 }: {
    values: number[]; color: string; width: number; height: number; strokeWidth?: number; dot?: boolean; fillOpacity?: number;
}) {
    if (values.length < 2) return <View style={{ width, height }} />;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const pad = strokeWidth + 3;
    const span = max - min || 1;
    const pts = values.map((v, i) => ({
        x: pad + (i / (values.length - 1)) * (width - pad * 2),
        y: pad + (1 - (v - min) / span) * (height - pad * 2),
    }));
    const line = smooth(pts);
    const last = pts[pts.length - 1];
    const id = `g${Math.round(width)}${Math.round(height)}${color.replace(/[^a-z0-9]/gi, '')}`;
    return (
        <Svg width={width} height={height}>
            <Defs>
                <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0" stopColor={color} stopOpacity={fillOpacity} />
                    <Stop offset="1" stopColor={color} stopOpacity={0} />
                </LinearGradient>
            </Defs>
            <Path d={`${line} L ${last.x} ${height} L ${pts[0].x} ${height} Z`} fill={`url(#${id})`} />
            <Path d={line} stroke={color} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            {dot ? <Circle cx={last.x} cy={last.y} r={strokeWidth + 1.5} fill={color} /> : null}
        </Svg>
    );
}

export function smooth(pts: { x: number; y: number }[]): string {
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(i - 1, 0)];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[Math.min(i + 2, pts.length - 1)];
        d += ` C ${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6}, ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6}, ${p2.x} ${p2.y}`;
    }
    return d;
}

const st = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    rowTight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    badge: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1 },
    event: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, borderWidth: 1, gap: 2, maxWidth: 240 },
    stack: { paddingHorizontal: 16, paddingVertical: 14, borderRadius: 18, borderWidth: 1, gap: 6, minWidth: 200 },
    card: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16, borderWidth: 1, gap: 2 },
    strip: { flexDirection: 'row', gap: 6, padding: 8, borderRadius: 14, borderWidth: 1 },
    pills: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    pill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
});
