// app/chip-detail.tsx
import React, { useState, useEffect, useRef } from 'react';
import {
    View, Text, TextInput, Pressable, ScrollView,
    StyleSheet, KeyboardAvoidingView,
    Platform, Image, Alert, ActivityIndicator, Modal,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconSymbol } from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import { analytics } from '@/services/mixpanel';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import PrimaryButton from "@/components/ui/primary-button";

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const MUTED = '#555e55';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';

const STICKER_W = 300;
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

/* ── Off-screen stack sticker ── */
function StackSticker({
    stickerRef,
    photoUri,
    chips,
    totalValue,
    eventName,
}: {
    stickerRef: React.RefObject<View>;
    photoUri: string | null;
    chips: ChipEntry[];
    totalValue: number;
    eventName: string;
}) {
    const activeChips = chips.filter(c => c.count > 0);

    return (
        <View style={st.offscreen}>
            <View ref={stickerRef} style={st.card} collapsable={false}>
                {photoUri && (
                    <Image source={{ uri: photoUri }} style={st.photo} resizeMode="cover" />
                )}

                <View style={st.heroRow}>
                    <View>
                        <Text style={st.heroLabel}>STACK</Text>
                        <Text style={st.heroValue}>{totalValue.toLocaleString()}</Text>
                    </View>
                    <View style={st.badge}>
                        <Text style={st.badgeText}>CHIP STORY</Text>
                    </View>
                </View>

                {activeChips.length > 0 && (
                    <View style={st.chipGrid}>
                        {activeChips.map(chip => (
                            <View key={chip.id} style={st.chipPill}>
                                {chip.color && (
                                    <View style={[st.chipDot, { backgroundColor: chip.color }]} />
                                )}
                                <Text style={st.chipPillText}>
                                    {chip.denomination.toLocaleString()} × {chip.count}
                                </Text>
                            </View>
                        ))}
                    </View>
                )}

                <View style={st.footer}>
                    <Text style={st.footerEvent} numberOfLines={1}>{eventName}</Text>
                    <Text style={st.footerUrl}>chip.story</Text>
                </View>
            </View>
        </View>
    );
}

/* ── Main screen ── */
export default function ChipDetailScreen() {
    const { uri, eventId } = useLocalSearchParams<{ uri: string; eventId?: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [events, setEvents] = useState<Event[]>([]);
    const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
    const [showEventPicker, setShowEventPicker] = useState(false);
    const [eventsLoading, setEventsLoading] = useState(true);

    const [chips, setChips] = useState<ChipEntry[]>(
        DEFAULT_CHIP_DENOMS.map(d => ({ id: String(d), denomination: d, count: 0, color: null }))
    );
    const [saving, setSaving] = useState(false);
    const [sharing, setSharing] = useState(false);
    const [scrollEnabled, setScrollEnabled] = useState(false);
    const [containerH, setContainerH] = useState(0);

    const stickerRef = useRef<View>(null);

    const totalChips = chips.reduce((sum, c) => sum + c.count, 0);
    const totalValue = chips.reduce((sum, c) => sum + c.denomination * c.count, 0);
    const canSave = selectedEvent !== null && totalChips > 0 && !saving && !sharing;
    const canShare = selectedEvent !== null && totalChips > 0;

// ── Load events ──────────────────────────────────────────
    useEffect(() => {
        async function loadEvents() {
            try {
                const { data: { user } } = await supabase.auth.getUser();

                const [eventsRes, lastSnapshotRes] = await Promise.all([
                    supabase
                        .from('events')
                        .select('id, name, date, event_chips(id, value, color)')
                        .order('created_at', { ascending: false }),
                    // Skip the last-snapshot query if eventId was passed directly
                    !eventId && user
                        ? supabase
                            .from('stack_snapshots')
                            .select('event_id')
                            .eq('user_id', user.id)
                            .order('created_at', { ascending: false })
                            .limit(1)
                            .maybeSingle()
                        : Promise.resolve({ data: null, error: null }),
                ]);

                if (eventsRes.error) throw eventsRes.error;

                const loadedEvents = eventsRes.data ?? [];
                setEvents(loadedEvents);

                if (loadedEvents.length === 0) return;

                // Priority: explicit eventId param → last used → single event auto-select
                const pinned = eventId ? loadedEvents.find(e => e.id === eventId) : null;
                // @ts-ignore
                const lastEventId = lastSnapshotRes.data?.event_id;
                const lastUsed = lastEventId ? loadedEvents.find(e => e.id === lastEventId) : null;

                setSelectedEvent(pinned ?? lastUsed ?? (loadedEvents.length === 1 ? loadedEvents[0] : null));
            } catch (e) {
                console.error('loadEvents error:', e);
            } finally {
                setEventsLoading(false);
            }
        }
        loadEvents();
    }, [eventId]);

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
    async function saveSnapshot(): Promise<boolean> {
        if (!selectedEvent || totalChips === 0) return false;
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
                chip_counts: chipCounts,
            });

            if (snapError) throw snapError;

            const photoUrl = await uploadStackPhoto(snapshot.id);
            if (photoUrl) {
                await supabase
                    .from('stack_snapshots')
                    .update({ photo_url: photoUrl })
                    .eq('id', snapshot.id);
            }
            return true;
        } catch (e: any) {
            console.error('saveSnapshot error:', e);
            Alert.alert('Save failed', e.message ?? 'Something went wrong. Please try again.');
            return false;
        }
    }

    async function handleSave() {
        setSaving(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const ok = await saveSnapshot();
        setSaving(false);
        if (ok) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            router.dismissAll();
        } else {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
    }

    async function handleSaveAndShare() {
        if (!stickerRef.current || !canShare) return;
        setSaving(true);
        setSharing(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

        const ok = await saveSnapshot();
        if (!ok) {
            setSaving(false);
            setSharing(false);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            return;
        }

        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

        try {
            const imageUri = await captureRef(stickerRef, { format: 'png', quality: 1.0 });
            await Sharing.shareAsync(imageUri, { mimeType: 'image/png', UTI: 'public.png' });
        } catch (err: any) {
            if (err?.code !== 'ERR_SHARING_CANCELLED') {
                Alert.alert('Share failed', 'Stack saved, but the image could not be shared.');
            }
        } finally {
            setSaving(false);
            setSharing(false);
            router.dismissAll();
        }
    }

    const formatDate = (iso: string) => {
        if (!iso) return '';
        return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    };

    const saveBtnLabel = saving && !sharing
        ? 'Saving…'
        : !selectedEvent
            ? 'Select an event'
            : totalChips === 0
                ? 'Add at least one chip'
                : 'Save Stack';

    const saveShareBtnLabel = saving && sharing
        ? 'Saving…'
        : 'Save & Share Stack';

    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[styles.container, { paddingTop: insets.top }]}>

                {/* Off-screen sticker */}
                {selectedEvent && (
                    <StackSticker
                        stickerRef={stickerRef}
                        photoUri={uri ?? null}
                        chips={chips}
                        totalValue={totalValue}
                        eventName={selectedEvent.name}
                    />
                )}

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
                    scrollEnabled={scrollEnabled}
                    bounces={scrollEnabled}
                    onLayout={e => setContainerH(e.nativeEvent.layout.height)}
                    onContentSizeChange={(_w, h) => setScrollEnabled(h > containerH)}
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
                                isLast={i === chips.length - 1}
                            />
                        ))}
                    </View>


                </ScrollView>

                {/* Footer CTAs */}
                <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
                    {/* Primary: Save Stack */}
                    <PrimaryButton
                        label={saveBtnLabel}
                        onPress={handleSave}
                        disabled={!canSave}
                        loading={saving && !sharing}
                    />

                    {/* Secondary: Save & Share */}
                    <PrimaryButton
                        label={saveShareBtnLabel}
                        icon="square.and.arrow.up"
                        onPress={handleSaveAndShare}
                        disabled={!canSave}
                        loading={saving && sharing}
                        tone="secondary"
                        variant="block"
                    />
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
                                    style={styles.modalOption}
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

/* ── ChipRow — no remove button ── */
interface ChipRowProps {
    chip: ChipEntry;
    onIncrement: () => void;
    onDecrement: () => void;
    onChangeText: (v: string) => void;
    isLast: boolean;
}

function ChipRow({ chip, onIncrement, onDecrement, onChangeText, isLast }: ChipRowProps) {
    const hasCount = chip.count > 0;
    return (
        <View style={[styles.chipRow, !isLast && styles.chipRowBorder]}>
            <View style={styles.chipLabel}>
                {chip.color && <View style={[styles.chipDot, { backgroundColor: chip.color }]} />}
                <Text style={styles.chipDenom}>{chip.denomination.toLocaleString()}</Text>
            </View>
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
            <Text style={[styles.subtotal, hasCount && styles.subtotalActive]}>
                {hasCount ? (chip.denomination * chip.count).toLocaleString() : '—'}
            </Text>
        </View>
    );
}

/* ── Sticker styles ── */
const st = StyleSheet.create({
    offscreen: { position: 'absolute', left: -9999, top: 0 },
    card: {
        width: STICKER_W,
        backgroundColor: '#111412f2',
        borderRadius: 20,
        borderWidth: 1.5,
        borderColor: '#D4E81530',
        overflow: 'hidden',
    },
    photo: {
        width: STICKER_W,
        height: STICKER_W * 0.6,
        backgroundColor: '#1c1f1c',
    },
    heroRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingTop: 12,
        paddingBottom: 8,
    },
    heroLabel: { color: '#555e55', fontSize: 9, fontWeight: '700', letterSpacing: 1 },
    heroValue: { color: '#f0f2f0', fontSize: 30, fontWeight: '800', letterSpacing: -1 },
    badge: {
        backgroundColor: '#D4E815', borderRadius: 6,
        paddingHorizontal: 8, paddingVertical: 4,
    },
    badgeText: { color: '#111412', fontSize: 9, fontWeight: '900', letterSpacing: 0.8 },
    chipGrid: {
        flexDirection: 'row', flexWrap: 'wrap', gap: 6,
        paddingHorizontal: 14, paddingBottom: 10,
    },
    chipPill: {
        flexDirection: 'row', alignItems: 'center', gap: 5,
        backgroundColor: '#1e221e', borderRadius: 20,
        paddingHorizontal: 10, paddingVertical: 4,
        borderWidth: 1, borderColor: '#252925',
    },
    chipDot: { width: 8, height: 8, borderRadius: 4 },
    chipPillText: { color: '#eef0ee', fontSize: 11, fontWeight: '600' },
    footer: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingHorizontal: 14, paddingVertical: 10,
        borderTopWidth: 1, borderTopColor: '#252925',
    },
    footerEvent: { color: '#7a837a', fontSize: 11, fontWeight: '600', flex: 1, marginRight: 8 },
    footerUrl: { color: '#D4E815', fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
});

/* ── Screen styles ── */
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
        width: 38,        // was 32
        height: 38,       // was 32
        borderRadius: 8,
        backgroundColor: BG,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: BORDER,
    },
    stepBtnDisabled: { opacity: 0.35 },
    stepBtnText: { color: TEXT, fontSize: 22, fontWeight: '300', lineHeight: 22 },
    countInput: {
        width: 72,
        height: 42,
        backgroundColor: BG,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: BORDER,
        color: MUTED,
        fontSize: 16,     // was 14
        fontWeight: '600',
    },
    countInputActive: { color: TEXT, borderColor: ACCENT + '66' },
    subtotal: { flex: 1, color: MUTED, fontSize: 13, textAlign: 'right' },
    subtotalActive: { color: ACCENT, fontWeight: '600' },

    footer: {
        paddingHorizontal: 20, paddingTop: 12, gap: 10,
        borderTopWidth: 1, borderTopColor: BORDER, backgroundColor: BG,
    },
    saveBtn: {
        backgroundColor: ACCENT, borderRadius: 14,
        paddingVertical: 16, alignItems: 'center',
    },
    saveBtnDisabled: { backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER },
    saveBtnText: { color: '#000', fontWeight: '800', fontSize: 16, letterSpacing: 0.2 },

    shareBtn: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        gap: 8, borderRadius: 14, paddingVertical: 14,
        borderWidth: 1.5, borderColor: ACCENT + '60',
        backgroundColor: ACCENT + '0d',
    },
    shareBtnDisabled: { borderColor: BORDER, backgroundColor: 'transparent' },
    shareBtnText: { color: ACCENT, fontWeight: '700', fontSize: 15 },
    shareBtnTextDisabled: { color: MUTED },

    modalBackdrop: {
        flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end',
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
    modalOptionName: { color: TEXT, fontSize: 15, fontWeight: '600' },
    modalOptionDate: { color: TEXT_DIM, fontSize: 12, marginTop: 2 },
});
