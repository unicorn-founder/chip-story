import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {IconSymbol} from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';
import {supabase} from '@/services/supabase';
import ChipSetupModal from './chip-setup-modal';

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const MUTED = '#555e55';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';

interface Event {
    id: string;
    name: string;
    date: string;
    event_chips: { id: string; value: number; color: string | null }[];
}

const EVENT_SELECT = 'id, name, date, event_chips(id, value, color)';

export default function SelectEventScreen() {
    // When opened from an event detail, eventId is passed and the picker is skipped.
    // When opened from the generic "log a stack" entry, it's absent and we show the list.
    const {eventId} = useLocalSearchParams<{ eventId?: string }>();
    const launchedWithEvent = !!eventId;

    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [events, setEvents] = useState<Event[]>([]);
    const [loading, setLoading] = useState(true);
    const [setupEventId, setSetupEventId] = useState<string | null>(null);
    // If resolving a passed eventId fails, fall back to showing the picker.
    const [overrideList, setOverrideList] = useState(false);

    const resolving = launchedWithEvent && !overrideList;

    // Launched with an event id → resolve it straight through (no list).
    // Launched without → show the picker.
    useEffect(() => {
        if (eventId) {
            resolveSingle(eventId);
        } else {
            loadList();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [eventId]);

    async function loadList() {
        try {
            const {data, error} = await supabase
                .from('events')
                .select(EVENT_SELECT)
                .order('created_at', {ascending: false});
            if (error) throw error;
            setEvents(data ?? []);
        } catch (e) {
            console.error('loadEvents error:', e);
        } finally {
            setLoading(false);
        }
    }

    async function resolveSingle(id: string) {
        try {
            const {data, error} = await supabase
                .from('events')
                .select(EVENT_SELECT)
                .eq('id', id)
                .single();
            if (error || !data) throw error ?? new Error('Event not found');

            if (data.event_chips.length > 0) {
                router.replace({pathname: '/chipstack-modal', params: {eventId: id}});
            } else {
                // Needs chip setup first; show the modal over the spinner.
                setSetupEventId(id);
            }
        } catch (e) {
            // Bad id / fetch failed → fall back to the picker.
            console.error('resolveSingle error:', e);
            setOverrideList(true);
            loadList();
        }
    }

    // Launched-with-event uses replace (don't keep select-event in the stack so back
    // returns to the event detail); the picker path uses push (back returns to list).
    const goToCamera = (id: string) => {
        if (launchedWithEvent) {
            router.replace({pathname: '/chipstack-modal', params: {eventId: id}});
        } else {
            router.push({pathname: '/chipstack-modal', params: {eventId: id}});
        }
    };

    // Count needs the event's chip references, so an event with no chips must be
    // set up first. With chips, go straight to the camera.
    const pickEvent = (event: Event) => {
        Haptics.selectionAsync();
        if (event.event_chips.length > 0) {
            goToCamera(event.id);
        } else {
            setSetupEventId(event.id);
        }
    };

    const closeSetup = () => {
        setSetupEventId(null);
        // If we came in with an event and the user backed out of setup, return to
        // the event detail rather than stranding them on a blank spinner.
        if (launchedWithEvent && !overrideList) router.back();
    };

    const completeSetup = async () => {
        const id = setupEventId;
        if (!id) return;
        try {
            const {data, error} = await supabase
                .from('events')
                .select(EVENT_SELECT)
                .eq('id', id)
                .single();
            setSetupEventId(null);
            if (!error && data) {
                setEvents(prev => prev.map(e => (e.id === data.id ? data : e)));
                if (data.event_chips.length > 0) goToCamera(id);
            }
        } catch (e) {
            console.error('refetch after setup error:', e);
            setSetupEventId(null);
        }
    };

    const formatDate = (iso: string) => {
        if (!iso) return '';
        return new Date(iso).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
    };

    const setupModal = (
        <Modal
            visible={!!setupEventId}
            animationType="slide"
            onRequestClose={closeSetup}
        >
            {setupEventId && (
                <ChipSetupModal
                    eventId={setupEventId}
                    onClose={closeSetup}
                    onComplete={completeSetup}
                />
            )}
        </Modal>
    );

    // Resolving a passed event id: show only a spinner, never the picker.
    if (resolving) {
        return (
            <View style={[styles.container, styles.centered]}>
                <ActivityIndicator size="large" color={ACCENT}/>
                {setupModal}
            </View>
        );
    }

    return (
        <View style={[styles.container, {paddingTop: insets.top}]}>
            <View style={styles.header}>
                <Pressable style={styles.backBtn} onPress={() => router.back()}>
                    <IconSymbol name="chevron.left" size={18} color={TEXT}/>
                </Pressable>
                <Text style={styles.headerTitle}>Select Event</Text>
                <View style={{width: 36}}/>
            </View>

            {loading ? (
                <View style={styles.centered}>
                    <ActivityIndicator size="small" color={ACCENT}/>
                </View>
            ) : events.length === 0 ? (
                <View style={styles.centered}>
                    <IconSymbol name="trophy" size={40} color={MUTED}/>
                    <Text style={styles.emptyTitle}>No events yet</Text>
                    <Text style={styles.emptyBody}>Create an event to start logging stacks.</Text>
                    <Pressable style={styles.createBtn} onPress={() => router.push('/add-event')}>
                        <Text style={styles.createBtnText}>Create Event</Text>
                    </Pressable>
                </View>
            ) : (
                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={[styles.scrollContent, {paddingBottom: insets.bottom + 24}]}
                    showsVerticalScrollIndicator={false}
                >
                    <Text style={styles.hint}>Which event are these chips for?</Text>
                    {events.map(event => {
                        const hasChips = event.event_chips.length > 0;
                        return (
                            <Pressable key={event.id} style={styles.row} onPress={() => pickEvent(event)}>
                                <View style={styles.rowIcon}>
                                    <IconSymbol name="trophy.fill" size={16} color={ACCENT}/>
                                </View>
                                <View style={{flex: 1}}>
                                    <Text style={styles.rowName}>{event.name}</Text>
                                    <Text style={styles.rowSub}>{formatDate(event.date)}</Text>
                                </View>
                                {hasChips ? (
                                    <Text style={styles.chipCount}>
                                        {event.event_chips.length} chip{event.event_chips.length === 1 ? '' : 's'}
                                    </Text>
                                ) : (
                                    <Text style={styles.setupNeeded}>Set up chips</Text>
                                )}
                                <IconSymbol name="chevron.right" size={14} color={MUTED}/>
                            </Pressable>
                        );
                    })}
                </ScrollView>
            )}

            {setupModal}
        </View>
    );
}

const styles = StyleSheet.create({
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

    centered: {flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10, paddingHorizontal: 40},
    emptyTitle: {color: TEXT, fontSize: 18, fontWeight: '700', marginTop: 8},
    emptyBody: {color: TEXT_DIM, fontSize: 14, textAlign: 'center', lineHeight: 20},
    createBtn: {
        marginTop: 12, backgroundColor: ACCENT, borderRadius: 14,
        paddingVertical: 14, paddingHorizontal: 32,
    },
    createBtnText: {color: BG, fontSize: 15, fontWeight: '700'},

    scroll: {flex: 1},
    scrollContent: {paddingHorizontal: 20, paddingTop: 20},
    hint: {color: TEXT_DIM, fontSize: 14, marginBottom: 16},
    row: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        backgroundColor: SURFACE, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 14, paddingVertical: 14,
        marginBottom: 10,
    },
    rowIcon: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: ACCENT + '18',
        justifyContent: 'center', alignItems: 'center',
    },
    rowName: {color: TEXT, fontSize: 15, fontWeight: '600'},
    rowSub: {color: TEXT_DIM, fontSize: 12, marginTop: 2},
    chipCount: {color: TEXT_DIM, fontSize: 12, fontWeight: '600'},
    setupNeeded: {color: ACCENT, fontSize: 12, fontWeight: '700'},
});
