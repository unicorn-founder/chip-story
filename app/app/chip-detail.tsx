import React, {useState, useEffect, useRef, useMemo} from 'react';
import {
    View, Text, TextInput, Pressable, ScrollView,
    StyleSheet, KeyboardAvoidingView,
    Platform, Image, Alert, ActivityIndicator, Modal, LayoutAnimation, UIManager,
} from 'react-native';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {IconSymbol} from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';
import {supabase} from '@/services/supabase';
import {analytics} from '@/services/mixpanel';
import PrimaryButton from "@/components/ui/primary-button";
import WebView from "react-native-webview";
import AsyncStorage from '@react-native-async-storage/async-storage';
import ChipSetupModal from './chip-setup-modal';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
}

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const MUTED = '#555e55';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';
const REVIEW = '#E8B84E'; // amber: AI wasn't sure, user should check
const TALLY_FORM_URL = 'https://tally.so/r/PdXPO0';
const FEEDBACK_STORAGE_KEY = 'feedback_shown';
const FEEDBACK_TRIGGER_COUNT = 5;

const DEFAULT_CHIP_DENOMS = [25, 100, 500, 1000, 5000];

interface ChipEntry {
    id: string;
    denomination: number;
    count: number;
    color: string | null;
    needsReview?: boolean; // AI flagged this denomination as uncertain
}

interface Event {
    id: string;
    name: string;
    date: string;
    event_chips: { id: string; value: number; color: string | null }[];
}

// Shape passed from the processing screen (JSON-stringified in route params).
interface AiDenomination {
    value: number;
    count: number;
    color: string | null;
    needsReview: boolean;
}

interface Correction { value: number; ai_count: number; final_count: number; needs_review: boolean; }

export default function ChipDetailScreen() {
    const {uri, eventId, captureId, aiTotal, aiCounts} = useLocalSearchParams<{
        uri: string;
        eventId?: string;
        captureId?: string;
        aiTotal?: string;
        aiCounts?: string;
    }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    // ── Parse the AI result (if this came through the count flow) ──
    const aiDenoms = useMemo<AiDenomination[]>(() => {
        if (!aiCounts) return [];
        try {
            const parsed = JSON.parse(aiCounts);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }, [aiCounts]);
    const aiTotalNum = aiTotal != null && aiTotal !== '' ? parseInt(aiTotal, 10) : null;
    const hasAi = aiDenoms.length > 0 || (aiTotalNum != null && !isNaN(aiTotalNum));
    const anyReview = aiDenoms.some(d => d.needsReview);

    const [events, setEvents] = useState<Event[]>([]);
    const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
    const [showEventPicker, setShowEventPicker] = useState(false);
    const [eventsLoading, setEventsLoading] = useState(true);

    const [chips, setChips] = useState<ChipEntry[]>(
        DEFAULT_CHIP_DENOMS.map(d => ({id: String(d), denomination: d, count: 0, color: null}))
    );
    const [saving, setSaving] = useState(false);

    const chipBreakdownTotal = chips.reduce((sum, c) => sum + c.denomination * c.count, 0);
    const totalChips = chips.reduce((sum, c) => sum + c.count, 0);

    // Mandatory total stack value
    const [manualTotalValue, setManualTotalValue] = useState<string>('');
    const parsedTotalValue = parseInt(manualTotalValue, 10);
    const hasTotalValue = manualTotalValue.trim() !== '' && !isNaN(parsedTotalValue) && parsedTotalValue > 0;

    const [chipBreakdownOpen, setChipBreakdownOpen] = useState(false);

    const [bigBlind, setBigBlind] = useState<string>('');
    // Players Left — X of Y layout
    const [playersRemaining, setPlayersRemaining] = useState<string>('');
    const [totalPlayers, setTotalPlayers] = useState<string>('');
    const [notes, setNotes] = useState<string>('');
    const [showFeedback, setShowFeedback] = useState<boolean>(false);
    const [showChipSetup, setShowChipSetup] = useState(false);
    const [showImagePreview, setShowImagePreview] = useState(false);
    const pendingSnapshotId = useRef<string | null>(null);
    const aiAppliedRef = useRef(false); // apply the AI total once; never fight the user

    const eventHasChips = selectedEvent !== null && selectedEvent.event_chips.length > 0;
    const needsChipSetup = selectedEvent !== null && selectedEvent.event_chips.length === 0;
    const canSave = selectedEvent !== null && hasTotalValue && !saving;

    useEffect(() => {
        async function loadEvents() {
            try {
                const {data: {user}} = await supabase.auth.getUser();

                const [eventsRes, lastSnapshotRes] = await Promise.all([
                    supabase
                        .from('events')
                        .select('id, name, date, event_chips(id, value, color)')
                        .order('created_at', {ascending: false}),
                    !eventId && user
                        ? supabase
                            .from('stack_snapshots')
                            .select('event_id')
                            .eq('user_id', user.id)
                            .order('created_at', {ascending: false})
                            .limit(1)
                            .maybeSingle()
                        : Promise.resolve({data: null, error: null}),
                ]);

                if (eventsRes.error) throw eventsRes.error;

                const loadedEvents = eventsRes.data ?? [];
                setEvents(loadedEvents);

                if (loadedEvents.length === 0) return;

                const pinned = eventId ? loadedEvents.find(e => e.id === eventId) : null;
                // @ts-ignore
                const lastEventId = lastSnapshotRes.data?.event_id;
                const lastUsed = lastEventId ? loadedEvents.find(e => e.id === lastEventId) : null;

                const targetEventId = pinned?.id ?? lastUsed?.id ?? loadedEvents[0]?.id;

                const {data: lastSnap} = await supabase
                    .from('stack_snapshots')
                    .select('big_blind, players_remaining, total_players')
                    .eq('event_id', targetEventId)
                    .order('created_at', {ascending: false})
                    .limit(1)
                    .maybeSingle();

                // @ts-ignore
                if (lastSnap?.big_blind) setBigBlind(String(lastSnap.big_blind));
                // @ts-ignore
                if (lastSnap?.total_players) setTotalPlayers(String(lastSnap.total_players));

                setSelectedEvent(pinned ?? lastUsed ?? (loadedEvents.length === 1 ? loadedEvents[0] : null));
            } catch (e) {
                console.error('loadEvents error:', e);
            } finally {
                setEventsLoading(false);
            }
        }

        loadEvents();
    }, [eventId]);

    // Build chip rows from the event, overlaying AI counts when the selected event
    // is the one the AI actually counted (match by denomination value).
    useEffect(() => {
        if (!selectedEvent) return;
        const applyAi = selectedEvent.id === eventId && aiDenoms.length > 0;
        if (selectedEvent.event_chips.length > 0) {
            setChips(
                selectedEvent.event_chips
                    .sort((a, b) => a.value - b.value)
                    .map(c => {
                        const ai = applyAi ? aiDenoms.find(d => d.value === c.value) : undefined;
                        return {
                            id: c.id,
                            denomination: c.value,
                            count: ai?.count ?? 0,
                            color: c.color,
                            needsReview: ai?.needsReview ?? false,
                        };
                    })
            );
        } else {
            setChips(DEFAULT_CHIP_DENOMS.map(d => ({id: String(d), denomination: d, count: 0, color: null})));
        }
    }, [selectedEvent, eventId, aiDenoms]);

    // Pre-fill the total from the AI count (once) and open the breakdown so the
    // user sees the per-denomination numbers they're confirming.
    useEffect(() => {
        if (aiAppliedRef.current) return;
        if (aiTotalNum != null && !isNaN(aiTotalNum)) {
            setManualTotalValue(String(aiTotalNum));
            aiAppliedRef.current = true;
        }
        if (aiDenoms.length > 0) setChipBreakdownOpen(true);
    }, [aiTotalNum, aiDenoms]);

    // Manual fallback: if no AI total, auto-fill the total from the breakdown the
    // user is entering by hand.
    useEffect(() => {
        if (!hasAi && chipBreakdownTotal > 0 && !hasTotalValue) {
            setManualTotalValue(String(chipBreakdownTotal));
        }
    }, [chipBreakdownTotal]);

    function toggleChipBreakdown() {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setChipBreakdownOpen(prev => !prev);
        Haptics.selectionAsync();
    }

    function updateCount(id: string, delta: number) {
        Haptics.selectionAsync();
        setChips(prev => prev.map(c => c.id === id ? {...c, count: Math.max(0, c.count + delta)} : c));
    }

    function setCountDirect(id: string, val: string) {
        const n = parseInt(val, 10);
        setChips(prev => prev.map(c => c.id === id ? {...c, count: isNaN(n) ? 0 : Math.max(0, n)} : c));
    }

    async function uploadStackPhoto(snapshotId: string): Promise<string | null> {
        if (!uri) return null;
        try {
            const response = await fetch(uri);
            const arrayBuffer = await response.arrayBuffer();
            const uint8 = new Uint8Array(arrayBuffer);
            const path = `${selectedEvent!.id}/snapshots/${snapshotId}.jpg`;
            const {error} = await supabase.storage
                .from('chip-photos')
                .upload(path, uint8, {contentType: 'image/jpeg', upsert: true});
            if (error) throw error;
            const {data} = supabase.storage.from('chip-photos').getPublicUrl(path);
            return data.publicUrl;
        } catch (e) {
            console.error('uploadStackPhoto error:', e);
            return null;
        }
    }

    async function checkFeedbackTrigger(userId: string): Promise<boolean> {
        try {
            const alreadyShown = await AsyncStorage.getItem(FEEDBACK_STORAGE_KEY);
            if (alreadyShown) return false;

            const {count} = await supabase
                .from('stack_snapshots')
                .select('*', {count: 'exact', head: true})
                .eq('user_id', userId);

            if (count >= FEEDBACK_TRIGGER_COUNT) {
                await AsyncStorage.setItem(FEEDBACK_STORAGE_KEY, 'true');
                setShowFeedback(true);
                return true;
            }
            return false;
        } catch (e) {
            console.error('checkFeedbackTrigger error:', e);
            return false;
        }
    }

    async function saveSnapshot(): Promise<{snapshotId: string | null; showingFeedback: boolean}> {
        if (!selectedEvent) return {snapshotId: null, showingFeedback: false};
        try {
            const {data: {user}} = await supabase.auth.getUser();
            if (!user) throw new Error('Not authenticated');

            const chipCounts = chips
                .filter(c => c.count > 0)
                .map(c => ({chip_id: c.id, value: c.denomination, count: c.count, subtotal: c.denomination * c.count}));

            const parsedPlayersRemaining = playersRemaining ? parseInt(playersRemaining, 10) : null;
            const parsedTotalPlayers = totalPlayers ? parseInt(totalPlayers, 10) : null;

            // Processing already uploaded the photo to <event>/snapshots/<captureId>.jpg,
            // so resolve its URL now and write it on the INSERT — no fragile second update.
            let photoUrl: string | null = null;
            if (captureId) {
                const path = `${selectedEvent.id}/snapshots/${captureId}.jpg`;
                photoUrl = supabase.storage.from('chip-photos').getPublicUrl(path).data.publicUrl;
            }

            const aiCountFor = (value: number) => aiDenoms.find(d => d.value === value)?.count ?? 0;
            const corrections: Correction[] = hasAi
                ? chips
                    .map((c): Correction | null => {
                        const aiCount = aiCountFor(c.denomination);
                        if (aiCount === c.count) return null;            // user left the AI value untouched
                        return {
                            value: c.denomination,
                            ai_count: aiCount,                            // what the model predicted (0 if it didn't list this denom)
                            final_count: c.count,                         // what the user confirmed as truth
                            needs_review: aiDenoms.find(d => d.value === c.denomination)?.needsReview ?? false,
                        };
                    })
                    .filter((x): x is Correction => x !== null)
                : [];

            const aiChipCounts = aiDenoms.map(d => ({ value: d.value, count: d.count }));
            const countCorrect = hasAi ? corrections.length === 0 : null;

            const {data: snapshot, error: snapError} = await supabase
                .from('stack_snapshots')
                .insert({
                    ...(captureId ? {id: captureId} : {}),
                    event_id: selectedEvent.id,
                    user_id: user.id,
                    total_value: parsedTotalValue,
                    chip_counts: chipCounts.length > 0 ? chipCounts : null,
                    big_blind: bigBlind ? parseInt(bigBlind, 10) : null,
                    players_remaining: parsedPlayersRemaining,
                    total_players: parsedTotalPlayers,
                    notes: notes.trim() || null,
                    photo_url: photoUrl,            // ← written on insert when we came through processing
                    ai_total: aiTotalNum ?? null,
                    ai_chip_counts: hasAi ? aiChipCounts : null,
                    count_correct: countCorrect,
                    corrections: corrections.length > 0 ? corrections : null,
                })
                .select('id')
                .single();

            analytics.track('stack_logged', {
                event_id: selectedEvent.id,
                total_value: parsedTotalValue,
                chip_counts: chipCounts,
                big_blind: bigBlind,
                players_remaining: parsedPlayersRemaining,
                total_players: parsedTotalPlayers,
                ai_total: aiTotalNum ?? null,
                ai_adjusted: aiTotalNum != null ? parsedTotalValue !== aiTotalNum : null,
                count_correct: countCorrect,
                corrections_count: corrections.length,
                corrected_denoms: corrections.map(c => c.value),
            });

            if (snapError) throw snapError;

            // Fallback ONLY for the manual path (no captureId => no pre-upload). Needs the
            // generated id first, then upload + patch — but now guarded so it can't fail silently.
            if (!captureId) {
                const uploaded = await uploadStackPhoto(snapshot.id);
                if (uploaded) {
                    const {error: photoErr} = await supabase
                        .from('stack_snapshots')
                        .update({photo_url: uploaded})
                        .eq('id', snapshot.id);
                    if (photoErr) console.error('photo_url update failed:', photoErr);
                }
            }

            const showingFeedback = await checkFeedbackTrigger(user.id);
            return {snapshotId: snapshot.id, showingFeedback};
        } catch (e: any) {
            console.error('saveSnapshot error:', e);
            Alert.alert('Save failed', e.message ?? 'Something went wrong. Please try again.');
            return {snapshotId: null, showingFeedback: false};
        }
    }

    async function handleSave() {
        setSaving(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const {snapshotId, showingFeedback} = await saveSnapshot();
        setSaving(false);
        if (snapshotId) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            if (!showingFeedback) {
                eventId ? router.dismiss() : router.dismissAll();
            }
        } else {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
    }

    async function handleSaveAndShare() {
        setSaving(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const {snapshotId, showingFeedback} = await saveSnapshot();
        setSaving(false);
        if (snapshotId) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            if (showingFeedback) {
                pendingSnapshotId.current = snapshotId;
            } else {
                eventId ? router.dismiss() : router.dismissAll();
                router.push({pathname: '/snapshot-detail', params: {snapshotId}});
            }
        } else {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
    }

    function handleFeedbackDone() {
        setShowFeedback(false);
        const id = pendingSnapshotId.current;
        pendingSnapshotId.current = null;
        if (id) {
            eventId ? router.dismiss() : router.dismissAll();
            router.push({pathname: '/snapshot-detail', params: {snapshotId: id}});
        } else {
            eventId ? router.dismiss() : router.dismissAll();
        }
    }

    const formatDate = (iso: string) => {
        if (!iso) return '';
        return new Date(iso).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
    };

    // Derived: big blind count shown inline below stack field
    const bbCount = hasTotalValue && bigBlind
        ? (parsedTotalValue / Number(bigBlind)).toFixed(1)
        : null;

    const aiDiverges =
        hasAi && aiTotalNum != null && hasTotalValue && parsedTotalValue !== aiTotalNum;

    return (
        <KeyboardAvoidingView
            style={{flex: 1}}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <View style={[styles.container, {paddingTop: insets.top}]}>

                {/* Header */}
                <View style={styles.header}>
                    <Pressable style={styles.backBtn} onPress={() => router.back()}>
                        <IconSymbol name="chevron.left" size={18} color={TEXT}/>
                    </Pressable>
                    <Text style={styles.headerTitle}>Stack Details</Text>
                    <View style={{width: 36}}/>
                </View>

                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {uri && (
                        <Pressable style={styles.thumbnailRow} onPress={() => setShowImagePreview(true)}>
                            <Image source={{uri}} style={styles.thumbnail}/>
                            <View style={styles.thumbnailMeta}>
                                <Text style={styles.thumbnailLabel}>Captured photo</Text>
                                <Text style={styles.thumbnailSub}>Tap to view full size</Text>
                            </View>
                            <Pressable onPress={(e) => { e.stopPropagation(); router.replace({ pathname: '/chipstack-modal', params: eventId ? {eventId} : {} }); }}>
                                <Text style={styles.retakeText}>Retake</Text>
                            </Pressable>
                        </Pressable>
                    )}

                    {/* ── AI count summary (tap-to-confirm) ── */}
                    {hasAi && (
                        <View style={styles.aiBanner}>
                            <View style={styles.aiBannerHeader}>
                                <IconSymbol name="sparkles" size={14} color={ACCENT}/>
                                <Text style={styles.aiBannerLabel}>AI COUNT</Text>
                            </View>
                            <Text style={styles.aiTotal}>
                                {(aiTotalNum ?? chipBreakdownTotal).toLocaleString()}
                            </Text>
                            <Text style={anyReview ? styles.aiHintReview : styles.aiHint}>
                                {anyReview
                                    ? 'We weren\u2019t sure on the highlighted chips below \u2014 check those, then save.'
                                    : 'Review the breakdown below and adjust anything that\u2019s off, then save.'}
                            </Text>
                        </View>
                    )}

                    <Text style={styles.sectionLabel}>EVENT</Text>
                    {eventsLoading ? (
                        <View style={styles.pickerLoading}>
                            <ActivityIndicator size="small" color={ACCENT}/>
                            <Text style={styles.pickerLoadingText}>Loading events…</Text>
                        </View>
                    ) : events.length === 0 ? (
                        <View style={styles.noEventsRow}>
                            <IconSymbol name="exclamationmark.circle" size={16} color={MUTED}/>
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
                            <IconSymbol name="trophy.fill" size={16} color={selectedEvent ? ACCENT : MUTED}/>
                            <View style={{flex: 1}}>
                                {selectedEvent ? (
                                    <>
                                        <Text style={styles.pickerValue}>{selectedEvent.name}</Text>
                                        <Text style={styles.pickerSub}>{formatDate(selectedEvent.date)}</Text>
                                    </>
                                ) : (
                                    <Text style={styles.pickerPlaceholder}>Select an event</Text>
                                )}
                            </View>
                            <IconSymbol name="chevron.down" size={14} color={MUTED}/>
                        </Pressable>
                    )}

                    {/* ── Total Stack Value ── */}
                    <Text style={styles.sectionLabel}>TOTAL STACK VALUE</Text>
                    <TextInput
                        style={[styles.totalValueInput, hasTotalValue && styles.totalValueInputActive]}
                        value={manualTotalValue}
                        onChangeText={setManualTotalValue}
                        keyboardType="numeric"
                        placeholder="e.g. 12500"
                        placeholderTextColor={MUTED}
                        allowFontScaling={false}
                        returnKeyType="done"
                    />
                    {aiDiverges && (
                        <Pressable
                            style={styles.aiDivergeRow}
                            onPress={() => {
                                Haptics.selectionAsync();
                                setManualTotalValue(String(aiTotalNum));
                            }}
                        >
                            <IconSymbol name="sparkles" size={12} color={ACCENT}/>
                            <Text style={styles.aiDivergeText}>
                                AI counted {aiTotalNum!.toLocaleString()} — tap to use
                            </Text>
                        </Pressable>
                    )}
                    {bbCount !== null && !aiDiverges && (
                        <View style={styles.bbInlineRow}>
                            <Text style={styles.bbInlineText}>{bbCount} BB</Text>
                        </View>
                    )}

                    {/* ── Chip Breakdown (optional, collapsible) ── */}
                    {selectedEvent && (
                        <>
                            {needsChipSetup ? (
                                <Pressable
                                    style={styles.chipSetupPrompt}
                                    onPress={() => setShowChipSetup(true)}
                                >
                                    <View style={styles.chipSetupIcon}>
                                        <IconSymbol name="camera.fill" size={18} color={ACCENT}/>
                                    </View>
                                    <View style={{flex: 1}}>
                                        <Text style={styles.chipSetupTitle}>Set up chip types first</Text>
                                        <Text style={styles.chipSetupSub}>
                                            This event has no chips configured. Add them to start tracking.
                                        </Text>
                                    </View>
                                    <IconSymbol name="chevron.right" size={14} color={TEXT_DIM}/>
                                </Pressable>
                            ) : eventHasChips ? (
                                <>
                                    <Pressable
                                        style={styles.collapsibleHeader}
                                        onPress={toggleChipBreakdown}
                                    >
                                        <View style={styles.collapsibleLeft}>
                                            <Text style={styles.sectionLabel}>CHIP BREAKDOWN</Text>
                                            {hasAi ? (
                                                <Text style={styles.aiTag}>AI</Text>
                                            ) : (
                                                <Text style={styles.optionalTag}>optional</Text>
                                            )}
                                        </View>
                                        <View style={styles.collapsibleRight}>
                                            {anyReview && !chipBreakdownOpen && (
                                                <Text style={styles.reviewPill}>check</Text>
                                            )}
                                            {totalChips > 0 && !chipBreakdownOpen && (
                                                <Text style={styles.totalBadge}>
                                                    {totalChips} chips · {chipBreakdownTotal.toLocaleString()}
                                                </Text>
                                            )}
                                            <IconSymbol
                                                name={chipBreakdownOpen ? 'chevron.up' : 'chevron.down'}
                                                size={14}
                                                color={MUTED}
                                            />
                                        </View>
                                    </Pressable>

                                    {chipBreakdownOpen && (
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
                                            {totalChips > 0 && (
                                                <Pressable
                                                    style={styles.syncRow}
                                                    onPress={() => {
                                                        setManualTotalValue(String(chipBreakdownTotal));
                                                        Haptics.selectionAsync();
                                                    }}
                                                >
                                                    <IconSymbol name="arrow.up.circle.fill" size={14} color={ACCENT}/>
                                                    <Text style={styles.syncText}>
                                                        Use chip total ({chipBreakdownTotal.toLocaleString()}) as stack value
                                                    </Text>
                                                </Pressable>
                                            )}
                                        </View>
                                    )}
                                </>
                            ) : null}
                        </>
                    )}

                    {/* ── Big Blind ── */}
                    <Text style={[styles.sectionLabel, {marginTop: 24}]}>BIG BLIND (optional)</Text>
                    <View style={styles.bbRow}>
                        <TextInput
                            style={styles.bbInput}
                            value={bigBlind}
                            onChangeText={setBigBlind}
                            keyboardType="numeric"
                            placeholder="e.g. 400"
                            placeholderTextColor={MUTED}
                        />
                        {bigBlind && hasTotalValue && (
                            <View style={styles.bbBadge}>
                                <Text style={styles.bbBadgeText}>
                                    {(parsedTotalValue / Number(bigBlind)).toFixed(1)} BB
                                </Text>
                            </View>
                        )}
                    </View>

                    {/* ── Players Left — X of Y layout ── */}
                    <Text style={[styles.sectionLabel, {marginTop: 24}]}>PLAYERS LEFT (optional)</Text>
                    <View style={styles.playersCard}>
                        <View style={styles.playersField}>
                            <Text style={styles.playersFieldLabel}>REMAINING</Text>
                            <TextInput
                                style={styles.playersInput}
                                value={playersRemaining}
                                onChangeText={setPlayersRemaining}
                                keyboardType="numeric"
                                placeholder="12"
                                placeholderTextColor={MUTED}
                                returnKeyType="done"
                            />
                        </View>
                        <View style={styles.playersDivider}/>
                        <View style={styles.playersOfLabel}>
                            <Text style={styles.playersOfText}>of</Text>
                        </View>
                        <View style={styles.playersDivider}/>
                        <View style={styles.playersField}>
                            <Text style={styles.playersFieldLabel}>TOTAL</Text>
                            <TextInput
                                style={styles.playersInput}
                                value={totalPlayers}
                                onChangeText={setTotalPlayers}
                                keyboardType="numeric"
                                placeholder="345"
                                placeholderTextColor={MUTED}
                                returnKeyType="done"
                            />
                        </View>
                    </View>

                    {/* ── Notes ── */}
                    <Text style={[styles.sectionLabel, {marginTop: 24}]}>NOTES (optional)</Text>
                    <TextInput
                        style={styles.notesInput}
                        value={notes}
                        onChangeText={setNotes}
                        placeholder="What went wrong? Key hands, reads, mistakes…"
                        placeholderTextColor={MUTED}
                        multiline
                        numberOfLines={4}
                        textAlignVertical="top"
                    />

                    <View style={[styles.ctaGroup, {paddingBottom: insets.bottom + 24}]}>
                        <PrimaryButton
                            label={saving ? 'Saving…' : !selectedEvent ? 'Select an event' : !hasTotalValue ? 'Enter stack value' : hasAi ? 'Confirm & Save' : 'Save Stack'}
                            onPress={handleSave}
                            disabled={!canSave}
                            loading={saving}
                        />
                        <PrimaryButton
                            label={saving ? 'Saving…' : 'Save & Share'}
                            icon="square.and.arrow.up"
                            onPress={handleSaveAndShare}
                            disabled={!canSave}
                            loading={saving}
                            tone="secondary"
                            variant="block"
                        />
                    </View>
                </ScrollView>
            </View>

            {/* Event picker modal */}
            <Modal
                visible={showEventPicker}
                transparent
                animationType="slide"
                onRequestClose={() => setShowEventPicker(false)}
            >
                <Pressable style={styles.modalBackdrop} onPress={() => setShowEventPicker(false)}>
                    <View style={[styles.modalSheet, {paddingBottom: insets.bottom + 16}]}>
                        <View style={styles.modalHandle}/>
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
                                    <View style={{flex: 1}}>
                                        <Text style={styles.modalOptionName}>{event.name}</Text>
                                        <Text style={styles.modalOptionDate}>{formatDate(event.date)}</Text>
                                    </View>
                                    {selectedEvent?.id === event.id && (
                                        <IconSymbol name="checkmark" size={16} color={ACCENT}/>
                                    )}
                                </Pressable>
                            ))}
                        </ScrollView>
                    </View>
                </Pressable>
            </Modal>

            {/* Feedback modal */}
            <Modal
                visible={showFeedback}
                animationType="slide"
                onRequestClose={() => handleFeedbackDone()}
            >
                <View style={[styles.feedbackContainer, {paddingTop: insets.top}]}>
                    <View style={styles.feedbackHeader}>
                        <View>
                            <Text style={styles.feedbackTitle}>Quick feedback?</Text>
                            <Text style={styles.feedbackSub}>Takes 30 seconds, helps a lot</Text>
                        </View>
                        <Pressable onPress={() => handleFeedbackDone()} style={styles.feedbackSkip}>
                            <Text style={styles.feedbackSkipText}>Skip</Text>
                        </Pressable>
                    </View>
                    <WebView
                        source={{uri: TALLY_FORM_URL}}
                        style={{flex: 1, backgroundColor: BG}}
                        onNavigationStateChange={(state) => {
                            if (state.url.includes('thank-you')) {
                                handleFeedbackDone();
                            }
                        }}
                    />
                </View>
            </Modal>

            {/* Chip setup modal */}
            <Modal
                visible={showChipSetup}
                animationType="slide"
                onRequestClose={() => setShowChipSetup(false)}
            >
                {selectedEvent && (
                    <ChipSetupModal
                        eventId={selectedEvent.id}
                        onClose={() => setShowChipSetup(false)}
                        onComplete={async () => {
                            const {data, error} = await supabase
                                .from('events')
                                .select('id, name, date, event_chips(id, value, color)')
                                .eq('id', selectedEvent.id)
                                .single();

                            if (!error && data) {
                                setSelectedEvent(data);
                                setEvents(prev => prev.map(e => e.id === data.id ? data : e));
                            }
                            setShowChipSetup(false);
                        }}
                    />
                )}
            </Modal>

            {/* Image preview modal */}
            <Modal
                visible={showImagePreview}
                transparent={false}
                animationType="fade"
                onRequestClose={() => setShowImagePreview(false)}
            >
                <View style={styles.imagePreviewContainer}>
                    <Image
                        source={{uri}}
                        style={styles.imagePreviewFull}
                        resizeMode="contain"
                    />
                    <Pressable
                        style={styles.imagePreviewClose}
                        onPress={() => setShowImagePreview(false)}
                        hitSlop={12}
                    >
                        <View style={styles.imagePreviewCloseInner}>
                            <IconSymbol name="xmark" size={16} color={TEXT}/>
                        </View>
                    </Pressable>
                    <View style={[styles.imagePreviewRetakeBar, {paddingBottom: insets.bottom + 16}]}>
                        <Pressable
                            style={styles.imagePreviewRetakeBtn}
                            onPress={() => router.replace({
                                pathname: '/chipstack-modal',
                                params: eventId ? {eventId} : {},
                            })}
                        >
                            <IconSymbol name="camera.fill" size={16} color={BG}/>
                            <Text style={styles.imagePreviewRetakeBtnText}>Retake Photo</Text>
                        </Pressable>
                    </View>
                </View>
            </Modal>
        </KeyboardAvoidingView>
    );
}

interface ChipRowProps {
    chip: ChipEntry;
    onIncrement: () => void;
    onDecrement: () => void;
    onChangeText: (v: string) => void;
    isLast: boolean;
}

function ChipRow({chip, onIncrement, onDecrement, onChangeText, isLast}: ChipRowProps) {
    const hasCount = chip.count > 0;
    const review = !!chip.needsReview;
    return (
        <View style={[styles.chipRow, !isLast && styles.chipRowBorder, review && styles.chipRowReview]}>
            <View style={styles.chipLabel}>
                {chip.color && <View style={[styles.chipDot, {backgroundColor: chip.color}]}/>}
                <Text style={styles.chipDenom}>{chip.denomination.toLocaleString()}</Text>
                {review && (
                    <View style={styles.reviewBadge}>
                        <Text style={styles.reviewBadgeText}>CHECK</Text>
                    </View>
                )}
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
                    style={[styles.countInput, hasCount && styles.countInputActive, review && styles.countInputReview]}
                    value={chip.count === 0 ? '' : String(chip.count)}
                    onChangeText={onChangeText}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor={MUTED}
                    textAlign="center"
                />
                <Pressable style={styles.stepBtn} onPress={onIncrement}>
                    <Text style={[styles.stepBtnText, {color: ACCENT}]}>+</Text>
                </Pressable>
            </View>
            <Text style={[styles.subtotal, hasCount && styles.subtotalActive]}>
                {hasCount ? (chip.denomination * chip.count).toLocaleString() : '—'}
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    // ── AI banner ──
    aiBanner: {
        backgroundColor: ACCENT + '10',
        borderWidth: 1, borderColor: ACCENT + '40',
        borderRadius: 14, padding: 16, marginBottom: 24,
    },
    aiBannerHeader: {flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6},
    aiBannerLabel: {color: ACCENT, fontSize: 11, fontWeight: '700', letterSpacing: 1.2},
    aiTotal: {color: TEXT, fontSize: 30, fontWeight: '800', letterSpacing: 0.3},
    aiHint: {color: TEXT_DIM, fontSize: 13, lineHeight: 18, marginTop: 6},
    aiHintReview: {color: REVIEW, fontSize: 13, lineHeight: 18, marginTop: 6, fontWeight: '600'},
    aiTag: {
        color: ACCENT, fontSize: 10, fontWeight: '700', letterSpacing: 0.8,
        backgroundColor: ACCENT + '18', borderWidth: 1, borderColor: ACCENT + '40',
        borderRadius: 4, paddingHorizontal: 5, paddingVertical: 2,
        marginBottom: 10,
    },
    aiDivergeRow: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        alignSelf: 'flex-start', marginBottom: 24,
    },
    aiDivergeText: {color: ACCENT, fontSize: 13, fontWeight: '600'},
    reviewPill: {
        color: REVIEW, fontSize: 11, fontWeight: '700',
        backgroundColor: REVIEW + '1f', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12,
    },

    // ── Total value ──
    totalValueInput: {
        height: 48,
        backgroundColor: SURFACE, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 14,
        color: TEXT, fontSize: 15, fontWeight: '600',
        marginBottom: 8,
    },
    totalValueInputActive: {borderColor: ACCENT + '88'},
    bbInlineRow: {
        alignSelf: 'flex-start',
        backgroundColor: ACCENT + '18', borderRadius: 20,
        paddingHorizontal: 12, paddingVertical: 5,
        marginBottom: 24,
    },
    bbInlineText: {color: ACCENT, fontSize: 13, fontWeight: '700'},

    // ── Players card — screenshot style ──
    playersCard: {
        flexDirection: 'row',
        alignItems: 'stretch',
        backgroundColor: SURFACE,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: BORDER,
        overflow: 'hidden',
        marginBottom: 8,
    },
    playersField: {
        flex: 1,
        paddingHorizontal: 14,
        paddingVertical: 12,
    },
    playersFieldLabel: {
        color: MUTED,
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.8,
        marginBottom: 6,
    },
    playersInput: {
        color: TEXT,
        fontSize: 15,
        fontWeight: '600',
        padding: 0,
    },
    playersDivider: {
        width: 1,
        backgroundColor: BORDER,
    },
    playersOfLabel: {
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 14,
    },
    playersOfText: {
        color: TEXT_DIM,
        fontSize: 15,
        fontWeight: '500',
    },

    // ── Collapsible chip breakdown ──
    collapsibleHeader: {
        flexDirection: 'row', alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 10,
        marginBottom: 10,
    },
    collapsibleLeft: {flexDirection: 'row', alignItems: 'center', gap: 8},
    collapsibleRight: {flexDirection: 'row', alignItems: 'center', gap: 8},
    optionalTag: {
        color: MUTED, fontSize: 10, fontWeight: '600', letterSpacing: 0.8,
        backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER,
        borderRadius: 4, paddingHorizontal: 5, paddingVertical: 2,
        marginBottom: 10,
    },
    syncRow: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingHorizontal: 14, paddingVertical: 12,
        borderTopWidth: 1, borderTopColor: BORDER,
    },
    syncText: {color: ACCENT, fontSize: 13, fontWeight: '600'},

    chipSetupPrompt: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        backgroundColor: ACCENT + '10', borderRadius: 12,
        borderWidth: 1, borderColor: ACCENT + '40',
        paddingHorizontal: 14, paddingVertical: 14,
        marginBottom: 24,
    },
    chipSetupIcon: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: ACCENT + '20',
        justifyContent: 'center', alignItems: 'center',
    },
    chipSetupTitle: {color: TEXT, fontSize: 14, fontWeight: '700'},
    chipSetupSub: {color: TEXT_DIM, fontSize: 12, marginTop: 2, lineHeight: 16},

    feedbackContainer: {flex: 1, backgroundColor: BG},
    feedbackHeader: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingVertical: 16,
        borderBottomWidth: 1, borderBottomColor: BORDER,
    },
    feedbackTitle: {color: TEXT, fontSize: 16, fontWeight: '700'},
    feedbackSub: {color: TEXT_DIM, fontSize: 12, marginTop: 2},
    feedbackSkip: {
        paddingHorizontal: 12, paddingVertical: 8,
        backgroundColor: SURFACE, borderRadius: 8,
        borderWidth: 1, borderColor: BORDER,
    },
    feedbackSkipText: {color: TEXT_DIM, fontSize: 14, fontWeight: '600'},

    notesInput: {
        backgroundColor: SURFACE, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 14, paddingVertical: 12,
        color: TEXT, fontSize: 14, fontWeight: '500',
        minHeight: 100, marginBottom: 8,
    },
    bbRow: {flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8},
    bbInput: {
        flex: 1, height: 48,
        backgroundColor: SURFACE, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 14,
        color: TEXT, fontSize: 15, fontWeight: '600',
    },
    bbBadge: {
        backgroundColor: ACCENT + '18', borderRadius: 20,
        paddingHorizontal: 14, paddingVertical: 10,
    },
    bbBadgeText: {color: ACCENT, fontSize: 14, fontWeight: '700'},

    container: {flex: 1, backgroundColor: BG},
    header: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingVertical: 14,
        borderBottomWidth: 1, borderBottomColor: BORDER,
    },
    backBtn: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: SURFACE, justifyContent: 'center', alignItems: 'center',
    },
    headerTitle: {color: TEXT, fontSize: 16, fontWeight: '700', letterSpacing: 0.3},
    scroll: {flex: 1},
    scrollContent: {paddingHorizontal: 20, paddingTop: 20},
    thumbnailRow: {
        flexDirection: 'row', alignItems: 'center',
        backgroundColor: SURFACE, borderRadius: 12,
        padding: 12, marginBottom: 24, gap: 12,
        borderWidth: 1, borderColor: BORDER,
    },
    thumbnail: {width: 52, height: 52, borderRadius: 8, backgroundColor: '#222'},
    thumbnailMeta: {flex: 1},
    thumbnailLabel: {color: TEXT, fontSize: 13, fontWeight: '600'},
    thumbnailSub: {color: TEXT_DIM, fontSize: 12, marginTop: 2},
    retakeText: {color: ACCENT, fontSize: 13, fontWeight: '600'},

    imagePreviewContainer: {flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center'},
    imagePreviewFull: {width: '100%', flex: 1},
    imagePreviewClose: {position: 'absolute', top: 56, left: 20},
    imagePreviewCloseInner: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: 'rgba(255,255,255,0.15)',
        borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)',
        justifyContent: 'center', alignItems: 'center',
    },
    imagePreviewRetakeBar: {
        position: 'absolute', bottom: 0, left: 0, right: 0,
        alignItems: 'center', paddingTop: 16,
        backgroundColor: 'rgba(0,0,0,0.5)',
    },
    imagePreviewRetakeBtn: {
        flexDirection: 'row', alignItems: 'center', gap: 8,
        backgroundColor: ACCENT, borderRadius: 28,
        paddingHorizontal: 28, paddingVertical: 14,
    },
    imagePreviewRetakeBtnText: {color: BG, fontSize: 15, fontWeight: '700'},

    sectionLabel: {color: MUTED, fontSize: 11, fontWeight: '700', letterSpacing: 1.2, marginBottom: 10},
    pickerLoading: {flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 20},
    pickerLoadingText: {color: TEXT_DIM, fontSize: 14},
    noEventsRow: {flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 20},
    noEventsText: {color: TEXT_DIM, fontSize: 14},
    noEventsLink: {color: ACCENT, fontSize: 14, fontWeight: '600'},
    picker: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        backgroundColor: SURFACE, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 14, paddingVertical: 14,
        marginBottom: 24,
    },
    pickerSelected: {borderColor: ACCENT + '66'},
    pickerValue: {color: TEXT, fontSize: 15, fontWeight: '600'},
    pickerSub: {color: TEXT_DIM, fontSize: 12, marginTop: 2},
    pickerPlaceholder: {color: MUTED, fontSize: 15},
    totalBadge: {
        color: ACCENT, fontSize: 12, fontWeight: '700',
        backgroundColor: ACCENT + '18', paddingHorizontal: 10,
        paddingVertical: 4, borderRadius: 20,
    },
    chipList: {
        backgroundColor: SURFACE, borderRadius: 14,
        borderWidth: 1, borderColor: BORDER, overflow: 'hidden',
        marginBottom: 24,
    },
    chipRow: {
        flexDirection: 'row', alignItems: 'center',
        paddingHorizontal: 14, paddingVertical: 12, gap: 10,
    },
    chipRowBorder: {borderBottomWidth: 1, borderBottomColor: BORDER},
    chipRowReview: {backgroundColor: REVIEW + '0d', borderLeftWidth: 2, borderLeftColor: REVIEW},
    chipLabel: {flexDirection: 'row', alignItems: 'center', gap: 8, width: 110},
    chipDot: {width: 10, height: 10, borderRadius: 5},
    chipDenom: {color: TEXT, fontSize: 14, fontWeight: '600'},
    reviewBadge: {
        backgroundColor: REVIEW + '22', borderRadius: 4,
        paddingHorizontal: 5, paddingVertical: 2,
    },
    reviewBadgeText: {color: REVIEW, fontSize: 9, fontWeight: '700', letterSpacing: 0.5},
    stepper: {flexDirection: 'row', alignItems: 'center', gap: 4},
    stepBtn: {
        width: 38, height: 38, borderRadius: 8,
        backgroundColor: BG,
        justifyContent: 'center', alignItems: 'center',
        borderWidth: 1, borderColor: BORDER,
    },
    stepBtnDisabled: {opacity: 0.35},
    stepBtnText: {color: TEXT, fontSize: 22, fontWeight: '300', lineHeight: 22},
    countInput: {
        width: 72, height: 42,
        backgroundColor: BG, borderRadius: 8,
        borderWidth: 1, borderColor: BORDER,
        color: MUTED, fontSize: 16, fontWeight: '600',
    },
    countInputActive: {color: TEXT, borderColor: ACCENT + '66'},
    countInputReview: {borderColor: REVIEW + '88'},
    subtotal: {flex: 1, color: MUTED, fontSize: 13, textAlign: 'right'},
    subtotalActive: {color: ACCENT, fontWeight: '600'},
    ctaGroup: {gap: 10, paddingTop: 24},

    modalBackdrop: {flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end'},
    modalSheet: {
        backgroundColor: SURFACE, borderTopLeftRadius: 20, borderTopRightRadius: 20,
        paddingHorizontal: 20, paddingTop: 12, maxHeight: '70%',
    },
    modalHandle: {
        width: 36, height: 4, borderRadius: 2,
        backgroundColor: BORDER, alignSelf: 'center', marginBottom: 16,
    },
    modalTitle: {color: TEXT, fontSize: 16, fontWeight: '700', marginBottom: 12},
    modalOption: {
        flexDirection: 'row', alignItems: 'center',
        paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: BORDER,
    },
    modalOptionName: {color: TEXT, fontSize: 15, fontWeight: '600'},
    modalOptionDate: {color: TEXT_DIM, fontSize: 12, marginTop: 2},
});
