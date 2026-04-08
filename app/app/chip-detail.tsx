// app/chip-detail.tsx
import React, { useState, useRef } from 'react';
import {
    View,
    Text,
    TextInput,
    Pressable,
    ScrollView,
    StyleSheet,
    Dimensions,
    Animated,
    KeyboardAvoidingView,
    Platform,
    Image,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconSymbol } from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const MUTED = '#555e55';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';

// Common poker chip denominations — user can add custom ones
const DEFAULT_CHIP_DENOMS = [25, 100, 500, 1000, 5000];

interface ChipEntry {
    id: string;
    denomination: number;
    count: number;
}

const MOCK_TOURNAMENTS = [
    'WSOP Main Event',
    'EPT Barcelona',
    'WPT World Championship',
    'Local Casino Friday',
    'Home Game',
];

export default function ChipDetailScreen() {
    const { uri } = useLocalSearchParams<{ uri: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [tournament, setTournament] = useState('');
    const [tournamentFocused, setTournamentFocused] = useState(false);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [chips, setChips] = useState<ChipEntry[]>(
        DEFAULT_CHIP_DENOMS.map(d => ({ id: String(d), denomination: d, count: 0 }))
    );
    const [customDenom, setCustomDenom] = useState('');

    const filteredTournaments = MOCK_TOURNAMENTS.filter(t =>
        t.toLowerCase().includes(tournament.toLowerCase()) && tournament.length > 0
    );

    const totalChips = chips.reduce((sum, c) => sum + c.count, 0);
    const totalValue = chips.reduce((sum, c) => sum + c.denomination * c.count, 0);

    function updateCount(id: string, delta: number) {
        Haptics.selectionAsync();
        setChips(prev =>
            prev.map(c => c.id === id ? { ...c, count: Math.max(0, c.count + delta) } : c)
        );
    }

    function setCountDirect(id: string, val: string) {
        const n = parseInt(val, 10);
        setChips(prev =>
            prev.map(c => c.id === id ? { ...c, count: isNaN(n) ? 0 : Math.max(0, n) } : c)
        );
    }

    function addCustomDenom() {
        const d = parseInt(customDenom, 10);
        if (!d || chips.some(c => c.denomination === d)) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setChips(prev => [...prev, { id: String(d), denomination: d, count: 0 }].sort((a, b) => a.denomination - b.denomination));
        setCustomDenom('');
    }

    function removeChip(id: string) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setChips(prev => prev.filter(c => c.id !== id));
    }

    function handleSave() {
        if (!tournament.trim()) return;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        // TODO: persist to Supabase
        // { tournament, chips, photoUri: uri, timestamp: new Date() }
        router.dismissAll();
    }

    const canSave = tournament.trim().length > 0 && totalChips > 0;

    return (
        <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
            <View style={[styles.container, { paddingTop: insets.top }]}>
                {/* Header */}
                <View style={styles.header}>
                    <Pressable style={styles.backBtn} onPress={() => router.back()}>
                        <IconSymbol name="chevron.left" size={18} color={TEXT} />
                    </Pressable>
                    <Text style={styles.headerTitle}>Stack Details</Text>
                    <View style={{ width: 36 }} />
                </View>

                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 100 }]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {/* Photo thumbnail */}
                    {uri && (
                        <View style={styles.thumbnailRow}>
                            <Image source={{ uri }} style={styles.thumbnail} />
                            <View style={styles.thumbnailMeta}>
                                <Text style={styles.thumbnailLabel}>Captured photo</Text>
                                <Text style={styles.thumbnailSub}>Used for chip counting</Text>
                            </View>
                            <Pressable onPress={() => router.back()}>
                                <Text style={styles.retakeText}>Retake</Text>
                            </Pressable>
                        </View>
                    )}

                    {/* Tournament */}
                    <Text style={styles.sectionLabel}>TOURNAMENT</Text>
                    <View style={[styles.inputWrapper, tournamentFocused && styles.inputWrapperFocused]}>
                        <IconSymbol name="trophy.fill" size={16} color={tournamentFocused ? ACCENT : MUTED} />
                        <TextInput
                            style={styles.input}
                            placeholder="Search or enter tournament name"
                            placeholderTextColor={MUTED}
                            value={tournament}
                            onChangeText={t => { setTournament(t); setShowSuggestions(true); }}
                            onFocus={() => { setTournamentFocused(true); setShowSuggestions(true); }}
                            onBlur={() => { setTournamentFocused(false); setTimeout(() => setShowSuggestions(false), 150); }}
                        />
                        {tournament.length > 0 && (
                            <Pressable onPress={() => setTournament('')}>
                                <IconSymbol name="xmark.circle.fill" size={16} color={MUTED} />
                            </Pressable>
                        )}
                    </View>

                    {/* Autocomplete suggestions */}
                    {showSuggestions && filteredTournaments.length > 0 && (
                        <View style={styles.suggestions}>
                            {filteredTournaments.map(t => (
                                <Pressable
                                    key={t}
                                    style={styles.suggestionItem}
                                    onPress={() => { setTournament(t); setShowSuggestions(false); }}
                                >
                                    <IconSymbol name="clock" size={13} color={MUTED} />
                                    <Text style={styles.suggestionText}>{t}</Text>
                                </Pressable>
                            ))}
                        </View>
                    )}

                    {/* Chip breakdown */}
                    <View style={styles.chipHeader}>
                        <Text style={styles.sectionLabel}>CHIP BREAKDOWN</Text>
                        {totalChips > 0 && (
                            <Text style={styles.totalBadge}>
                                {totalChips} chips · {totalValue.toLocaleString()}
                            </Text>
                        )}
                    </View>

                    <View style={styles.chipList}>
                        {chips.map((chip, i) => (
                            <ChipRow
                                key={chip.id}
                                chip={chip}
                                onIncrement={() => updateCount(chip.id, 1)}
                                onDecrement={() => updateCount(chip.id, -1)}
                                onChangeText={v => setCountDirect(chip.id, v)}
                                onRemove={() => removeChip(chip.id)}
                                isLast={i === chips.length - 1}
                            />
                        ))}
                    </View>

                    {/* Add custom denomination */}
                    <View style={styles.addDenomRow}>
                        <View style={[styles.inputWrapper, { flex: 1, marginBottom: 0 }]}>
                            <Text style={styles.denomPrefix}>+</Text>
                            <TextInput
                                style={styles.input}
                                placeholder="Custom denomination"
                                placeholderTextColor={MUTED}
                                value={customDenom}
                                onChangeText={setCustomDenom}
                                keyboardType="numeric"
                                onSubmitEditing={addCustomDenom}
                                returnKeyType="done"
                            />
                        </View>
                        <Pressable
                            style={[styles.addDenomBtn, !customDenom && styles.addDenomBtnDisabled]}
                            onPress={addCustomDenom}
                            disabled={!customDenom}
                        >
                            <Text style={styles.addDenomBtnText}>Add</Text>
                        </Pressable>
                    </View>

                    {/* Summary card */}
                    {totalChips > 0 && (
                        <View style={styles.summaryCard}>
                            <Text style={styles.summaryTitle}>Total Stack</Text>
                            <Text style={styles.summaryValue}>{totalValue.toLocaleString()}</Text>
                            <Text style={styles.summaryChips}>{totalChips} chips across {chips.filter(c => c.count > 0).length} denominations</Text>
                        </View>
                    )}
                </ScrollView>

                {/* Save button */}
                <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
                    <Pressable
                        style={[styles.saveBtn, !canSave && styles.saveBtnDisabled]}
                        onPress={handleSave}
                        disabled={!canSave}
                    >
                        <Text style={styles.saveBtnText}>
                            {canSave ? 'Save Stack' : tournament ? 'Add at least one chip' : 'Enter tournament name'}
                        </Text>
                    </Pressable>
                </View>
            </View>
        </KeyboardAvoidingView>
    );
}

interface ChipRowProps {
    chip: ChipEntry;
    onIncrement: () => void;
    onDecrement: () => void;
    onChangeText: (v: string) => void;
    onRemove: () => void;
    isLast: boolean;
}

function ChipRow({ chip, onIncrement, onDecrement, onChangeText, onRemove, isLast }: ChipRowProps) {
    const chipColor = getChipColor(chip.denomination);
    const hasCount = chip.count > 0;

    return (
        <View style={[styles.chipRow, !isLast && styles.chipRowBorder]}>
            {/* Color dot + denomination */}
            <View style={styles.chipLabel}>
                <View style={[styles.chipDot, { backgroundColor: chipColor }]} />
                <Text style={styles.chipDenom}>{chip.denomination.toLocaleString()}</Text>
            </View>

            {/* Stepper */}
            <View style={styles.stepper}>
                <Pressable
                    style={[styles.stepBtn, !hasCount && styles.stepBtnDisabled]}
                    onPress={onDecrement}
                    disabled={!hasCount}
                >
                    <Text style={styles.stepBtnText}>−</Text>
                </Pressable>

                <TextInput
                    style={[styles.countInput, hasCount && styles.countInputActive]}
                    value={chip.count === 0 ? '' : String(chip.count)}
                    onChangeText={onChangeText}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor={MUTED}
                    textAlign="center"
                />

                <Pressable style={styles.stepBtn} onPress={onIncrement}>
                    <Text style={[styles.stepBtnText, { color: ACCENT }]}>+</Text>
                </Pressable>
            </View>

            {/* Subtotal */}
            <Text style={[styles.subtotal, hasCount && styles.subtotalActive]}>
                {hasCount ? (chip.denomination * chip.count).toLocaleString() : '—'}
            </Text>

            {/* Remove */}
            <Pressable style={styles.removeBtn} onPress={onRemove} hitSlop={8}>
                <IconSymbol name="minus.circle" size={16} color={MUTED} />
            </Pressable>
        </View>
    );
}

function getChipColor(denom: number): string {
    if (denom <= 25) return '#6ee7b7';    // mint
    if (denom <= 100) return '#f87171';   // red
    if (denom <= 500) return '#818cf8';   // purple
    if (denom <= 1000) return '#fbbf24';  // gold
    if (denom <= 5000) return '#f472b6';  // pink
    return '#94a3b8';                      // slate
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: BG },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20,
        paddingVertical: 14,
        borderBottomWidth: 1,
        borderBottomColor: BORDER,
    },
    backBtn: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: SURFACE,
        justifyContent: 'center', alignItems: 'center',
    },
    headerTitle: { color: TEXT, fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },
    scroll: { flex: 1 },
    scrollContent: { paddingHorizontal: 20, paddingTop: 20 },

    thumbnailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: SURFACE,
        borderRadius: 12,
        padding: 12,
        marginBottom: 24,
        gap: 12,
        borderWidth: 1,
        borderColor: BORDER,
    },
    thumbnail: { width: 52, height: 52, borderRadius: 8, backgroundColor: '#222' },
    thumbnailMeta: { flex: 1 },
    thumbnailLabel: { color: TEXT, fontSize: 13, fontWeight: '600' },
    thumbnailSub: { color: TEXT_DIM, fontSize: 12, marginTop: 2 },
    retakeText: { color: ACCENT, fontSize: 13, fontWeight: '600' },

    sectionLabel: {
        color: MUTED,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1.2,
        marginBottom: 10,
    },
    inputWrapper: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: SURFACE,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderWidth: 1,
        borderColor: BORDER,
        marginBottom: 8,
        gap: 10,
    },
    inputWrapperFocused: { borderColor: ACCENT },
    input: { flex: 1, color: TEXT, fontSize: 15, padding: 0 },
    suggestions: {
        backgroundColor: SURFACE,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: BORDER,
        marginBottom: 8,
        overflow: 'hidden',
    },
    suggestionItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 10,
        borderBottomWidth: 1,
        borderBottomColor: BORDER,
    },
    suggestionText: { color: TEXT, fontSize: 14 },

    chipHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 20,
        marginBottom: 10,
    },
    totalBadge: {
        color: ACCENT,
        fontSize: 12,
        fontWeight: '700',
        backgroundColor: ACCENT + '18',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 20,
    },
    chipList: {
        backgroundColor: SURFACE,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: BORDER,
        overflow: 'hidden',
    },
    chipRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 10,
    },
    chipRowBorder: { borderBottomWidth: 1, borderBottomColor: BORDER },
    chipLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, width: 80 },
    chipDot: { width: 10, height: 10, borderRadius: 5 },
    chipDenom: { color: TEXT, fontSize: 14, fontWeight: '600' },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    stepBtn: {
        width: 32, height: 32, borderRadius: 8,
        backgroundColor: BG,
        justifyContent: 'center', alignItems: 'center',
        borderWidth: 1, borderColor: BORDER,
    },
    stepBtnDisabled: { opacity: 0.35 },
    stepBtnText: { color: TEXT, fontSize: 18, fontWeight: '300', lineHeight: 20 },
    countInput: {
        width: 44, height: 32,
        backgroundColor: BG,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: BORDER,
        color: MUTED,
        fontSize: 14,
        fontWeight: '600',
    },
    countInputActive: { color: TEXT, borderColor: ACCENT + '66' },
    subtotal: { flex: 1, color: MUTED, fontSize: 13, textAlign: 'right' },
    subtotalActive: { color: ACCENT, fontWeight: '600' },
    removeBtn: { paddingLeft: 4 },

    addDenomRow: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 12,
        alignItems: 'center',
    },
    denomPrefix: { color: MUTED, fontSize: 16 },
    addDenomBtn: {
        backgroundColor: ACCENT,
        borderRadius: 12,
        paddingHorizontal: 18,
        paddingVertical: 13,
    },
    addDenomBtnDisabled: { backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER },
    addDenomBtnText: { color: '#000', fontWeight: '700', fontSize: 14 },

    summaryCard: {
        marginTop: 20,
        backgroundColor: ACCENT + '12',
        borderRadius: 14,
        borderWidth: 1,
        borderColor: ACCENT + '30',
        padding: 20,
        alignItems: 'center',
        gap: 4,
    },
    summaryTitle: { color: ACCENT, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
    summaryValue: { color: TEXT, fontSize: 36, fontWeight: '800', letterSpacing: -1 },
    summaryChips: { color: TEXT_DIM, fontSize: 13 },

    footer: {
        paddingHorizontal: 20,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: BORDER,
        backgroundColor: BG,
    },
    saveBtn: {
        backgroundColor: ACCENT,
        borderRadius: 14,
        paddingVertical: 16,
        alignItems: 'center',
    },
    saveBtnDisabled: { backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER },
    saveBtnText: { color: '#000', fontWeight: '800', fontSize: 16, letterSpacing: 0.2 },
});