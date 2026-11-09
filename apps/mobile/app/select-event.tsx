// app/select-event.tsx
//
// Entry to the scan flow. Opened as `/select-event?eventId=…` from Live, the
// Capture sheet and an event's page, it resolves the event and goes straight
// to the camera (chipstack-modal), or to chip setup first when the event has
// no chips yet. Opened without an id it is the event picker. Follows the app
// theme, in the same idiom as the v2 sheets.

import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {SafeAreaView, useSafeAreaInsets} from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {formatDate, t} from '@/lib/i18n';
import {supabase} from '@/services/supabase';
import {radius, type Palette} from '@/constants/design';
import {AppThemeProvider, useStyles, useTheme} from '@/hooks/use-theme';
import {Icon} from '@/components/cs/icon';
import {Button} from '@/components/cs/controls';
import {NavBar, SIDE, SheetGrabber} from '@/components/cs/layout';
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {DEMO_EVENTS} from '@/services/screenshot-fixtures';
import ChipSetupModal from './chip-setup-modal';

interface Event {
    id: string;
    name: string;
    date: string;
    event_chips: { id: string; value: number; color: string | null }[];
}

const EVENT_SELECT = 'id, name, date, event_chips(id, value, color)';

export default function SelectEventRoute() {
    return (
        <AppThemeProvider>
            <SelectEventScreen/>
        </AppThemeProvider>
    );
}

function SelectEventScreen() {
    // When opened from an event detail, eventId is passed and the picker is skipped.
    // When opened from the generic "log a stack" entry, it's absent and we show the list.
    const {eventId} = useLocalSearchParams<{ eventId?: string }>();
    const launchedWithEvent = !!eventId;

    const router = useRouter();
    const insets = useSafeAreaInsets();
    const {c: color, t: type} = useTheme();
    const styles = useStyles(makeStyles);

    const [events, setEvents] = useState<Event[]>([]);
    const [loading, setLoading] = useState(true);
    const [setupEventId, setSetupEventId] = useState<string | null>(null);
    // If resolving a passed eventId fails, fall back to showing the picker.
    const [overrideList, setOverrideList] = useState(false);

    const resolving = launchedWithEvent && !overrideList;

    // Launched with an event id → resolve it straight through (no list).
    // Launched without → show the picker.
    useEffect(() => {
        if (eventId && !SCREENSHOT_MODE) {
            resolveSingle(eventId);
        } else {
            if (eventId) setOverrideList(true);
            loadList();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [eventId]);

    async function loadList() {
        if (SCREENSHOT_MODE) {
            setEvents(DEMO_EVENTS);
            setLoading(false);
            return;
        }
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

    const dateLabel = (iso: string) => (iso ? formatDate(iso, {month: 'short', day: 'numeric', year: 'numeric'}) : '');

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
                <ActivityIndicator size="large" color={color.accentInk}/>
                {setupModal}
            </View>
        );
    }

    return (
        // The native SafeAreaView measures this view, so it adds no top inset when
        // iOS presents the screen as a sheet below the status bar.
        <SafeAreaView edges={['top']} style={styles.container}>
            {Platform.OS === 'ios' && <SheetGrabber style={styles.grabber}/>}
            <NavBar title={t.events.select.title} onBack={() => router.back()} backIcon="close" style={styles.nav}/>

            {loading ? (
                <View style={styles.centered}>
                    <ActivityIndicator size="small" color={color.accentInk}/>
                </View>
            ) : events.length === 0 ? (
                <View style={[styles.centered, {paddingBottom: insets.bottom + 60}]}>
                    <View style={styles.emptyTile}>
                        <Icon name="trophy" size={30} color={color.textTertiary}/>
                    </View>
                    <Text style={[type.displayM, styles.center]}>{t.events.select.noEvents}</Text>
                    <Text style={[type.bodyM, styles.center, {color: color.textSecondary}]}>
                        {t.events.select.noEventsBody}
                    </Text>
                    <Button
                        label={t.events.shared.createEvent}
                        icon="plus"
                        size="sm"
                        onPress={() => router.push('/add-event')}
                        style={{alignSelf: 'center', marginTop: 8}}
                    />
                </View>
            ) : (
                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={[styles.scrollContent, {paddingBottom: insets.bottom + 24}]}
                    showsVerticalScrollIndicator={false}
                >
                    <Text style={[type.displayM, styles.heading]}>{t.events.select.heading}</Text>
                    {events.map(event => (
                        <EventRow
                            key={event.id}
                            name={event.name}
                            date={dateLabel(event.date)}
                            chipCount={event.event_chips.length}
                            onPress={() => pickEvent(event)}
                        />
                    ))}
                </ScrollView>
            )}

            {setupModal}
        </SafeAreaView>
    );
}

function EventRow({name, date, chipCount, onPress}: {
    name: string;
    date: string;
    chipCount: number;
    onPress: () => void;
}) {
    const {c: color, t: type} = useTheme();
    const styles = useStyles(makeStyles);
    return (
        <Pressable style={({pressed}) => [styles.row, pressed && {backgroundColor: color.raised}]} onPress={onPress}>
            <View style={styles.rowTile}>
                <Icon name="trophy" size={20} color={color.accentInk}/>
            </View>
            <View style={styles.rowText}>
                <Text style={type.labelL} numberOfLines={1}>{name}</Text>
                <Text style={[type.numS, {color: color.textTertiary}]}>{date}</Text>
            </View>
            {chipCount > 0 ? (
                <Text style={[type.bodyS, {color: color.textSecondary}]}>
                    {t.events.shared.chips(chipCount)}
                </Text>
            ) : (
                <Text style={[type.labelS, {color: color.accentInk}]}>{t.events.select.setUpChips}</Text>
            )}
            <Icon name="chevron-right" size={18} color={color.textTertiary}/>
        </Pressable>
    );
}

const makeStyles = (color: Palette) => StyleSheet.create({
    container: {flex: 1, backgroundColor: color.canvas},
    grabber: {marginTop: 8, marginBottom: 6},
    nav: {height: 'auto', paddingTop: 4, paddingBottom: 8},

    centered: {flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, paddingHorizontal: 40},
    center: {textAlign: 'center'},
    emptyTile: {
        width: 72, height: 72, borderRadius: 36, backgroundColor: color.raised,
        alignItems: 'center', justifyContent: 'center', marginBottom: 8,
    },

    scroll: {flex: 1},
    scrollContent: {paddingHorizontal: SIDE, paddingTop: 4, gap: 10},
    heading: {marginBottom: 8},
    row: {
        flexDirection: 'row', alignItems: 'center', gap: 14,
        backgroundColor: color.surface, borderRadius: radius.lg,
        borderWidth: 1, borderColor: color.borderSubtle,
        paddingLeft: 14, paddingRight: 12, paddingVertical: 14,
    },
    rowTile: {
        width: 44, height: 44, borderRadius: 12, backgroundColor: color.accentSoft,
        alignItems: 'center', justifyContent: 'center',
    },
    rowText: {flex: 1, gap: 3},
});
