import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Pressable, Image,
    StyleSheet, ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { supabase } from '@/services/supabase';


const ACCENT = '#D4E815';
const BG = '#0e100f';
const SURFACE = '#171a17';
const SURFACE2 = '#1e221e';
const BORDER = '#252925';
const TEXT_PRIMARY = '#f0f2f0';
const TEXT_DIM = '#7a837a';
const MUTED = '#3d453d';
const DANGER = '#ef4444';
const SUCCESS = '#4ade80';

interface ChipCount {
    chip_id: string;
    value: number;
    count: number;
    subtotal: number;
}

interface SnapshotDetail {
    id: string;
    total_value: number;
    chip_counts: ChipCount[];
    created_at: string;
    photo_url: string | null;
    event: {
        id: string;
        name: string;
        starting_stack: number | null;
        event_chips: { id: string; value: number; color: string | null }[];
    };
}

function formatDateTime(iso: string) {
    return new Date(iso).toLocaleString('en-US', {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: 'numeric', minute: '2-digit',
    });
}

function abbreviate(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
    return n.toString();
}

export default function SnapshotDetailScreen() {
    const { snapshotId } = useLocalSearchParams<{ snapshotId: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [snapshot, setSnapshot] = useState<SnapshotDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        async function load() {
            try {
                const { data, error } = await supabase
                    .from('stack_snapshots')
                    .select(`
                        id, total_value, chip_counts, created_at, photo_url,
                        event:events(id, name, starting_stack, event_chips(id, value, color))
                    `)
                    .eq('id', snapshotId)
                    .single();
                if (error) throw error;
                setSnapshot(data as SnapshotDetail);
            } catch {
                setError('Failed to load snapshot.');
            } finally {
                setLoading(false);
            }
        }
        load();
    }, [snapshotId]);

    if (loading) {
        return (
            <View style={[s.container, { paddingTop: insets.top }]}>
                <View style={s.centered}><ActivityIndicator color={ACCENT} /></View>
            </View>
        );
    }

    if (error || !snapshot) {
        return (
            <View style={[s.container, { paddingTop: insets.top }]}>
                <View style={s.centered}>
                    <Text style={s.errorText}>{error ?? 'Snapshot not found.'}</Text>
                </View>
            </View>
        );
    }

    const chipCounts: ChipCount[] = Array.isArray(snapshot.chip_counts) ? snapshot.chip_counts : [];
    const activeChips = chipCounts.filter(c => c.count > 0).sort((a, b) => b.value - a.value);

    // Build color lookup from event_chips
    const colorMap = Object.fromEntries(
        (snapshot.event.event_chips ?? []).map(c => [c.id, c.color])
    );

    const delta = snapshot.event.starting_stack != null
        ? snapshot.total_value - snapshot.event.starting_stack
        : null;
    const isUp = delta != null && delta >= 0;

    return (
        <View style={[s.container, { paddingTop: insets.top }]}>
            {/* Header */}
            <View style={s.header}>
                <Pressable onPress={() => router.back()} hitSlop={12}>
                    <IconSymbol name="chevron.left" size={20} color={TEXT_PRIMARY} />
                </Pressable>
                <Text style={s.headerTitle} numberOfLines={1}>Snapshot</Text>
                <View style={{ width: 20 }} />
            </View>

            <ScrollView
                contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]}
                showsVerticalScrollIndicator={false}
            >
                {/* Event + timestamp */}
                <View style={s.metaCard}>
                    <View style={s.metaRow}>
                        <IconSymbol name="trophy.fill" size={14} color={ACCENT} />
                        <Text style={s.metaEvent} numberOfLines={1}>{snapshot.event.name}</Text>
                    </View>
                    <Text style={s.metaTime}>{formatDateTime(snapshot.created_at)}</Text>
                </View>

                {/* Stack hero */}
                <View style={s.hero}>
                    <View>
                        <Text style={s.heroLabel}>TOTAL STACK</Text>
                        <Text style={s.heroValue}>{snapshot.total_value.toLocaleString()}</Text>
                    </View>
                    {delta != null && (
                        <View style={[s.deltaChip, {
                            backgroundColor: isUp ? 'rgba(74,222,128,0.1)' : 'rgba(248,113,113,0.1)',
                            borderColor: isUp ? 'rgba(74,222,128,0.2)' : 'rgba(248,113,113,0.2)',
                        }]}>
                            <Text style={[s.deltaSign, { color: isUp ? SUCCESS : DANGER }]}>
                                {isUp ? '▲' : '▼'}
                            </Text>
                            <Text style={[s.deltaAmount, { color: isUp ? SUCCESS : DANGER }]}>
                                {Math.abs(delta).toLocaleString()}
                            </Text>
                            {snapshot.event.starting_stack && (
                                <Text style={[s.deltaPct, { color: isUp ? SUCCESS : DANGER }]}>
                                    {isUp ? '+' : ''}{((delta / snapshot.event.starting_stack) * 100).toFixed(0)}%
                                </Text>
                            )}
                        </View>
                    )}
                </View>

                {snapshot.photo_url && (
                    <Image
                        source={{ uri: snapshot.photo_url }}
                        style={s.photo}
                        resizeMode="cover"
                    />
                )}

                {/* Chip breakdown */}
                {activeChips.length > 0 && (
                    <View style={s.section}>
                        <Text style={s.sectionTitle}>Chip Breakdown</Text>
                        <View style={s.chipList}>
                            {activeChips.map((chip, i) => {
                                const color = colorMap[chip.chip_id] ?? null;
                                const isLast = i === activeChips.length - 1;
                                return (
                                    <View key={chip.chip_id} style={[s.chipRow, !isLast && s.chipRowBorder]}>
                                        <View style={s.chipLabel}>
                                            {color && <View style={[s.chipDot, { backgroundColor: color }]} />}
                                            <Text style={s.chipDenom}>{chip.value.toLocaleString()}</Text>
                                        </View>
                                        <Text style={s.chipCount}>× {chip.count}</Text>
                                        <Text style={s.chipSubtotal}>{chip.subtotal.toLocaleString()}</Text>
                                    </View>
                                );
                            })}

                            {/* Total row */}
                            <View style={[s.chipRow, s.chipTotalRow]}>
                                <Text style={s.chipTotalLabel}>Total</Text>
                                <Text style={s.chipTotalCount}>
                                    {activeChips.reduce((sum, c) => sum + c.count, 0)} chips
                                </Text>
                                <Text style={s.chipTotalValue}>
                                    {snapshot.total_value.toLocaleString()}
                                </Text>
                            </View>
                        </View>
                    </View>
                )}
            </ScrollView>
        </View>
    );
}

const s = StyleSheet.create({
    photo: {
        width: '100%',
        aspectRatio: 4 / 3,
        borderRadius: 14,
        backgroundColor: SURFACE2,
    },
    container: { flex: 1, backgroundColor: BG },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    errorText: { color: TEXT_DIM, fontSize: 14 },

    header: {
        flexDirection: 'row', alignItems: 'center',
        paddingHorizontal: 20, paddingVertical: 14, gap: 12,
        borderBottomWidth: 1, borderBottomColor: BORDER,
    },
    headerTitle: {
        flex: 1, color: TEXT_PRIMARY, fontSize: 17,
        fontWeight: '700', textAlign: 'center',
    },

    content: { paddingHorizontal: 20, paddingTop: 16, gap: 16 },

    metaCard: {
        backgroundColor: SURFACE2, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 16, paddingVertical: 12, gap: 4,
    },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    metaEvent: { color: TEXT_PRIMARY, fontSize: 14, fontWeight: '700', flex: 1 },
    metaTime: { color: TEXT_DIM, fontSize: 12 },

    hero: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        backgroundColor: SURFACE2, borderRadius: 14, borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 20, paddingVertical: 16,
    },
    heroLabel: { color: MUTED, fontSize: 10, fontWeight: '700', letterSpacing: 0.8, marginBottom: 2 },
    heroValue: { color: TEXT_PRIMARY, fontSize: 36, fontWeight: '800', letterSpacing: -1 },
    deltaChip: {
        borderRadius: 12, borderWidth: 1,
        paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', gap: 2,
    },
    deltaSign: { fontSize: 11, fontWeight: '700' },
    deltaAmount: { fontSize: 16, fontWeight: '800' },
    deltaPct: { fontSize: 12, fontWeight: '600' },

    section: { gap: 10 },
    sectionTitle: {
        color: TEXT_DIM, fontSize: 12, fontWeight: '700',
        letterSpacing: 0.5, textTransform: 'uppercase',
    },

    chipList: {
        backgroundColor: SURFACE, borderRadius: 14,
        borderWidth: 1, borderColor: BORDER, overflow: 'hidden',
    },
    chipRow: {
        flexDirection: 'row', alignItems: 'center',
        paddingHorizontal: 16, paddingVertical: 13, gap: 10,
    },
    chipRowBorder: { borderBottomWidth: 1, borderBottomColor: BORDER },
    chipLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
    chipDot: { width: 10, height: 10, borderRadius: 5 },
    chipDenom: { color: TEXT_PRIMARY, fontSize: 14, fontWeight: '600' },
    chipCount: { color: TEXT_DIM, fontSize: 14, width: 48, textAlign: 'center' },
    chipSubtotal: { color: ACCENT, fontSize: 14, fontWeight: '600', width: 80, textAlign: 'right' },

    chipTotalRow: {
        borderTopWidth: 1, borderTopColor: BORDER,
        backgroundColor: SURFACE2,
    },
    chipTotalLabel: { color: TEXT_DIM, fontSize: 13, fontWeight: '700', flex: 1 },
    chipTotalCount: { color: TEXT_DIM, fontSize: 13, width: 48, textAlign: 'center' },
    chipTotalValue: { color: TEXT_PRIMARY, fontSize: 14, fontWeight: '800', width: 80, textAlign: 'right' },
});