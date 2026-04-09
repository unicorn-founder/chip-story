// app/chip-detail.tsx
import React, { useState, useEffect, useRef } from 'react';
import {
    View, Text, TextInput, Pressable, ScrollView,
    StyleSheet, Dimensions, KeyboardAvoidingView,
    Platform, Image, Alert, ActivityIndicator, Modal,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconSymbol } from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import {analytics} from "@/services/mixpanel";

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const MUTED = '#555e55';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';
const RED = '#ef4444';

const DEFAULT_CHIP_DENOMS = [25, 100, 500, 1000, 5000];

interface ChipEntry {
    id: string;
    denomination: number;
    count: number;
    color: string | null;
}

interface Event {
    id: string;
    name: string;
    date: string;
    event_chips: { id: string; value: number; color: string | null }[];
}

export default function ChipDetailScreen() {
    const { uri } = useLocalSearchParams<{ uri: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    // Events
    const [events, setEvents] = useState<Event[]>([]);
    const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
    const [showEventPicker, setShowEventPicker] = useState(false);
    const [eventsLoading, setEventsLoading] = useState(true);

    // Chips
    const [chips, setChips] = useState<ChipEntry[]>(
        DEFAULT_CHIP_DENOMS.map(d => ({ id: String(d), denomination: d, count: 0 }))
    );
    const [customDenom, setCustomDenom] = useState('');
    const [saving, setSaving] = useState(false);

    const totalChips = chips.reduce((sum, c) => sum + c.count, 0);
    const totalValue = chips.reduce((sum, c) => sum + c.denomination * c.count, 0);

    // ── Load events ──────────────────────────────────────────
    useEffect(() => {
        async function loadEvents() {
            try {
                const { data, error } = await supabase
                    .from('events')
                    .select('id, name, date, event_chips(id, value, color)')
                    .order('created_at', { ascending: false });

                if (error) throw error;
                setEvents(data ?? []);

                // Auto-select first event if only one exists
                if (data && data.length === 1) setSelectedEvent(data[0]);
            } catch (e) {
                console.error('loadEvents error:', e);
            } finally {
                setEventsLoading(false);
            }
        }
        loadEvents();
    }, []);

    // When an event is selected, replace chip denominations with that event's chips
    useEffect(() => {
        if (!selectedEvent) return;
        if (selectedEvent.event_chips.length > 0) {
            setChips(
                selectedEvent.event_chips
                    .sort((a, b) => a.value - b.value)
                    .map(c => ({ id: c.id, denomination: c.value, count: 0, color: c.color }))
            );
        } else {
            setChips(DEFAULT_CHIP_DENOMS.map(d => ({ id: String(d), denomination: d, count: 0, color: null })));
        }
    }, [selectedEvent]);

    function updateCount(id: string, delta: number) {
        Haptics.selectionAsync();
        setChips(prev => prev.map(c => c.id === id ? { ...c, count: Math.max(0, c.count + delta) } : c));
    }

    function setCountDirect(id: string, val: string) {
        const n = parseInt(val, 10);
        setChips(prev => prev.map(c => c.id === id ? { ...c, count: isNaN(n) ? 0 : Math.max(0, n) } : c));
    }

    function addCustomDenom() {
        const d = parseInt(customDenom, 10);
        if (!d || chips.some(c => c.denomination === d)) return;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setChips(prev =>
            [...prev, { id: `custom-${d}`, denomination: d, count: 0 }]
                .sort((a, b) => a.denomination - b.denomination)
        );
        setCustomDenom('');
    }

    function removeChip(id: string) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setChips(prev => prev.filter(c => c.id !== id));
    }

    // ── Upload photo ─────────────────────────────────────────
    async function uploadStackPhoto(snapshotId: string): Promise<string | null> {
        if (!uri) return null;
        try {
            const response = await fetch(uri);
            const arrayBuffer = await response.arrayBuffer();
            const uint8 = new Uint8Array(arrayBuffer);

            const path = `${selectedEvent!.id}/snapshots/${snapshotId}.jpg`;
            const { error } = await supabase.storage
                .from('chip-photos')
                .upload(path, uint8, { contentType: 'image/jpeg', upsert: true });

            if (error) throw error;

            const { data } = supabase.storage.from('chip-photos').getPublicUrl(path);
            return data.publicUrl;
        } catch (e) {
            console.error('uploadStackPhoto error:', e);
            return null;
        }
    }

    // ── Save ─────────────────────────────────────────────────
    async function handleSave() {
        if (!selectedEvent || totalChips === 0) return;

        setSaving(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) throw new Error('Not authenticated');

            const chipCounts = chips
                .filter(c => c.count > 0)
                .map(c => ({
                    chip_id: c.id,
                    value: c.denomination,
                    count: c.count,
                    subtotal: c.denomination * c.count,
                }));

            // Insert snapshot first to get the ID for the photo path
            const { data: snapshot, error: snapError } = await supabase
                .from('stack_snapshots')
                .insert({
                    event_id: selectedEvent.id,
                    user_id: user.id,
                    total_value: totalValue,
                    chip_counts: chipCounts,
                })
                .select('id')
                .single();

            analytics.track('stack_logged', {
                event_id: selectedEvent.id,
                total_value: totalValue,
                chip_counts: chipCounts
            });

            if (snapError) throw snapError;

            // Upload photo and update the row with the URL
            const photoUrl = await uploadStackPhoto(snapshot.id);
            if (photoUrl) {
                await supabase
                    .from('stack_snapshots')
                    .update({ photo_url: photoUrl })
                    .eq('id', snapshot.id);
            }

            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            router.dismissAll();

        } catch (e: any) {
            console.error('handleSave error:', e);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert('Save failed', e.message ?? 'Something went wrong. Please try again.');
        } finally {
            setSaving(false);
        }
    }

    const canSave = selectedEvent !== null && totalChips > 0 && !saving;

    const formatDate = (iso: string) => {
        if (!iso) return '';
        return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    };

    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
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

                    {/* Event picker */}
                    <Text style={styles.sectionLabel}>EVENT</Text>
                    {eventsLoading ? (
                        <View style={styles.pickerLoading}>
                            <ActivityIndicator size="small" color={ACCENT} />
                            <Text style={styles.pickerLoadingText}>Loading events…</Text>
                        </View>
                    ) : events.length === 0 ? (
                        <View style={styles.noEventsRow}>
                            <IconSymbol name="exclamationmark.circle" size={16} color={MUTED} />
                            <Text style={styles.noEventsText}>No events yet — </Text>
                            <Pressable onPress={() => router.push('/add-event')}>
                                <Text style={styles.noEventsLink}>create one first</Text>
                            </Pressable>
                        </View>
                    ) : (
                        <Pressable
                            style={[styles.picker, selectedEvent && styles.pickerSelected]}
                            onPress={() => setShowEventPicker(true)}
                        >
                            <IconSymbol name="trophy.fill" size={16} color={selectedEvent ? ACCENT : MUTED} />
                            <View style={{ flex: 1 }}>
                                {selectedEvent ? (
                                    <>
                                        <Text style={styles.pickerValue}>{selectedEvent.name}</Text>
                                        <Text style={styles.pickerSub}>{formatDate(selectedEvent.date)}</Text>
                                    </>
                                ) : (
                                    <Text style={styles.pickerPlaceholder}>Select an event</Text>
                                )}
                            </View>
                            <IconSymbol name="chevron.down" size={14} color={MUTED} />
                        </Pressable>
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

                    {/* Custom denomination */}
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

                    {/* Summary */}
                    {totalChips > 0 && (
                        <View style={styles.summaryCard}>
                            <Text style={styles.summaryTitle}>Total Stack</Text>
                            <Text style={styles.summaryValue}>{totalValue.toLocaleString()}</Text>
                            <Text style={styles.summaryChips}>
                                {totalChips} chips across {chips.filter(c => c.count > 0).length} denominations
                            </Text>
                        </View>
                    )}
                </ScrollView>

                {/* Save */}
                <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
                    <Pressable
                        style={[styles.saveBtn, !canSave && styles.saveBtnDisabled]}
                        onPress={handleSave}
                        disabled={!canSave}
                    >
                        <Text style={styles.saveBtnText}>
                            {saving
                                ? 'Saving…'
                                : !selectedEvent
                                    ? 'Select an event'
                                    : totalChips === 0
                                        ? 'Add at least one chip'
                                        : 'Save Stack'}
                        </Text>
                    </Pressable>
                </View>
            </View>

            {/* Event picker modal */}
            <Modal
                visible={showEventPicker}
                transparent
                animationType="slide"
                onRequestClose={() => setShowEventPicker(false)}
            >
                <Pressable style={styles.modalBackdrop} onPress={() => setShowEventPicker(false)}>
                    <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
                        <View style={styles.modalHandle} />
                        <Text style={styles.modalTitle}>Select Event</Text>
                        <ScrollView showsVerticalScrollIndicator={false}>
                            {events.map(event => (
                                <Pressable
                                    key={event.id}
                                    style={[
                                        styles.modalOption,
                                        selectedEvent?.id === event.id && styles.modalOptionSelected,
                                    ]}
                                    onPress={() => {
                                        Haptics.selectionAsync();
                                        setSelectedEvent(event);
                                        setShowEventPicker(false);
                                    }}
                                >
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.modalOptionName}>{event.name}</Text>
                                        <Text style={styles.modalOptionDate}>{formatDate(event.date)}</Text>
                                    </View>
                                    {selectedEvent?.id === event.id && (
                                        <IconSymbol name="checkmark" size={16} color={ACCENT} />
                                    )}
                                </Pressable>
                            ))}
                        </ScrollView>
                    </View>
                </Pressable>
            </Modal>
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
    const chipColor = chip.color;
    const hasCount = chip.count > 0;

    return (
        <View style={[styles.chipRow, !isLast && styles.chipRowBorder]}>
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

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: BG },
    header: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingVertical: 14,
        borderBottomWidth: 1, borderBottomColor: BORDER,
    },
    backBtn: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: SURFACE, justifyContent: 'center', alignItems: 'center',
    },
    headerTitle: { color: TEXT, fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },
    scroll: { flex: 1 },
    scrollContent: { paddingHorizontal: 20, paddingTop: 20 },

    thumbnailRow: {
        flexDirection: 'row', alignItems: 'center',
        backgroundColor: SURFACE, borderRadius: 12,
        padding: 12, marginBottom: 24, gap: 12,
        borderWidth: 1, borderColor: BORDER,
    },
    thumbnail: { width: 52, height: 52, borderRadius: 8, backgroundColor: '#222' },
    thumbnailMeta: { flex: 1 },
    thumbnailLabel: { color: TEXT, fontSize: 13, fontWeight: '600' },
    thumbnailSub: { color: TEXT_DIM, fontSize: 12, marginTop: 2 },
    retakeText: { color: ACCENT, fontSize: 13, fontWeight: '600' },

    sectionLabel: { color: MUTED, fontSize: 11, fontWeight: '700', letterSpacing: 1.2, marginBottom: 10 },

    // Event picker
    pickerLoading: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 20 },
    pickerLoadingText: { color: TEXT_DIM, fontSize: 14 },
    noEventsRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 20 },
    noEventsText: { color: TEXT_DIM, fontSize: 14 },
    noEventsLink: { color: ACCENT, fontSize: 14, fontWeight: '600' },
    picker: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        backgroundColor: SURFACE, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 14, paddingVertical: 14,
        marginBottom: 24,
    },
    pickerSelected: { borderColor: ACCENT + '66' },
    pickerValue: { color: TEXT, fontSize: 15, fontWeight: '600' },
    pickerSub: { color: TEXT_DIM, fontSize: 12, marginTop: 2 },
    pickerPlaceholder: { color: MUTED, fontSize: 15 },

    chipHeader: {
        flexDirection: 'row', alignItems: 'center',
        justifyContent: 'space-between', marginBottom: 10,
    },
    totalBadge: {
        color: ACCENT, fontSize: 12, fontWeight: '700',
        backgroundColor: ACCENT + '18', paddingHorizontal: 10,
        paddingVertical: 4, borderRadius: 20,
    },
    chipList: {
        backgroundColor: SURFACE, borderRadius: 14,
        borderWidth: 1, borderColor: BORDER, overflow: 'hidden',
    },
    chipRow: {
        flexDirection: 'row', alignItems: 'center',
        paddingHorizontal: 14, paddingVertical: 12, gap: 10,
    },
    chipRowBorder: { borderBottomWidth: 1, borderBottomColor: BORDER },
    chipLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, width: 80 },
    chipDot: { width: 10, height: 10, borderRadius: 5 },
    chipDenom: { color: TEXT, fontSize: 14, fontWeight: '600' },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    stepBtn: {
        width: 32, height: 32, borderRadius: 8, backgroundColor: BG,
        justifyContent: 'center', alignItems: 'center',
        borderWidth: 1, borderColor: BORDER,
    },
    stepBtnDisabled: { opacity: 0.35 },
    stepBtnText: { color: TEXT, fontSize: 18, fontWeight: '300', lineHeight: 20 },
    countInput: {
        width: 44, height: 32, backgroundColor: BG,
        borderRadius: 8, borderWidth: 1, borderColor: BORDER,
        color: MUTED, fontSize: 14, fontWeight: '600',
    },
    countInputActive: { color: TEXT, borderColor: ACCENT + '66' },
    subtotal: { flex: 1, color: MUTED, fontSize: 13, textAlign: 'right' },
    subtotalActive: { color: ACCENT, fontWeight: '600' },
    removeBtn: { paddingLeft: 4 },
    addDenomRow: { flexDirection: 'row', gap: 10, marginTop: 12, alignItems: 'center' },
    denomPrefix: { color: MUTED, fontSize: 16 },
    inputWrapper: {
        flexDirection: 'row', alignItems: 'center',
        backgroundColor: SURFACE, borderRadius: 12,
        paddingHorizontal: 14, paddingVertical: 12,
        borderWidth: 1, borderColor: BORDER, marginBottom: 8, gap: 10,
    },
    input: { flex: 1, color: TEXT, fontSize: 15, padding: 0 },
    addDenomBtn: {
        backgroundColor: ACCENT, borderRadius: 12,
        paddingHorizontal: 18, paddingVertical: 13,
    },
    addDenomBtnDisabled: { backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER },
    addDenomBtnText: { color: '#000', fontWeight: '700', fontSize: 14 },
    summaryCard: {
        marginTop: 20, backgroundColor: ACCENT + '12',
        borderRadius: 14, borderWidth: 1, borderColor: ACCENT + '30',
        padding: 20, alignItems: 'center', gap: 4,
    },
    summaryTitle: { color: ACCENT, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
    summaryValue: { color: TEXT, fontSize: 36, fontWeight: '800', letterSpacing: -1 },
    summaryChips: { color: TEXT_DIM, fontSize: 13 },
    footer: {
        paddingHorizontal: 20, paddingTop: 12,
        borderTopWidth: 1, borderTopColor: BORDER, backgroundColor: BG,
    },
    saveBtn: {
        backgroundColor: ACCENT, borderRadius: 14,
        paddingVertical: 16, alignItems: 'center',
    },
    saveBtnDisabled: { backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER },
    saveBtnText: { color: '#000', fontWeight: '800', fontSize: 16, letterSpacing: 0.2 },

    // Modal
    modalBackdrop: {
        flex: 1, backgroundColor: 'rgba(0,0,0,0.6)',
        justifyContent: 'flex-end',
    },
    modalSheet: {
        backgroundColor: SURFACE, borderTopLeftRadius: 20, borderTopRightRadius: 20,
        paddingHorizontal: 20, paddingTop: 12, maxHeight: '70%',
    },
    modalHandle: {
        width: 36, height: 4, borderRadius: 2,
        backgroundColor: BORDER, alignSelf: 'center', marginBottom: 16,
    },
    modalTitle: { color: TEXT, fontSize: 16, fontWeight: '700', marginBottom: 12 },
    modalOption: {
        flexDirection: 'row', alignItems: 'center',
        paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: BORDER,
    },
    modalOptionSelected: { opacity: 1 },
    modalOptionName: { color: TEXT, fontSize: 15, fontWeight: '600' },
    modalOptionDate: { color: TEXT_DIM, fontSize: 12, marginTop: 2 },
});