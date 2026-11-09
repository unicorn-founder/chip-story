// app/chip-detail.tsx
//
// Confirm count (Figma "v2 · Confirm count — needs review"): the photo with
// its stack boxes, the AI total, blinds and players, and the per-denomination
// breakdown with the uncertain rows flagged "Check count". Also the manual
// fallback when counting failed (no AI params), and — with `snapshotId` — the
// editor for a saved scanned stack (Figma "v2 · Edit saved stack"): same
// layout, prefilled, rows show what they were edited from, plus Delete.
//
// Saves straight to stack_snapshots. A scanned save writes the AI result next
// to the confirmed counts (ai_total, ai_chip_counts, count_correct,
// corrections) so mistakes can be measured; `source` keeps its 'scan' default.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    View, Text, TextInput, Pressable, ScrollView,
    StyleSheet, KeyboardAvoidingView,
    Platform, Image, Alert, ActivityIndicator, Modal,
    type StyleProp, type TextStyle,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import { analytics } from '@/services/mixpanel';
import WebView from 'react-native-webview';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ChipSetupModal from './chip-setup-modal';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button, IconButton } from '@/components/cs/controls';
import { ChipSwatch, SectionLabel, SheetGrabber, SIDE } from '@/components/cs/layout';
import { Icon } from '@/components/cs/icon';
import { PhotoWithBoxes, decodeStacks } from '@/components/scan/stack-boxes';
import { deleteSnapshot } from '@/services/events';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_AI_COUNT, DEMO_EVENTS, DEMO_PHOTO_URI } from '@/services/screenshot-fixtures';
import { formatDate, formatNumber, formatTime, t } from '@/lib/i18n';

const copy = t.chips.confirm;

const TALLY_FORM_URL = 'https://tally.so/r/PdXPO0';
const FEEDBACK_STORAGE_KEY = 'feedback_shown';
const FEEDBACK_TRIGGER_COUNT = 5;

const DEFAULT_CHIP_DENOMS = [25, 100, 500, 1000, 5000];
const EVENT_SELECT = 'id, name, date, event_chips(id, value, color)';
const SNAPSHOT_SELECT = 'id, event_id, total_value, chip_counts, big_blind, players_remaining, total_players, notes, photo_url, ai_total, ai_chip_counts, corrections, created_at';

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

/** A saved snapshot, when editing. */
interface SavedSnapshot {
    id: string;
    event_id: string;
    total_value: number;
    chip_counts: { chip_id: string; value: number; count: number; subtotal: number }[] | null;
    big_blind: number | null;
    players_remaining: number | null;
    total_players: number | null;
    notes: string | null;
    photo_url: string | null;
    ai_total: number | null;
    ai_chip_counts: { value: number; count: number }[] | null;
    corrections: Correction[] | null;
    created_at: string;
}

export default function ChipDetailRoute() {
    return (
        <AppThemeProvider>
            <ChipDetailScreen />
        </AppThemeProvider>
    );
}

function ChipDetailScreen() {
    const params = useLocalSearchParams<{
        uri: string;
        eventId?: string;
        captureId?: string;
        aiTotal?: string;
        aiCounts?: string;
        /** Stack boxes for the photo (components/scan/stack-boxes encodeStacks). */
        aiStacks?: string;
        /** Edit a saved stack instead of confirming a new one. */
        snapshotId?: string;
        sheet?: string;
        photo?: string;
        feedback?: string;
    }>();
    const { uri, eventId, captureId, snapshotId } = params;
    const editing = !!snapshotId;
    // Screenshot builds open this screen straight from a deep link, with the demo
    // photo and AI count standing in for the processing screen's params.
    const aiTotal = params.aiTotal ?? (SCREENSHOT_MODE && !editing ? String(DEMO_AI_COUNT.total) : undefined);
    const aiCounts = params.aiCounts ?? (SCREENSHOT_MODE && !editing ? JSON.stringify(DEMO_AI_COUNT.denominations) : undefined);
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c: color, t: type } = useTheme();
    const styles = useStyles(makeStyles);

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
    const stacks = useMemo(() => decodeStacks(params.aiStacks), [params.aiStacks]);
    const aiTotalNum = aiTotal != null && aiTotal !== '' ? parseInt(aiTotal, 10) : null;
    const hasAi = aiDenoms.length > 0 || (aiTotalNum != null && !isNaN(aiTotalNum));
    const toCheck = stacks
        ? stacks.boxes.filter(b => b.review).length
        : aiDenoms.filter(d => d.needsReview).length;

    const [saved, setSaved] = useState<SavedSnapshot | null>(null);
    const photoUri = uri || saved?.photo_url || (SCREENSHOT_MODE ? DEMO_PHOTO_URI : undefined);

    const [events, setEvents] = useState<Event[]>([]);
    const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
    const [showEventPicker, setShowEventPicker] = useState(SCREENSHOT_MODE && params.sheet === 'event');
    const [eventsLoading, setEventsLoading] = useState(true);

    const [chips, setChips] = useState<ChipEntry[]>(
        DEFAULT_CHIP_DENOMS.map(d => ({ id: String(d), denomination: d, count: 0, color: null }))
    );
    const [saving, setSaving] = useState(false);

    const chipBreakdownTotal = chips.reduce((sum, c) => sum + c.denomination * c.count, 0);
    const totalChips = chips.reduce((sum, c) => sum + c.count, 0);

    // Mandatory total stack value
    const [manualTotalValue, setManualTotalValue] = useState<string>('');
    const parsedTotalValue = parseInt(manualTotalValue, 10);
    const hasTotalValue = manualTotalValue.trim() !== '' && !isNaN(parsedTotalValue) && parsedTotalValue > 0;

    const [bigBlind, setBigBlind] = useState<string>('');
    const [playersRemaining, setPlayersRemaining] = useState<string>('');
    const [totalPlayers, setTotalPlayers] = useState<string>('');
    const [notes, setNotes] = useState<string>('');
    const [showFeedback, setShowFeedback] = useState<boolean>(SCREENSHOT_MODE && params.feedback === '1');
    const [showChipSetup, setShowChipSetup] = useState(false);
    const [showImagePreview, setShowImagePreview] = useState(SCREENSHOT_MODE && params.photo === '1');
    const pendingSnapshotId = useRef<string | null>(null);
    const aiAppliedRef = useRef(false); // apply the AI total once; never fight the user
    const totalInputRef = useRef<TextInput>(null);
    // "Chip missing?" opens the event's chips; coming back reloads them and keeps
    // the counts already on screen, so a denomination that came into play mid-event
    // joins the breakdown at 0.
    const chipsOpened = useRef(false);
    const keepCounts = useRef(false);

    const eventHasChips = selectedEvent !== null && selectedEvent.event_chips.length > 0;
    const needsChipSetup = selectedEvent !== null && selectedEvent.event_chips.length === 0;
    const canSave = selectedEvent !== null && hasTotalValue && !saving && (!editing || saved !== null);

    useEffect(() => {
        async function loadEvents() {
            if (SCREENSHOT_MODE) {
                const demo: Event[] = DEMO_EVENTS.map(e => ({
                    id: e.id,
                    name: e.name,
                    date: e.date,
                    event_chips: e.event_chips.map(c => ({ id: c.id, value: c.value, color: c.color })),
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
                // Editing: the snapshot decides the event and every field.
                if (snapshotId) {
                    const { data: snap, error: snapErr } = await supabase
                        .from('stack_snapshots')
                        .select(SNAPSHOT_SELECT)
                        .eq('id', snapshotId)
                        .single();
                    if (snapErr || !snap) throw snapErr ?? new Error(copy.stackNotFound);
                    const { data: ev, error: evErr } = await supabase
                        .from('events')
                        .select(EVENT_SELECT)
                        .eq('id', snap.event_id)
                        .single();
                    if (evErr) throw evErr;
                    setSaved(snap as SavedSnapshot);
                    setEvents(ev ? [ev] : []);
                    setSelectedEvent(ev ?? null);
                    setManualTotalValue(String(snap.total_value));
                    setBigBlind(snap.big_blind ? String(snap.big_blind) : '');
                    setPlayersRemaining(snap.players_remaining ? String(snap.players_remaining) : '');
                    setTotalPlayers(snap.total_players ? String(snap.total_players) : '');
                    setNotes(snap.notes ?? '');
                    return;
                }

                const { data: { user } } = await supabase.auth.getUser();

                const [eventsRes, lastSnapshotRes] = await Promise.all([
                    supabase
                        .from('events')
                        .select(EVENT_SELECT)
                        .order('created_at', { ascending: false }),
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

                const pinned = eventId ? loadedEvents.find(e => e.id === eventId) : null;
                // @ts-ignore
                const lastEventId = lastSnapshotRes.data?.event_id;
                const lastUsed = lastEventId ? loadedEvents.find(e => e.id === lastEventId) : null;

                const targetEventId = pinned?.id ?? lastUsed?.id ?? loadedEvents[0]?.id;

                const { data: lastSnap } = await supabase
                    .from('stack_snapshots')
                    .select('big_blind, players_remaining, total_players')
                    .eq('event_id', targetEventId)
                    .order('created_at', { ascending: false })
                    .limit(1)
                    .maybeSingle();

                // @ts-ignore
                if (lastSnap?.big_blind) setBigBlind(String(lastSnap.big_blind));
                // @ts-ignore
                if (lastSnap?.total_players) setTotalPlayers(String(lastSnap.total_players));

                setSelectedEvent(pinned ?? lastUsed ?? (loadedEvents.length === 1 ? loadedEvents[0] : null));
            } catch (e) {
                console.error('loadEvents error:', e);
                if (snapshotId) Alert.alert(copy.loadFailed, e instanceof Error ? e.message : t.chips.pleaseTryAgain);
            } finally {
                setEventsLoading(false);
            }
        }

        loadEvents();
    }, [eventId, snapshotId]);

    // Counts a row starts from: the saved stack when editing, else the AI's (by
    // denomination value) when the selected event is the one it counted.
    const baseline = useMemo(() => {
        const m = new Map<number, number>();
        if (editing) {
            for (const cc of saved?.chip_counts ?? []) m.set(cc.value, (m.get(cc.value) ?? 0) + cc.count);
        } else if (selectedEvent && selectedEvent.id === eventId) {
            for (const d of aiDenoms) m.set(d.value, d.count);
        }
        return m;
    }, [editing, saved, selectedEvent, eventId, aiDenoms]);

    // Build chip rows from the event, overlaying the baseline counts.
    useEffect(() => {
        if (!selectedEvent) return;
        const applyAi = !editing && selectedEvent.id === eventId && aiDenoms.length > 0;
        const keep = keepCounts.current;
        keepCounts.current = false;
        if (selectedEvent.event_chips.length > 0) {
            setChips(prev => {
                const shown = new Map(prev.map(p => [p.id, p.count]));
                return [...selectedEvent.event_chips]
                    .sort((a, b) => a.value - b.value)
                    .map(c => ({
                        id: c.id,
                        denomination: c.value,
                        count: (keep ? shown.get(c.id) : undefined) ?? baseline.get(c.value) ?? 0,
                        color: c.color,
                        needsReview: applyAi ? aiDenoms.find(d => d.value === c.value)?.needsReview ?? false : false,
                    }));
            });
        } else {
            setChips(DEFAULT_CHIP_DENOMS.map(d => ({ id: String(d), denomination: d, count: baseline.get(d) ?? 0, color: null })));
        }
    }, [selectedEvent, eventId, aiDenoms, baseline, editing]);

    const selectedEventId = selectedEvent?.id;
    useFocusEffect(useCallback(() => {
        if (!chipsOpened.current || !selectedEventId || SCREENSHOT_MODE) return;
        chipsOpened.current = false;
        void supabase.from('events').select(EVENT_SELECT).eq('id', selectedEventId).single().then(({ data, error }) => {
            if (error || !data) return;
            keepCounts.current = true;
            setSelectedEvent(data);
            setEvents(prev => prev.map(e => (e.id === data.id ? data : e)));
        });
    }, [selectedEventId]));

    function openChips() {
        if (!selectedEvent) return;
        chipsOpened.current = true;
        router.push({ pathname: '/event-chips', params: { eventId: selectedEvent.id } });
    }

    // Pre-fill the total from the AI count (once).
    useEffect(() => {
        if (aiAppliedRef.current || editing) return;
        if (aiTotalNum != null && !isNaN(aiTotalNum)) {
            setManualTotalValue(String(aiTotalNum));
            aiAppliedRef.current = true;
        }
    }, [aiTotalNum, editing]);

    // Manual fallback: if no AI total, auto-fill the total from the breakdown the
    // user is entering by hand.
    useEffect(() => {
        if (!editing && !hasAi && chipBreakdownTotal > 0 && !hasTotalValue) {
            setManualTotalValue(String(chipBreakdownTotal));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chipBreakdownTotal]);

    function updateCount(id: string, delta: number) {
        Haptics.selectionAsync();
        setChips(prev => prev.map(c => c.id === id ? { ...c, count: Math.max(0, c.count + delta) } : c));
    }

    function setCountDirect(id: string, val: string) {
        const n = parseInt(val, 10);
        setChips(prev => prev.map(c => c.id === id ? { ...c, count: isNaN(n) ? 0 : Math.max(0, n) } : c));
    }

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

    async function checkFeedbackTrigger(userId: string): Promise<boolean> {
        try {
            const alreadyShown = await AsyncStorage.getItem(FEEDBACK_STORAGE_KEY);
            if (alreadyShown) return false;

            const { count } = await supabase
                .from('stack_snapshots')
                .select('*', { count: 'exact', head: true })
                .eq('user_id', userId);

            if ((count ?? 0) >= FEEDBACK_TRIGGER_COUNT) {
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

    const chipCountsForSave = () => chips
        .filter(c => c.count > 0)
        .map(c => ({ chip_id: c.id, value: c.denomination, count: c.count, subtotal: c.denomination * c.count }));

    async function saveSnapshot(): Promise<{ snapshotId: string | null; showingFeedback: boolean }> {
        if (!selectedEvent) return { snapshotId: null, showingFeedback: false };
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) throw new Error(copy.notSignedIn);

            const chipCounts = chipCountsForSave();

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

            const { data: snapshot, error: snapError } = await supabase
                .from('stack_snapshots')
                .insert({
                    ...(captureId ? { id: captureId } : {}),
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
                    const { error: photoErr } = await supabase
                        .from('stack_snapshots')
                        .update({ photo_url: uploaded })
                        .eq('id', snapshot.id);
                    if (photoErr) console.error('photo_url update failed:', photoErr);
                }
            }

            const showingFeedback = await checkFeedbackTrigger(user.id);
            return { snapshotId: snapshot.id, showingFeedback };
        } catch (e: any) {
            console.error('saveSnapshot error:', e);
            Alert.alert(copy.saveFailed, e.message ?? t.common.somethingWentWrongRetry);
            return { snapshotId: null, showingFeedback: false };
        }
    }

    /**
     * Editing: write the new numbers back. When the stack was scanned, the
     * AI-vs-confirmed fields are recomputed against the stored AI counts so
     * they keep describing what the user says is true.
     */
    async function saveEdit(): Promise<boolean> {
        if (!saved) return false;
        try {
            const chipCounts = chipCountsForSave();
            const aiCounts = saved.ai_chip_counts ?? [];
            let aiFields = {};
            if (aiCounts.length > 0) {
                const wasFlagged = (value: number) => saved.corrections?.find(x => x.value === value)?.needs_review ?? false;
                const values = new Set([...aiCounts.map(a => a.value), ...chips.map(c => c.denomination)]);
                const corrections: Correction[] = [...values]
                    .map((value): Correction | null => {
                        const aiCount = aiCounts.find(a => a.value === value)?.count ?? 0;
                        const finalCount = chips.find(c => c.denomination === value)?.count ?? 0;
                        if (aiCount === finalCount) return null;
                        return { value, ai_count: aiCount, final_count: finalCount, needs_review: wasFlagged(value) };
                    })
                    .filter((x): x is Correction => x !== null);
                aiFields = { count_correct: corrections.length === 0, corrections: corrections.length > 0 ? corrections : null };
            }
            const { error } = await supabase
                .from('stack_snapshots')
                .update({
                    total_value: parsedTotalValue,
                    chip_counts: chipCounts.length > 0 ? chipCounts : null,
                    big_blind: bigBlind ? parseInt(bigBlind, 10) : null,
                    players_remaining: playersRemaining ? parseInt(playersRemaining, 10) : null,
                    total_players: totalPlayers ? parseInt(totalPlayers, 10) : null,
                    notes: notes.trim() || null,
                    updated_at: new Date().toISOString(),
                    ...aiFields,
                })
                .eq('id', saved.id);
            if (error) throw error;
            return true;
        } catch (e: any) {
            console.error('saveEdit error:', e);
            Alert.alert(copy.saveFailed, e.message ?? t.common.somethingWentWrongRetry);
            return false;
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
        if (editing) {
            const ok = await saveEdit();
            setSaving(false);
            Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error);
            if (ok) router.back();
            return;
        }
        const { snapshotId, showingFeedback } = await saveSnapshot();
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
        const { snapshotId, showingFeedback } = await saveSnapshot();
        setSaving(false);
        if (snapshotId) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            if (showingFeedback) {
                pendingSnapshotId.current = snapshotId;
            } else {
                dismissFlow();
                router.push({ pathname: '/snapshot-detail', params: { snapshotId } });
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
            router.push({ pathname: '/snapshot-detail', params: { snapshotId: id } });
        } else {
            dismissFlow();
        }
    }

    function handleDelete() {
        if (!saved) return;
        Alert.alert(copy.deleteTitle, copy.deleteBody, [
            { text: t.common.cancel, style: 'cancel' },
            {
                text: t.common.delete, style: 'destructive', onPress: async () => {
                    try {
                        await deleteSnapshot(saved.id);
                        router.back();
                    } catch (e) {
                        Alert.alert(copy.deleteFailed, e instanceof Error ? e.message : t.chips.pleaseTryAgain);
                    }
                },
            },
        ]);
    }

    function retake() {
        router.replace({ pathname: '/chipstack-modal', params: eventId ? { eventId } : {} });
    }

    // Derived: big blinds the stack is worth, to one decimal
    const bbCount = hasTotalValue && Number(bigBlind) > 0
        ? formatNumber(parsedTotalValue / Number(bigBlind), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
        : null;

    const aiDiverges =
        !editing && hasAi && aiTotalNum != null && hasTotalValue && parsedTotalValue !== aiTotalNum;
    const savedAi = editing ? saved?.ai_total ?? null : null;
    // Where the total came from: typed, the AI's, or the AI's changed by hand.
    const totalKind: 'plain' | 'ai' | 'edited' = editing
        ? (savedAi != null && parsedTotalValue !== savedAi ? 'edited' : savedAi != null ? 'ai' : 'plain')
        : hasAi ? (aiDiverges ? 'edited' : 'ai') : 'plain';
    const totalLabel = { plain: copy.total, ai: copy.totalAi, edited: copy.totalEdited }[totalKind];

    const subtitle = editing
        ? [saved ? copy.savedAt(formatTime(saved.created_at)) : null, selectedEvent?.name]
            .filter(Boolean).join(' · ')
        : eventsLoading ? copy.loading : selectedEvent?.name ?? (events.length > 0 ? copy.selectAnEvent : '');
    const canPickEvent = !editing && events.length > 0;

    const saveLabel = saving ? t.chips.saving
        : !selectedEvent ? copy.selectAnEvent
            : !hasTotalValue ? copy.enterValue
                : editing ? copy.saveChanges : copy.saveTotal(formatNumber(parsedTotalValue));

    return (
        <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <View style={[styles.container, { paddingTop: insets.top }]}>
                {/* Header: close, title over the event (tap to change), retake */}
                <View style={styles.nav}>
                    <IconButton icon="close" onPress={() => router.back()} accessibilityLabel={t.common.close} />
                    <Pressable
                        style={styles.navTitle}
                        disabled={!canPickEvent}
                        onPress={() => setShowEventPicker(true)}
                        accessibilityRole={canPickEvent ? 'button' : undefined}
                        accessibilityLabel={canPickEvent ? t.chips.changeEvent : undefined}
                    >
                        <Text style={type.titleM} numberOfLines={1}>{editing ? copy.titleEdit : copy.title}</Text>
                        {subtitle ? (
                            <View style={styles.navSub}>
                                <Text style={[type.bodyS, { color: !selectedEvent && canPickEvent ? color.accentInk : color.textTertiary, flexShrink: 1 }]} numberOfLines={1}>
                                    {subtitle}
                                </Text>
                                {canPickEvent ? <Icon name="chevron-down" size={12} color={color.textTertiary} /> : null}
                            </View>
                        ) : null}
                    </Pressable>
                    <View style={styles.navSide}>
                        {!editing ? <IconButton icon="rotate" onPress={retake} accessibilityLabel={t.chips.retakePhoto} /> : null}
                    </View>
                </View>

                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {!editing && !eventsLoading && events.length === 0 ? (
                        <View style={styles.inlineRow}>
                            <Icon name="alert" size={16} color={color.textTertiary} />
                            <Text style={[type.bodyM, { color: color.textSecondary }]}>{copy.noEventsYet}</Text>
                            <Pressable onPress={() => router.push('/add-event')}>
                                <Text style={[type.labelM, { color: color.accentInk }]}>{copy.createOneFirst}</Text>
                            </Pressable>
                        </View>
                    ) : null}
                    {editing && eventsLoading ? <ActivityIndicator color={color.accentInk} style={{ marginTop: 24 }} /> : null}

                    {photoUri ? (
                        <PhotoWithBoxes uri={photoUri} stacks={editing ? null : stacks} onPress={() => setShowImagePreview(true)} />
                    ) : null}

                    {/* ── Total ── */}
                    <View style={styles.totalCard}>
                        <View style={styles.totalHead}>
                            {totalKind !== 'plain' ? <Icon name="sparkles" size={14} color={color.accentInk} /> : null}
                            <Text style={[type.overline, { color: color.accentInk, flex: 1 }]}>{totalLabel}</Text>
                            <Pressable hitSlop={10} onPress={() => totalInputRef.current?.focus()} accessibilityLabel={copy.editTotal}>
                                <Icon name="pencil" size={16} color={color.textTertiary} />
                            </Pressable>
                        </View>
                        <NumberInput
                            inputRef={totalInputRef}
                            style={[styles.totalInput, inputText(type.numXL, color)]}
                            value={manualTotalValue}
                            onChangeText={setManualTotalValue}
                            placeholder="0"
                        />
                        <View style={styles.badges}>
                            {bbCount !== null ? <Badge label={t.chips.bigBlinds(bbCount)} tone="neutral" /> : null}
                            {!editing && hasAi && toCheck > 0 ? (
                                <Badge label={stacks ? copy.stacksToCheck(toCheck) : copy.toCheck(toCheck)} tone="amber" />
                            ) : null}
                            {savedAi != null ? <Badge label={copy.aiSaid(formatNumber(savedAi))} tone="neutral" /> : null}
                        </View>
                        {aiDiverges ? (
                            <Pressable
                                style={styles.inlineRow}
                                onPress={() => {
                                    Haptics.selectionAsync();
                                    setManualTotalValue(String(aiTotalNum));
                                }}
                            >
                                <Icon name="sparkles" size={14} color={color.accentInk} />
                                <Text style={[type.labelM, { color: color.accentInk, flexShrink: 1 }]}>
                                    {copy.aiCounted(formatNumber(aiTotalNum!))}
                                </Text>
                            </Pressable>
                        ) : null}
                    </View>

                    {/* ── Big blind, players left ── */}
                    <View style={styles.cells}>
                        <View style={styles.cell}>
                            <View style={styles.cellHead}>
                                <Icon name="clock" size={14} color={color.textTertiary} />
                                <Text style={[type.overline, { color: color.textTertiary }]}>{copy.bigBlind}</Text>
                            </View>
                            <NumberInput
                                style={[styles.cellInput, inputText(type.numM, color)]}
                                value={bigBlind}
                                onChangeText={setBigBlind}
                                placeholder="—"
                            />
                        </View>
                        <View style={styles.cell}>
                            <View style={styles.cellHead}>
                                <Icon name="users" size={14} color={color.textTertiary} />
                                <Text style={[type.overline, { color: color.textTertiary }]}>{copy.playersLeft}</Text>
                            </View>
                            <View style={styles.playersRow}>
                                <NumberInput
                                    style={[styles.playersInput, inputText(type.numM, color)]}
                                    value={playersRemaining}
                                    onChangeText={setPlayersRemaining}
                                    placeholder="—"
                                    accessibilityLabel={copy.playersRemaining}
                                />
                                <Text style={[type.numM, { color: color.textTertiary }]}>/</Text>
                                <NumberInput
                                    style={[styles.playersInput, inputText(type.numM, color)]}
                                    value={totalPlayers}
                                    onChangeText={setTotalPlayers}
                                    placeholder="—"
                                    accessibilityLabel={copy.totalPlayers}
                                />
                            </View>
                        </View>
                    </View>

                    {/* ── Chip breakdown ── */}
                    {selectedEvent && (
                        needsChipSetup ? (
                            <Pressable
                                style={({ pressed }) => [styles.setupPrompt, pressed && { opacity: 0.85 }]}
                                onPress={() => setShowChipSetup(true)}
                            >
                                <View style={styles.setupTile}>
                                    <Icon name="camera" size={20} color={color.accentInk} />
                                </View>
                                <View style={{ flex: 1, gap: 2 }}>
                                    <Text style={type.labelL}>{copy.setUpChipsTitle}</Text>
                                    <Text style={[type.bodyS, { color: color.textSecondary }]}>
                                        {copy.setUpChipsBody}
                                    </Text>
                                </View>
                                <Icon name="chevron-right" size={18} color={color.textTertiary} />
                            </Pressable>
                        ) : eventHasChips ? (
                            <View style={styles.section}>
                                <SectionLabel
                                    label={copy.breakdown}
                                    count={copy.chipCount(totalChips)}
                                    action={totalChips > 0 ? copy.useTotal : undefined}
                                    onAction={() => {
                                        Haptics.selectionAsync();
                                        setManualTotalValue(String(chipBreakdownTotal));
                                    }}
                                />
                                <View style={styles.breakdown}>
                                    {chips.map((chip, i) => {
                                        const from = baseline.get(chip.denomination) ?? 0;
                                        const note = editing
                                            ? (saved && chip.count !== from ? copy.editedFrom(formatNumber(from)) : null)
                                            : chip.needsReview ? copy.checkCount : null;
                                        return (
                                            <ChipRow
                                                key={chip.id}
                                                chip={chip}
                                                note={note}
                                                first={i === 0}
                                                onIncrement={() => updateCount(chip.id, 1)}
                                                onDecrement={() => updateCount(chip.id, -1)}
                                                onChangeText={v => setCountDirect(chip.id, v)}
                                            />
                                        );
                                    })}
                                </View>
                                <Pressable
                                    onPress={openChips}
                                    accessibilityRole="button"
                                    hitSlop={8}
                                    style={({ pressed }) => [styles.inlineRow, pressed && { opacity: 0.6 }]}
                                >
                                    <Icon name="plus" size={16} color={color.accentInk} />
                                    <Text style={[type.labelM, { color: color.accentInk, flexShrink: 1 }]}>{copy.chipMissing}</Text>
                                </Pressable>
                            </View>
                        ) : null
                    )}

                    {/* ── Note ── */}
                    <View style={styles.note}>
                        <Icon name="pencil" size={16} color={color.textTertiary} />
                        <TextInput
                            style={[styles.noteInput, type.bodyM]}
                            value={notes}
                            onChangeText={setNotes}
                            placeholder={copy.addNote}
                            placeholderTextColor={color.textTertiary}
                            selectionColor={color.accentInk}
                            multiline
                        />
                    </View>
                </ScrollView>

                {/* ── Save ── */}
                <View style={[styles.footer, { paddingBottom: insets.bottom + 8 }]}>
                    <Button label={saveLabel} icon="check" onPress={handleSave} disabled={!canSave} loading={saving} />
                    {editing ? (
                        <Button label={copy.deleteStack} variant="ghost" onPress={handleDelete} disabled={!saved || saving} />
                    ) : (
                        <Button label={copy.saveAndShare} icon="share" variant="ghost" onPress={handleSaveAndShare} disabled={!canSave} />
                    )}
                </View>
            </View>

            {/* Event picker sheet */}
            <Modal
                visible={showEventPicker}
                transparent
                animationType="slide"
                onRequestClose={() => setShowEventPicker(false)}
            >
                <Pressable style={styles.scrim} onPress={() => setShowEventPicker(false)}>
                    <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
                        <SheetGrabber />
                        <Text style={type.titleM}>{copy.selectEvent}</Text>
                        <ScrollView showsVerticalScrollIndicator={false} style={{ alignSelf: 'stretch' }}>
                            <View style={styles.sheetList}>
                                {events.map((event, i) => {
                                    const selected = selectedEvent?.id === event.id;
                                    return (
                                        <Pressable
                                            key={event.id}
                                            style={({ pressed }) => [styles.sheetRow, i > 0 && styles.sheetRowBorder, pressed && { backgroundColor: color.surface }]}
                                            onPress={() => {
                                                Haptics.selectionAsync();
                                                setSelectedEvent(event);
                                                setShowEventPicker(false);
                                            }}
                                        >
                                            <View style={{ flex: 1, gap: 2 }}>
                                                <Text style={[type.labelL, selected && { color: color.accentInk }]} numberOfLines={1}>{event.name}</Text>
                                                <Text style={[type.numS, { color: color.textTertiary }]}>{eventDate(event.date)}</Text>
                                            </View>
                                            {selected && <Icon name="check" size={20} color={color.accentInk} />}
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
                <View style={[styles.feedbackContainer, { paddingTop: insets.top }]}>
                    <View style={styles.feedbackHeader}>
                        <View style={{ flex: 1, gap: 4 }}>
                            <Text style={type.displayM}>{copy.feedbackTitle}</Text>
                            <Text style={[type.bodyM, { color: color.textSecondary }]}>{copy.feedbackBody}</Text>
                        </View>
                        <Button label={t.common.skip} variant="ghost" size="sm" onPress={() => handleFeedbackDone()} />
                    </View>
                    <View style={[styles.feedbackForm, { paddingBottom: insets.bottom }]}>
                        <WebView
                            source={{ uri: TALLY_FORM_URL }}
                            style={{ flex: 1, backgroundColor: color.surface }}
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
                            const { data, error } = await supabase
                                .from('events')
                                .select(EVENT_SELECT)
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
                        source={{ uri: photoUri }}
                        style={[styles.previewImage, { top: insets.top + 22, bottom: insets.bottom + 76 }]}
                        resizeMode="contain"
                    />
                    <IconButton
                        icon="close"
                        variant="glass"
                        accessibilityLabel={t.common.close}
                        onPress={() => setShowImagePreview(false)}
                        style={[styles.previewClose, { top: insets.top + 4 }]}
                    />
                    {!editing ? (
                        <View style={[styles.previewBottom, { paddingBottom: insets.bottom + 8 }]}>
                            <Button label={t.chips.retakePhoto} icon="camera" size="sm" onPress={retake} style={{ alignSelf: 'center' }} />
                        </View>
                    ) : null}
                </View>
            </Modal>
        </KeyboardAvoidingView>
    );
}

function eventDate(iso: string) {
    if (!iso) return '';
    return formatDate(iso, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** A text style for a single-line input: the type ramp's face and size, without its line height (which offsets iOS input text). */
function inputText(t: TextStyle, c: Palette): TextStyle {
    return { fontFamily: t.fontFamily, fontSize: t.fontSize, letterSpacing: t.letterSpacing, color: c.text };
}

/** "24500" → "24,500" for display; anything that isn't plain digits is shown as typed. */
function groupDigits(v: string): string {
    return /^\d+$/.test(v) ? formatNumber(Number(v)) : v;
}

/**
 * Numeric input that shows grouped digits while it isn't being edited. The
 * state always holds the raw digits the user typed — formatting is display-only.
 */
function NumberInput({ value, onChangeText, placeholder, style, inputRef, accessibilityLabel }: {
    value: string;
    onChangeText: (v: string) => void;
    placeholder: string;
    style?: StyleProp<TextStyle>;
    inputRef?: React.Ref<TextInput>;
    accessibilityLabel?: string;
}) {
    const { c } = useTheme();
    const [focused, setFocused] = useState(false);
    return (
        <TextInput
            ref={inputRef}
            style={style}
            value={focused ? value : groupDigits(value)}
            onChangeText={onChangeText}
            keyboardType="numeric"
            placeholder={placeholder}
            placeholderTextColor={c.textTertiary}
            selectionColor={c.accentInk}
            allowFontScaling={false}
            returnKeyType="done"
            accessibilityLabel={accessibilityLabel}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
        />
    );
}

/** One denomination: swatch, value (with "Check count" / "Edited from …"), − count + stepper, subtotal. */
function ChipRow({ chip, note, first, onIncrement, onDecrement, onChangeText }: {
    chip: ChipEntry;
    note: string | null;
    first: boolean;
    onIncrement: () => void;
    onDecrement: () => void;
    onChangeText: (v: string) => void;
}) {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    const hasCount = chip.count > 0;
    return (
        <View style={[styles.chipRow, !first && styles.chipRowBorder, note && { backgroundColor: c.amberSoft }]}>
            <ChipSwatch hex={chip.color} size={30} />
            <View style={styles.chipLabel}>
                <Text style={t.numM}>{formatNumber(chip.denomination)}</Text>
                {note ? <Text style={[t.labelS, { color: c.amber }]}>{note}</Text> : null}
            </View>
            <View style={styles.stepper}>
                <Pressable
                    style={({ pressed }) => [styles.stepBtn, pressed && hasCount && { opacity: 0.6 }]}
                    onPress={onDecrement}
                    disabled={!hasCount}
                    accessibilityLabel={copy.oneFewer(formatNumber(chip.denomination))}
                >
                    <Text style={[t.numM, { color: hasCount ? c.text : c.textTertiary }]}>−</Text>
                </Pressable>
                <TextInput
                    style={[styles.countInput, inputText(t.numM, c), !hasCount && { color: c.textTertiary }]}
                    value={chip.count === 0 ? '' : String(chip.count)}
                    onChangeText={onChangeText}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor={c.textTertiary}
                    selectionColor={c.accentInk}
                    textAlign="center"
                    accessibilityLabel={copy.chipsOf(formatNumber(chip.denomination))}
                />
                <Pressable
                    style={({ pressed }) => [styles.stepBtn, styles.stepPlus, pressed && { opacity: 0.75 }]}
                    onPress={onIncrement}
                    accessibilityLabel={copy.oneMore(formatNumber(chip.denomination))}
                >
                    <Icon name="plus" size={16} color={c.onAccent} />
                </Pressable>
            </View>
            <Text style={[styles.subtotal, t.numS, { color: hasCount ? c.textSecondary : c.textTertiary }]} numberOfLines={1}>
                {formatNumber(chip.denomination * chip.count)}
            </Text>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    scroll: { flex: 1 },
    scrollContent: { paddingHorizontal: SIDE, paddingTop: 8, paddingBottom: 24, gap: 18 },
    section: { gap: 12 },
    inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },

    // ── Header ──
    nav: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SIDE, paddingTop: 8, paddingBottom: 10 },
    navTitle: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 8 },
    navSub: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
    navSide: { width: 44 },

    // ── Total ──
    totalCard: {
        gap: 8, paddingHorizontal: 20, paddingVertical: 18,
        backgroundColor: c.surface, borderRadius: radius.lg,
        borderWidth: 1.5, borderColor: c.accentInk,
    },
    totalHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    totalInput: { padding: 0, minHeight: 48 },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

    // ── Big blind, players ──
    cells: { flexDirection: 'row', gap: 10 },
    cell: {
        flex: 1, gap: 8, paddingHorizontal: 14, paddingVertical: 12,
        backgroundColor: c.surface, borderRadius: radius.md,
        borderWidth: 1, borderColor: c.borderSubtle,
    },
    cellHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    cellInput: { padding: 0 },
    playersRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    playersInput: { padding: 0, flexShrink: 1, minWidth: 28 },

    // ── Chip setup prompt ──
    setupPrompt: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        padding: 14, borderRadius: radius.lg,
        backgroundColor: c.accentSoft, borderWidth: 1, borderColor: c.borderStrong,
    },
    setupTile: {
        width: 40, height: 40, borderRadius: 12, backgroundColor: c.accentSoft,
        alignItems: 'center', justifyContent: 'center',
    },

    // ── Chip breakdown ──
    breakdown: {
        backgroundColor: c.surface, borderRadius: radius.lg,
        borderWidth: 1, borderColor: c.borderSubtle, overflow: 'hidden',
    },
    chipRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 58 },
    chipRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderStrong },
    chipLabel: { flex: 1, gap: 2 },
    stepper: {
        flexDirection: 'row', alignItems: 'center',
        backgroundColor: c.raised, borderRadius: radius.sm,
    },
    stepBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
    stepPlus: { backgroundColor: c.accent, borderRadius: radius.sm },
    countInput: { width: 34, height: 34, padding: 0 },
    subtotal: { width: 58, textAlign: 'right' },

    // ── Note ──
    note: {
        flexDirection: 'row', alignItems: 'center', gap: 10,
        paddingHorizontal: 16, paddingVertical: 12, minHeight: 49,
        backgroundColor: c.surface, borderRadius: radius.md,
        borderWidth: 1, borderColor: c.borderSubtle,
    },
    noteInput: { flex: 1, padding: 0, maxHeight: 120 },

    // ── Footer ──
    footer: {
        paddingHorizontal: SIDE, paddingTop: 12, gap: 2,
        backgroundColor: c.canvas, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderSubtle,
    },

    // ── Event picker sheet ──
    scrim: { flex: 1, backgroundColor: c.overlay, justifyContent: 'flex-end' },
    sheet: {
        alignItems: 'center', gap: 12, maxHeight: '70%',
        paddingTop: 10, paddingHorizontal: 16,
        backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        borderWidth: 1, borderColor: c.borderSubtle,
    },
    sheetList: { paddingVertical: 4, backgroundColor: c.raised, borderRadius: radius.lg, overflow: 'hidden' },
    sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
    sheetRowBorder: { borderTopWidth: 1, borderTopColor: c.borderSubtle },

    // ── Feedback ──
    feedbackContainer: { flex: 1, backgroundColor: c.canvas },
    feedbackHeader: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingLeft: SIDE, paddingRight: 16, paddingTop: 8, paddingBottom: 16,
    },
    feedbackForm: {
        flex: 1, overflow: 'hidden', backgroundColor: c.surface,
        borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    },

    // ── Full-size photo ──
    previewContainer: { flex: 1, backgroundColor: '#000' },
    previewImage: { position: 'absolute', left: 0, right: 0 },
    previewClose: { position: 'absolute', left: 16 },
    previewBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
});
