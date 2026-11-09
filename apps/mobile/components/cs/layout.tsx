// components/cs/layout.tsx
//
// Screen scaffolding shared by the redesigned app screens: nav bar, large
// title header, section labels, cards, stat cells, filter pills, list rows,
// sheet grabber, empty/error panels and the stack-change pill. They match the
// patterns on the Figma "App screens" page; spacing is a 24pt side margin
// unless a screen says otherwise.

import React from 'react';
import {
    ActivityIndicator, Pressable, StyleSheet, Text, View,
    type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { chipColor, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon, type IconName } from '@/components/cs/icon';
import { Button, IconButton } from '@/components/cs/controls';
import { Glow, PokerChip } from '@/components/cs/art';
import { formatNumber as formatLocale, t } from '@/lib/i18n';

export const SIDE = 24;

/** Centred title between two 44pt round buttons. Pass `right={null}` for an empty slot. */
export function NavBar({ title, subtitle, onBack, backIcon = 'chevron-left', right, style }: {
    title?: string;
    subtitle?: string;
    onBack?: () => void;
    backIcon?: IconName;
    right?: React.ReactNode;
    style?: StyleProp<ViewStyle>;
}) {
    const { c: color, t: type } = useTheme();
    return (
        <View style={[styles.nav, style]}>
            <View style={styles.navSide}>
                {onBack && <IconButton icon={backIcon} onPress={onBack} accessibilityLabel={backIcon === 'close' ? t.common.close : t.common.back} />}
            </View>
            <View style={styles.navTitle}>
                {title ? <Text style={type.titleM} numberOfLines={1}>{title}</Text> : null}
                {subtitle ? <Text style={[type.numS, { color: color.textTertiary }]} numberOfLines={1}>{subtitle}</Text> : null}
            </View>
            <View style={[styles.navSide, { alignItems: 'flex-end' }]}>{right}</View>
        </View>
    );
}

/** Tab-root header: bold page title with an optional action on the right. */
export function LargeTitle({ title, action, style }: { title: string; action?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
    const { t: type } = useTheme();
    return (
        <View style={[styles.largeTitle, style]}>
            <Text style={type.displayL}>{title}</Text>
            {action}
        </View>
    );
}

/** Mono-caps label above a section, optionally with a count and an accent text link. */
export function SectionLabel({ label, count, hint, action, onAction, style }: {
    label: string;
    count?: number | string;
    /** Lower-key suffix such as "optional". */
    hint?: string;
    action?: string;
    onAction?: () => void;
    style?: StyleProp<ViewStyle>;
}) {
    const { c: color, t: type } = useTheme();
    return (
        <View style={[styles.sectionLabel, style]}>
            <Text style={[type.overline, { color: color.textTertiary, flexShrink: 1 }]}>
                {label}
                {count !== undefined ? ` · ${count}` : ''}
                {hint ? <Text style={{ color: color.textTertiary, opacity: 0.7 }}>{` · ${hint}`}</Text> : null}
            </Text>
            {action && onAction ? (
                <Pressable onPress={onAction} hitSlop={10}>
                    <Text style={[type.labelM, { color: color.accentInk }]}>{action}</Text>
                </Pressable>
            ) : null}
        </View>
    );
}

/** Surface card: 20pt corners, hairline border. */
export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
    const { c: color } = useTheme();
    const surface = { backgroundColor: color.surface, borderColor: color.borderSubtle };
    if (onPress) {
        return (
            <Pressable onPress={onPress} style={({ pressed }) => [styles.card, surface, pressed && { opacity: 0.85 }, style]}>
                {children}
            </Pressable>
        );
    }
    return <View style={[styles.card, surface, style]}>{children}</View>;
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
    const { c: color } = useTheme();
    return <View style={[styles.divider, { backgroundColor: color.borderStrong }, style]} />;
}

/** Overline label over a mono value — the BUY-IN / STACK / PEAK cells. */
export function StatCell({ label, value, valueColor, align = 'left', size = 'm', style }: {
    label: string;
    value: string;
    valueColor?: string;
    align?: 'left' | 'right' | 'center';
    size?: 's' | 'm' | 'l';
    style?: StyleProp<ViewStyle>;
}) {
    const { c: color, t: type } = useTheme();
    const valueStyle: TextStyle = size === 'l' ? type.numL : size === 's' ? type.numS : type.numM;
    return (
        <View style={[{ gap: 6, alignItems: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center' }, style]}>
            <Text style={[type.overline, { color: color.textTertiary }]} numberOfLines={1}>{label}</Text>
            <Text
                style={[valueStyle, valueColor ? { color: valueColor } : null]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
            >
                {value}
            </Text>
        </View>
    );
}

/** Capsule filter/choice pill ("Last 3", "USD"). Selected is the accent fill. */
export function Pill({ label, selected = false, onPress, icon, style }: {
    label: string;
    selected?: boolean;
    onPress?: () => void;
    icon?: IconName;
    style?: StyleProp<ViewStyle>;
}) {
    const { c: color, t: type } = useTheme();
    return (
        <Pressable
            onPress={onPress ? () => { void Haptics.selectionAsync(); onPress(); } : undefined}
            disabled={!onPress}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={({ pressed }) => [styles.pill, selected ? { backgroundColor: color.accent } : { backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderSubtle }, pressed && { opacity: 0.8 }, style]}
        >
            {icon && <Icon name={icon} size={16} color={selected ? color.onAccent : color.textSecondary} />}
            <Text style={[type.labelM, { color: selected ? color.onAccent : color.text }]}>{label}</Text>
        </Pressable>
    );
}

/** Icon tile + label + chevron, for grouped settings lists. Group rows inside a <Card> with <Divider/>s. */
export function ListRow({ icon, label, detail, onPress, destructive = false, chevron = true, loading = false }: {
    icon: IconName;
    label: string;
    detail?: string;
    onPress: () => void;
    destructive?: boolean;
    chevron?: boolean;
    loading?: boolean;
}) {
    const { c: color, t: type } = useTheme();
    const fg = destructive ? color.negative : color.text;
    return (
        <Pressable onPress={onPress} disabled={loading} style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: color.raised }]}>
            <View style={[styles.listTile, { backgroundColor: destructive ? color.negativeSoft : color.raised }]}>
                <Icon name={icon} size={18} color={destructive ? color.negative : color.textSecondary} />
            </View>
            <Text style={[type.bodyL, { color: fg, flex: 1 }]} numberOfLines={1}>{label}</Text>
            {detail ? <Text style={[type.bodyM, { color: color.textTertiary }]}>{detail}</Text> : null}
            {loading ? <ActivityIndicator color={color.textTertiary} /> : chevron && !destructive ? <Icon name="chevron-right" size={18} color={color.textTertiary} /> : null}
        </Pressable>
    );
}

/** The 36×5 handle at the top of a bottom sheet. */
export function SheetGrabber({ style }: { style?: StyleProp<ViewStyle> }) {
    const { c: color } = useTheme();
    return <View style={[styles.grabber, { backgroundColor: color.borderStrong }, style]} />;
}

/** Three overlapping chips — the empty-state illustration. */
export function ChipCluster({ size = 64 }: { size?: number }) {
    const { c: color } = useTheme();
    return (
        <View style={{ width: size * 1.9, height: size * 1.55, alignItems: 'center', justifyContent: 'center' }}>
            <Glow width={size * 2.6} height={size * 2.2} opacity={0.22} style={{ left: -size * 0.35, top: -size * 0.3 }} />
            <PokerChip base={chipColor.red} size={size * 0.9} style={{ position: 'absolute', left: 0, top: size * 0.3 }} />
            <PokerChip base={chipColor.blue} size={size * 0.9} style={{ position: 'absolute', right: 0, top: size * 0.62 }} />
            <PokerChip base="#2B302C" spots={color.accent} size={size} style={{ position: 'absolute', top: 0, alignSelf: 'center' }} />
        </View>
    );
}

/** Centred empty / error / permission panel. */
export function StatePanel({ kind = 'empty', title, body, actionLabel, actionIcon, onAction, illustration, style }: {
    kind?: 'empty' | 'error';
    title: string;
    body?: string;
    actionLabel?: string;
    actionIcon?: IconName;
    onAction?: () => void;
    illustration?: React.ReactNode;
    style?: StyleProp<ViewStyle>;
}) {
    const { c: color, t: type } = useTheme();
    return (
        <View style={[styles.statePanel, style]}>
            {illustration ?? (kind === 'error' ? (
                <View style={[styles.errorTile, { backgroundColor: color.negativeSoft }]}><Icon name="alert" size={24} color={color.negative} /></View>
            ) : (
                <ChipCluster />
            ))}
            <Text style={[kind === 'error' ? type.titleL : type.displayM, { textAlign: 'center' }]}>{title}</Text>
            {body ? <Text style={[type.bodyM, { color: color.textSecondary, textAlign: 'center' }]}>{body}</Text> : null}
            {actionLabel && onAction ? (
                <Button label={actionLabel} icon={actionIcon} variant="secondary" size="sm" onPress={onAction} style={{ alignSelf: 'center', marginTop: 4 }} />
            ) : null}
        </View>
    );
}

/**
 * Grouped integer in the app's locale ("68,200" / "68.200"). Screenshot
 * builds resolve to en-US in lib/i18n, so the English store listing reads consistently.
 */
export function formatNumber(n: number): string {
    return formatLocale(Math.round(n));
}

/** "68.2K" / "1.2M" ("68,2K" in German) for axis labels and tight spots. */
export function abbreviate(n: number): string {
    const abs = Math.abs(n);
    if (abs >= 1_000_000) return `${formatLocale(+(n / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1))}M`;
    if (abs >= 1_000) return `${formatLocale(+(n / 1_000).toFixed(abs >= 100_000 ? 0 : 1))}K`;
    return String(n);
}

/** The green / red "▲ 3,400 · +5.2%" pill. Pass `from` to compute the percentage. */
export function DeltaPill({ delta, from, style, inline = false }: {
    delta: number;
    from?: number | null;
    style?: StyleProp<ViewStyle>;
    /** Text only, no capsule. */
    inline?: boolean;
}) {
    const { c: color, t: type } = useTheme();
    const up = delta >= 0;
    const fg = delta === 0 ? color.textSecondary : up ? color.positive : color.negative;
    const pct = from ? (delta / from) * 100 : null;
    const label = `${up ? '▲' : '▼'} ${formatNumber(Math.abs(delta))}${pct !== null ? ` · ${up ? '+' : '−'}${Math.abs(pct).toFixed(1)}%` : ''}`;
    if (inline) return <Text style={[type.numS, { color: fg }]}>{label}</Text>;
    return (
        <View style={[styles.delta, { backgroundColor: delta === 0 ? color.raised : up ? color.accentSoft : color.negativeSoft }, style]}>
            <Text style={[type.numS, { color: fg }]}>{label}</Text>
        </View>
    );
}

/** Small round chip swatch in an event's chip colour, with the white edge spots. */
export function ChipSwatch({ hex, size = 20, style }: { hex?: string | null; size?: number; style?: StyleProp<ViewStyle> }) {
    const { c: color } = useTheme();
    return <PokerChip base={hex || color.textTertiary} size={size} style={style} />;
}

/** Overlapping row of chip swatches, as on the event cards. */
export function ChipStackRow({ colors, size = 20, max = 6 }: { colors: (string | null | undefined)[]; size?: number; max?: number }) {
    const { c: color, t: type } = useTheme();
    const shown = colors.slice(0, max);
    if (shown.length === 0) return <Text style={[type.numM, { color: color.textTertiary }]}>—</Text>;
    return (
        <View style={{ flexDirection: 'row' }}>
            {shown.map((c, i) => (
                <View key={i} style={[styles.swatchRing, { borderColor: color.surface, marginLeft: i === 0 ? 0 : -size * 0.32, borderRadius: size }]}>
                    <ChipSwatch hex={c} size={size} />
                </View>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    nav: { height: 54, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
    navSide: { width: 44 },
    navTitle: { flex: 1, alignItems: 'center', gap: 1, paddingHorizontal: 8 },
    largeTitle: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingTop: 10, paddingBottom: 6, minHeight: 70,
    },
    sectionLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    card: { borderRadius: radius.lg, borderWidth: 1, overflow: 'hidden' },
    divider: { height: StyleSheet.hairlineWidth },
    pill: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        height: 36, paddingHorizontal: 14, borderRadius: radius.full,
    },
    listRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, minHeight: 58 },
    listTile: {
        width: 32, height: 32, borderRadius: 9,
        alignItems: 'center', justifyContent: 'center',
    },
    grabber: { width: 36, height: 5, borderRadius: 3, alignSelf: 'center' },
    statePanel: { alignItems: 'center', gap: 12, paddingHorizontal: 40 },
    errorTile: {
        width: 64, height: 64, borderRadius: 32,
        alignItems: 'center', justifyContent: 'center', marginBottom: 4,
    },
    delta: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.xs },
    swatchRing: { borderWidth: 1.5 },
});
