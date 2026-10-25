import React, {useState, useEffect, useRef, useMemo} from 'react';
import {
    View, Text, TextInput, Pressable, ScrollView,
    StyleSheet, KeyboardAvoidingView,
    Platform, Image, Alert, ActivityIndicator, Modal, LayoutAnimation, UIManager,
    type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {supabase} from '@/services/supabase';
import {analytics} from '@/services/mixpanel';
import WebView from "react-native-webview";
import AsyncStorage from '@react-native-async-storage/async-storage';
import ChipSetupModal from './chip-setup-modal';
import {color, radius, type} from '@/constants/design';
import {Badge, Button, IconButton} from '@/components/cs/controls';
import {ChipSwatch, NavBar, SectionLabel, SheetGrabber, SIDE, formatNumber} from '@/components/cs/layout';
import {Icon} from '@/components/cs/icon';
import {Glow} from '@/components/cs/art';
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {DEMO_AI_COUNT, DEMO_EVENTS, DEMO_PHOTO_URI} from '@/services/screenshot-fixtures';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
}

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
    const params = useLocalSearchParams<{
        uri: string;
        eventId?: string;
        captureId?: string;
        aiTotal?: string;
        aiCounts?: string;
        sheet?: string;
        photo?: string;
        feedback?: string;
    }>();
    const {uri, eventId, captureId} = params;
    // Screenshot builds open this screen straight from a deep link, with the demo
    // photo and AI count standing in for the processing screen's params.
    const aiTotal = params.aiTotal ?? (SCREENSHOT_MODE ? String(DEMO_AI_COUNT.total) : undefined);
    const aiCounts = params.aiCounts ?? (SCREENSHOT_MODE ? JSON.stringify(DEMO_AI_COUNT.denominations) : undefined);
    const photoUri = uri || (SCREENSHOT_MODE ? DEMO_PHOTO_URI : undefined);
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
    const [showEventPicker, setShowEventPicker] = useState(SCREENSHOT_MODE && params.sheet === 'event');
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
    const [showFeedback, setShowFeedback] = useState<boolean>(SCREENSHOT_MODE && params.feedback === '1');
    const [showChipSetup, setShowChipSetup] = useState(false);
    const [showImagePreview, setShowImagePreview] = useState(SCREENSHOT_MODE && params.photo === '1');
    const [playersFocused, setPlayersFocused] = useState(false);
    const pendingSnapshotId = useRef<string | null>(null);
    const aiAppliedRef = useRef(false); // apply the AI total once; never fight the user

    const eventHasChips = selectedEvent !== null && selectedEvent.event_chips.length > 0;
    const needsChipSetup = selectedEvent !== null && selectedEvent.event_chips.length === 0;
    const canSave = selectedEvent !== null && hasTotalValue && !saving;

    useEffect(() => {
        async function loadEvents() {
            if (SCREENSHOT_MODE) {
                const demo: Event[] = DEMO_EVENTS.map(e => ({
                    id: e.id,
                    name: e.name,
                    date: e.date,
                    event_chips: e.event_chips.map(c => ({id: c.id, value: c.value, color: c.color})),
                }));
                setEvents(demo);
                setSelectedEvent(demo.find(e => e.id === eventId) ?? demo[1]);
                setBigBlind('400');
                setPlayersRemaining('212');
                setTotalPlayers('1850');
                setEventsLoading(false);
                return;
            }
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

    /** Leave the count flow: back to the event when we came from one, else to the root. */
    function dismissFlow() {
        if (eventId) router.dismiss();
        else router.dismissAll();
    }

    async function handleSave() {
        if (SCREENSHOT_MODE) return;
        setSaving(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const {snapshotId, showingFeedback} = await saveSnapshot();
        setSaving(false);
        if (snapshotId) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            if (!showingFeedback) {
                dismissFlow();
            }
        } else {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
    }

    async function handleSaveAndShare() {
        if (SCREENSHOT_MODE) return;
        setSaving(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const {snapshotId, showingFeedback} = await saveSnapshot();
        setSaving(false);
        if (snapshotId) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            if (showingFeedback) {
                pendingSnapshotId.current = snapshotId;
            } else {
                dismissFlow();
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
            dismissFlow();
            router.push({pathname: '/snapshot-detail', params: {snapshotId: id}});
        } else {
            dismissFlow();
        }
    }

    function retake() {
        router.replace({pathname: '/chipstack-modal', params: eventId ? {eventId} : {}});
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

                <NavBar title="Stack details" onBack={() => router.back()}/>

                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={[styles.scrollContent, {paddingBottom: insets.bottom + 24}]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {photoUri && (
                        <Pressable
                            style={({pressed}) => [styles.photoRow, pressed && {opacity: 0.85}]}
                            onPress={() => setShowImagePreview(true)}
                        >
                            <Image source={{uri: photoUri}} style={styles.thumbnail}/>
                            <View style={{flex: 1, gap: 2}}>
                                <Text style={type.labelM}>Captured photo</Text>
                                <Text style={[type.bodyS, {color: color.textTertiary}]}>Tap to view full size</Text>
                            </View>
                            <Pressable hitSlop={10} onPress={(e) => { e.stopPropagation(); retake(); }}>
                                <Text style={[type.labelM, {color: color.lime}]}>Retake</Text>
                            </Pressable>
                        </Pressable>
                    )}

                    {/* ── AI count summary (tap-to-confirm) ── */}
                    {hasAi && (
                        <View style={styles.aiCard}>
                            <Glow width={200} height={120} tint={color.lime} opacity={0.22} style={{right: -54, top: -40}}/>
                            <View style={styles.aiCardHeader}>
                                <Icon name="sparkles" size={16} color={color.lime}/>
                                <Text style={[type.overline, {color: color.lime}]}>AI count</Text>
                            </View>
                            <Text style={type.numXL}>
                                {formatNumber(aiTotalNum ?? chipBreakdownTotal)}
                            </Text>
                            <Text style={[type.bodyM, {color: anyReview ? color.amber : color.textSecondary}]}>
                                {anyReview
                                    ? 'We weren’t sure on the highlighted chips below — check those, then save.'
                                    : 'Review the breakdown below and adjust anything that’s off, then save.'}
                            </Text>
                        </View>
                    )}

                    {/* ── Event ── */}
                    <View style={styles.section}>
                        <SectionLabel label="Event"/>
                        {eventsLoading ? (
                            <View style={styles.inlineRow}>
                                <ActivityIndicator size="small" color={color.lime}/>
                                <Text style={[type.bodyM, {color: color.textSecondary}]}>Loading events…</Text>
                            </View>
                        ) : events.length === 0 ? (
                            <View style={styles.inlineRow}>
                                <Icon name="alert" size={16} color={color.textTertiary}/>
                                <Text style={[type.bodyM, {color: color.textSecondary}]}>No events yet — </Text>
                                <Pressable onPress={() => router.push('/add-event')}>
                                    <Text style={[type.labelM, {color: color.lime}]}>create one first</Text>
                                </Pressable>
                            </View>
                        ) : (
                            <Pressable
                                style={({pressed}) => [styles.box, styles.eventBox, pressed && {opacity: 0.85}]}
                                onPress={() => setShowEventPicker(true)}
                            >
                                <View style={[styles.eventTile, !selectedEvent && {backgroundColor: color.raised}]}>
                                    <Icon name="trophy" size={18} color={selectedEvent ? color.lime : color.textTertiary}/>
                                </View>
                                <View style={{flex: 1, gap: 2}}>
                                    {selectedEvent ? (
                                        <>
                                            <Text style={type.labelL} numberOfLines={1}>{selectedEvent.name}</Text>
                                            <Text style={[type.numS, {color: color.textTertiary}]}>{formatDate(selectedEvent.date)}</Text>
                                        </>
                                    ) : (
                                        <Text style={[type.bodyL, {color: color.textTertiary}]}>Select an event</Text>
                                    )}
                                </View>
                                <Icon name="chevron-down" size={20} color={color.textTertiary}/>
                            </Pressable>
                        )}
                    </View>

                    {/* ── Total Stack Value ── */}
                    <View style={styles.section}>
                        <SectionLabel label="Total stack value"/>
                        <FieldBox height={60} active={hasTotalValue}>
                            {(onFocusChange) => (
                                <>
                                    <NumberInput
                                        style={[styles.boxInput, inputText(type.numL)]}
                                        value={manualTotalValue}
                                        onChangeText={setManualTotalValue}
                                        placeholder="e.g. 12500"
                                        onFocusChange={onFocusChange}
                                    />
                                    {bbCount !== null && !aiDiverges && <Badge label={`${bbCount} BB`} tone="lime"/>}
                                </>
                            )}
                        </FieldBox>
                        {aiDiverges && (
                            <Pressable
                                style={styles.inlineRow}
                                onPress={() => {
                                    Haptics.selectionAsync();
                                    setManualTotalValue(String(aiTotalNum));
                                }}
                            >
                                <Icon name="sparkles" size={14} color={color.lime}/>
                                <Text style={[type.labelM, {color: color.lime}]}>
                                    AI counted {formatNumber(aiTotalNum!)} — tap to use
                                </Text>
                            </Pressable>
                        )}
                    </View>

                    {/* ── Chip Breakdown (optional, collapsible) ── */}
                    {selectedEvent && (
                        needsChipSetup ? (
                            <Pressable
                                style={({pressed}) => [styles.setupPrompt, pressed && {opacity: 0.85}]}
                                onPress={() => setShowChipSetup(true)}
                            >
                                <View style={styles.setupTile}>
                                    <Icon name="camera" size={20} color={color.lime}/>
                                </View>
                                <View style={{flex: 1, gap: 2}}>
                                    <Text style={type.labelL}>Set up chip types first</Text>
                                    <Text style={[type.bodyS, {color: color.textSecondary}]}>
                                        This event has no chips configured. Add them to start tracking.
                                    </Text>
                                </View>
                                <Icon name="chevron-right" size={18} color={color.textTertiary}/>
                            </Pressable>
                        ) : eventHasChips ? (
                            <View style={styles.breakdown}>
                                <Pressable style={styles.breakdownHeader} onPress={toggleChipBreakdown}>
                                    <Text style={[type.overline, {color: color.textSecondary}]}>Chip breakdown</Text>
                                    {hasAi ? <Badge label="AI" tone="solid"/> : <Badge label="Optional" tone="neutral"/>}
                                    <View style={{flex: 1}}/>
                                    {anyReview && !chipBreakdownOpen && <Badge label="Check" tone="amber" dot/>}
                                    {totalChips > 0 && (
                                        <Text style={[type.numS, {color: color.textTertiary}]} numberOfLines={1}>
                                            {totalChips} chips · {formatNumber(chipBreakdownTotal)}
                                        </Text>
                                    )}
                                    <Icon name={chipBreakdownOpen ? 'chevron-up' : 'chevron-down'} size={18} color={color.textTertiary}/>
                                </Pressable>

                                {chipBreakdownOpen && (
                                    <>
                                        {chips.map(chip => (
                                            <ChipRow
                                                key={chip.id}
                                                chip={chip}
                                                onIncrement={() => updateCount(chip.id, 1)}
                                                onDecrement={() => updateCount(chip.id, -1)}
                                                onChangeText={v => setCountDirect(chip.id, v)}
                                            />
                                        ))}
                                        {totalChips > 0 && (
                                            <Pressable
                                                style={({pressed}) => [styles.syncRow, pressed && {opacity: 0.7}]}
                                                onPress={() => {
                                                    setManualTotalValue(String(chipBreakdownTotal));
                                                    Haptics.selectionAsync();
                                                }}
                                            >
                                                <Icon name="trending-up" size={16} color={color.lime}/>
                                                <Text style={[type.labelM, {color: color.lime, flexShrink: 1}]}>
                                                    Use chip total ({formatNumber(chipBreakdownTotal)}) as stack value
                                                </Text>
                                            </Pressable>
                                        )}
                                    </>
                                )}
                            </View>
                        ) : null
                    )}

                    {/* ── Big Blind ── */}
                    <View style={styles.section}>
                        <SectionLabel label="Big blind" hint="optional"/>
                        <FieldBox height={54}>
                            {(onFocusChange) => (
                                <>
                                    <NumberInput
                                        style={[styles.boxInput, inputText(type.numM)]}
                                        value={bigBlind}
                                        onChangeText={setBigBlind}
                                        placeholder="e.g. 400"
                                        onFocusChange={onFocusChange}
                                    />
                                    {!!bigBlind && hasTotalValue && (
                                        <Badge label={`${(parsedTotalValue / Number(bigBlind)).toFixed(1)} BB`} tone="lime"/>
                                    )}
                                </>
                            )}
                        </FieldBox>
                    </View>

                    {/* ── Players Left — X of Y layout ── */}
                    <View style={styles.section}>
                        <SectionLabel label="Players left" hint="optional"/>
                        <View style={[styles.box, styles.playersBox, playersFocused && styles.boxFocused]}>
                            <View style={styles.playersField}>
                                <Text style={[type.overline, {color: color.textTertiary}]}>Remaining</Text>
                                <NumberInput
                                    style={[styles.playersInput, inputText(type.numM)]}
                                    value={playersRemaining}
                                    onChangeText={setPlayersRemaining}
                                    placeholder="12"
                                    onFocusChange={setPlayersFocused}
                                />
                            </View>
                            <Text style={[type.bodyM, {color: color.textTertiary}]}>of</Text>
                            <View style={styles.playersField}>
                                <Text style={[type.overline, {color: color.textTertiary}]}>Total</Text>
                                <NumberInput
                                    style={[styles.playersInput, inputText(type.numM)]}
                                    value={totalPlayers}
                                    onChangeText={setTotalPlayers}
                                    placeholder="345"
                                    onFocusChange={setPlayersFocused}
                                />
                            </View>
                        </View>
                    </View>

                    {/* ── Notes ── */}
                    <View style={styles.section}>
                        <SectionLabel label="Notes" hint="optional"/>
                        <FieldBox height={96} multiline>
                            {(onFocusChange) => (
                                <TextInput
                                    style={[styles.notesInput, type.bodyM]}
                                    value={notes}
                                    onChangeText={setNotes}
                                    placeholder="What went wrong? Key hands, reads, mistakes…"
                                    placeholderTextColor={color.textTertiary}
                                    selectionColor={color.lime}
                                    multiline
                                    numberOfLines={4}
                                    textAlignVertical="top"
                                    onFocus={() => onFocusChange(true)}
                                    onBlur={() => onFocusChange(false)}
                                />
                            )}
                        </FieldBox>
                    </View>

                    <View style={styles.actions}>
                        <Button
                            label={saving ? 'Saving…' : !selectedEvent ? 'Select an event' : !hasTotalValue ? 'Enter stack value' : hasAi ? 'Confirm & save' : 'Save stack'}
                            onPress={handleSave}
                            disabled={!canSave}
                            loading={saving}
                        />
                        <Button
                            label={saving ? 'Saving…' : 'Save & share'}
                            icon="share"
                            variant="secondary"
                            onPress={handleSaveAndShare}
                            disabled={!canSave}
                            loading={saving}
                        />
                    </View>
                </ScrollView>
            </View>

            {/* Event picker sheet */}
            <Modal
                visible={showEventPicker}
                transparent
                animationType="slide"
                onRequestClose={() => setShowEventPicker(false)}
            >
                <Pressable style={styles.scrim} onPress={() => setShowEventPicker(false)}>
                    <View style={[styles.sheet, {paddingBottom: insets.bottom + 16}]}>
                        <SheetGrabber/>
                        <Text style={type.titleM}>Select event</Text>
                        <ScrollView showsVerticalScrollIndicator={false} style={{alignSelf: 'stretch'}}>
                            <View style={styles.sheetList}>
                                {events.map((event, i) => {
                                    const selected = selectedEvent?.id === event.id;
                                    return (
                                        <Pressable
                                            key={event.id}
                                            style={({pressed}) => [styles.sheetRow, i > 0 && styles.sheetRowBorder, pressed && {backgroundColor: color.surface}]}
                                            onPress={() => {
                                                Haptics.selectionAsync();
                                                setSelectedEvent(event);
                                                setShowEventPicker(false);
                                            }}
                                        >
                                            <View style={{flex: 1, gap: 2}}>
                                                <Text style={[type.labelL, selected && {color: color.lime}]} numberOfLines={1}>{event.name}</Text>
                                                <Text style={[type.numS, {color: color.textTertiary}]}>{formatDate(event.date)}</Text>
                                            </View>
                                            {selected && <Icon name="check" size={20} color={color.lime}/>}
                                        </Pressable>
                                    );
                                })}
                            </View>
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
                        <View style={{flex: 1, gap: 4}}>
                            <Text style={type.displayM}>Quick feedback?</Text>
                            <Text style={[type.bodyM, {color: color.textSecondary}]}>Takes 30 seconds, helps a lot</Text>
                        </View>
                        <Button label="Skip" variant="ghost" size="sm" onPress={() => handleFeedbackDone()}/>
                    </View>
                    <View style={[styles.feedbackForm, {paddingBottom: insets.bottom}]}>
                        <WebView
                            source={{uri: TALLY_FORM_URL}}
                            style={{flex: 1, backgroundColor: color.surface}}
                            onNavigationStateChange={(state) => {
                                if (state.url.includes('thank-you')) {
                                    handleFeedbackDone();
                                }
                            }}
                        />
                    </View>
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
                <View style={styles.previewContainer}>
                    <Image
                        source={{uri: photoUri}}
                        style={[styles.previewImage, {top: insets.top + 22, bottom: insets.bottom + 76}]}
                        resizeMode="contain"
                    />
                    <IconButton
                        icon="close"
                        variant="glass"
                        accessibilityLabel="Close"
                        onPress={() => setShowImagePreview(false)}
                        style={[styles.previewClose, {top: insets.top + 4}]}
                    />
                    <View style={[styles.previewBottom, {paddingBottom: insets.bottom + 8}]}>
                        <Button label="Retake photo" icon="camera" size="sm" onPress={retake} style={{alignSelf: 'center'}}/>
                    </View>
                </View>
            </Modal>
        </KeyboardAvoidingView>
    );
}

/** A text style for a single-line input: the type ramp's face and size, without its line height (which offsets iOS input text). */
function inputText(t: TextStyle): TextStyle {
    return {fontFamily: t.fontFamily, fontSize: t.fontSize, letterSpacing: t.letterSpacing, color: color.text};
}

/** "24500" → "24,500" for display; anything that isn't plain digits is shown as typed. */
function groupDigits(v: string): string {
    return /^\d+$/.test(v) ? formatNumber(Number(v)) : v;
}

/**
 * Numeric input that shows grouped digits while it isn't being edited. The
 * state always holds the raw digits the user typed — formatting is display-only.
 */
function NumberInput({value, onChangeText, placeholder, style, onFocusChange}: {
    value: string;
    onChangeText: (v: string) => void;
    placeholder: string;
    style?: StyleProp<TextStyle>;
    onFocusChange?: (focused: boolean) => void;
}) {
    const [focused, setFocused] = useState(false);
    return (
        <TextInput
            style={style}
            value={focused ? value : groupDigits(value)}
            onChangeText={onChangeText}
            keyboardType="numeric"
            placeholder={placeholder}
            placeholderTextColor={color.textTertiary}
            selectionColor={color.lime}
            allowFontScaling={false}
            returnKeyType="done"
            onFocus={() => { setFocused(true); onFocusChange?.(true); }}
            onBlur={() => { setFocused(false); onFocusChange?.(false); }}
        />
    );
}

/** Sunken input box; the border turns lime while focused (or when `active`). */
function FieldBox({height, active = false, multiline = false, children}: {
    height: number;
    active?: boolean;
    multiline?: boolean;
    children: (onFocusChange: (focused: boolean) => void) => React.ReactNode;
}) {
    const [focused, setFocused] = useState(false);
    const style: StyleProp<ViewStyle> = [
        styles.box,
        multiline ? {height, alignItems: 'stretch'} : {height, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 10},
        (focused || active) && styles.boxFocused,
    ];
    return <View style={style}>{children(setFocused)}</View>;
}

interface ChipRowProps {
    chip: ChipEntry;
    onIncrement: () => void;
    onDecrement: () => void;
    onChangeText: (v: string) => void;
}

function ChipRow({chip, onIncrement, onDecrement, onChangeText}: ChipRowProps) {
    const hasCount = chip.count > 0;
    const review = !!chip.needsReview;
    return (
        <View style={[styles.chipRow, review && styles.chipRowReview]}>
            <ChipSwatch hex={chip.color} size={24}/>
            <View style={styles.chipLabel}>
                <Text style={type.numM}>{formatNumber(chip.denomination)}</Text>
                {review && <Badge label="Check" tone="amber" dot/>}
            </View>
            <View style={[styles.stepper, review && {borderColor: color.amber}]}>
                <Pressable
                    style={({pressed}) => [styles.stepMinus, pressed && hasCount && {opacity: 0.6}]}
                    onPress={onDecrement}
                    disabled={!hasCount}
                    accessibilityLabel={`One fewer ${chip.denomination} chip`}
                >
                    <Text style={[type.numM, {color: hasCount ? color.text : color.textTertiary}]}>−</Text>
                </Pressable>
                <TextInput
                    style={[styles.countInput, inputText(type.numM), !hasCount && {color: color.textTertiary}]}
                    value={chip.count === 0 ? '' : String(chip.count)}
                    onChangeText={onChangeText}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor={color.textTertiary}
                    selectionColor={color.lime}
                    textAlign="center"
                />
                <Pressable
                    style={({pressed}) => [styles.stepPlus, pressed && {opacity: 0.75}]}
                    onPress={onIncrement}
                    accessibilityLabel={`One more ${chip.denomination} chip`}
                >
                    <Icon name="plus" size={16} color={color.onAccent}/>
                </Pressable>
            </View>
            <Text style={[styles.subtotal, type.numS, {color: hasCount ? color.lime : color.textTertiary}]} numberOfLines={1}>
                {hasCount ? formatNumber(chip.denomination * chip.count) : '—'}
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: color.canvas},
    scroll: {flex: 1},
    scrollContent: {paddingHorizontal: SIDE, paddingTop: 4, gap: 22},
    section: {gap: 8},
    inlineRow: {flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start'},

    // ── Captured photo row ──
    photoRow: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingLeft: 10, paddingRight: 16, paddingVertical: 10,
        backgroundColor: color.surface, borderRadius: 18,
        borderWidth: 1, borderColor: color.borderSubtle,
    },
    thumbnail: {width: 52, height: 52, borderRadius: 12, backgroundColor: color.raised},

    // ── AI count card ──
    aiCard: {
        gap: 8, paddingHorizontal: 18, paddingVertical: 16, overflow: 'hidden',
        backgroundColor: color.limeSoft, borderRadius: 22,
        borderWidth: 1, borderColor: color.lime,
    },
    aiCardHeader: {flexDirection: 'row', alignItems: 'center', gap: 6},

    // ── Boxes (event picker, inputs) ──
    box: {
        backgroundColor: color.sunken, borderRadius: radius.md,
        borderWidth: 1, borderColor: color.borderStrong, overflow: 'hidden',
    },
    boxFocused: {borderColor: color.lime, borderWidth: 1.5},
    boxInput: {flex: 1, padding: 0, color: color.text},
    eventBox: {
        height: 64, flexDirection: 'row', alignItems: 'center', gap: 10,
        paddingLeft: 12, paddingRight: 14,
    },
    eventTile: {
        width: 40, height: 40, borderRadius: 10, backgroundColor: color.limeSoft,
        alignItems: 'center', justifyContent: 'center',
    },
    playersBox: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingHorizontal: 14, paddingVertical: 10,
    },
    playersField: {flex: 1, gap: 2},
    playersInput: {padding: 0, color: color.text},
    notesInput: {
        flex: 1, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12,
        color: color.text,
    },

    // ── Chip setup prompt ──
    setupPrompt: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        padding: 14, borderRadius: radius.lg,
        backgroundColor: color.limeSoft, borderWidth: 1, borderColor: 'rgba(212,232,21,0.35)',
    },
    setupTile: {
        width: 40, height: 40, borderRadius: 12, backgroundColor: color.limeSoft,
        alignItems: 'center', justifyContent: 'center',
    },

    // ── Chip breakdown ──
    breakdown: {
        paddingVertical: 4, backgroundColor: color.surface, borderRadius: 22,
        borderWidth: 1, borderColor: color.borderSubtle, overflow: 'hidden',
    },
    breakdownHeader: {
        flexDirection: 'row', alignItems: 'center', gap: 8,
        paddingLeft: 16, paddingRight: 14, paddingVertical: 12,
    },
    chipRow: {
        flexDirection: 'row', alignItems: 'center', gap: 10,
        paddingLeft: 16, paddingRight: 14, paddingVertical: 10,
        borderTopWidth: 1, borderTopColor: color.borderSubtle,
    },
    chipRowReview: {
        backgroundColor: color.amberSoft, paddingLeft: 14,
        borderLeftWidth: 2, borderLeftColor: color.amber,
    },
    chipLabel: {flex: 1, gap: 3, alignItems: 'flex-start'},
    stepper: {
        flexDirection: 'row', alignItems: 'center', padding: 1,
        backgroundColor: color.sunken, borderRadius: 12,
        borderWidth: 1, borderColor: color.borderStrong,
    },
    stepMinus: {width: 34, height: 36, alignItems: 'center', justifyContent: 'center'},
    countInput: {width: 44, height: 36, padding: 0, color: color.text},
    stepPlus: {
        width: 34, height: 36, borderRadius: 10, backgroundColor: color.lime,
        alignItems: 'center', justifyContent: 'center',
    },
    subtotal: {width: 62, textAlign: 'right'},
    syncRow: {
        flexDirection: 'row', alignItems: 'center', gap: 8,
        paddingHorizontal: 16, paddingVertical: 14,
        borderTopWidth: 1, borderTopColor: color.borderSubtle,
    },

    actions: {gap: 10, paddingTop: 6},

    // ── Event picker sheet ──
    scrim: {flex: 1, backgroundColor: color.overlay, justifyContent: 'flex-end'},
    sheet: {
        alignItems: 'center', gap: 12, maxHeight: '70%',
        paddingTop: 10, paddingHorizontal: 16,
        backgroundColor: color.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        borderWidth: 1, borderColor: color.borderSubtle,
    },
    sheetList: {paddingVertical: 4, backgroundColor: color.raised, borderRadius: radius.lg, overflow: 'hidden'},
    sheetRow: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13},
    sheetRowBorder: {borderTopWidth: 1, borderTopColor: color.borderSubtle},

    // ── Feedback ──
    feedbackContainer: {flex: 1, backgroundColor: color.canvas},
    feedbackHeader: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingLeft: SIDE, paddingRight: 16, paddingTop: 8, paddingBottom: 16,
    },
    feedbackForm: {
        flex: 1, overflow: 'hidden', backgroundColor: color.surface,
        borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    },

    // ── Full-size photo ──
    previewContainer: {flex: 1, backgroundColor: '#000'},
    previewImage: {position: 'absolute', left: 0, right: 0},
    previewClose: {position: 'absolute', left: 16},
    previewBottom: {position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center'},
});
