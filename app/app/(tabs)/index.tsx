// app/(tabs)/index.tsx
import React, {useCallback, useEffect, useState} from 'react';
import {
    View, Text, ScrollView, Pressable,
    StyleSheet, ActivityIndicator, RefreshControl,
} from 'react-native';
import {useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useFocusEffect} from '@react-navigation/native';
import {IconSymbol} from '@/components/ui/icon-symbol';
import {supabase} from '@/services/supabase';
import {sendDebugEvent} from "@/services/mixpanel";
import PrimaryButton from "@/components/ui/primary-button";

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';
const MUTED = '#555e55';

interface ChipColor {
    color: string;
}

interface Event {
    id: string;
    name: string;
    date: string;
    buy_in: number;
    starting_stack: number;
    currency: string | null;
    status: string;
    event_chips: ChipColor[];
}

export default function EventsScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [events, setEvents] = useState<Event[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function fetchEvents() {
        try {
            setError(null);
            const {data, error: sbError} = await supabase
                .from('events')
                .select(`id, name, date, buy_in, starting_stack, currency, event_chips(color)`)
                .is('archived_at', null)
                .order('created_at', {ascending: false});

            if (sbError) throw sbError;
            setEvents(data ?? []);
        } catch (e: any) {
            setError('Failed to load events.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }

    // Reload whenever the tab comes into focus (e.g. after add-event dismisses)
    useFocusEffect(
        useCallback(() => {
            setLoading(true);
            fetchEvents();
        }, [])
    );

    const handleRefresh = () => {
        setRefreshing(true);
        fetchEvents();
    };

    const formatDate = (iso: string) => {
        if (!iso) return '—';
        return new Date(iso).toLocaleDateString('en-US', {
            month: 'short', day: 'numeric', year: 'numeric',
        });
    };

    function formatBuyIn(amount: number, currency: string | null) {
        return `${amount.toLocaleString()} ${currency ?? 'USD'}`;
    }

    return (
        <View style={[styles.container, {paddingTop: insets.top}]}>
            <View style={styles.header}>
                <Text style={styles.headerTitle}>Events</Text>

                <PrimaryButton
                    label="New Event"
                    variant={"pill"}
                    onPress={() => router.push('/add-event')}
                />
            </View>

            {loading ? (
                <View style={styles.centered}>
                    <ActivityIndicator color={ACCENT}/>
                </View>
            ) : error ? (
                <View style={styles.centered}>
                    <IconSymbol name="exclamationmark.circle" size={36} color={MUTED}/>
                    <Text style={styles.emptyTitle}>Something went wrong</Text>
                    <Text style={styles.emptyBody}>{error}</Text>
                    <Pressable style={styles.retryBtn} onPress={() => {
                        setLoading(true);
                        fetchEvents();
                    }}>
                        <Text style={styles.retryText}>Try again</Text>
                    </Pressable>
                </View>
            ) : events.length === 0 ? (
                <ScrollView
                    contentContainerStyle={styles.centeredScroll}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={handleRefresh}
                            tintColor={ACCENT}
                        />
                    }
                >
                    <View style={styles.centered}>
                        <IconSymbol name="trophy.fill" size={40} color={MUTED}/>
                        <Text style={styles.emptyTitle}>No events yet</Text>
                        <Text style={styles.emptyBody}>Tap "New Event" to add your first tournament</Text>
                    </View>
                </ScrollView>
            ) : (
                <ScrollView
                    contentContainerStyle={[styles.list, {paddingBottom: insets.bottom + 80}]}
                    showsVerticalScrollIndicator={false}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={handleRefresh}
                            tintColor={ACCENT}
                        />
                    }
                >
                    {events.map(event => (
                        <Pressable
                            key={event.id}
                            style={styles.card}
                            onPress={() => router.push({pathname: '/event-detail', params: {id: event.id}})}
                        >
                            <View style={styles.cardTop}>
                                <View style={{flex: 1}}>
                                    <View style={styles.cardMeta}>
                                        <View style={[
                                            styles.statusDot,
                                            {backgroundColor: event.status === 'active' ? ACCENT : MUTED}
                                        ]}/>
                                        <Text style={styles.cardDate}>{formatDate(event.date)}</Text>
                                    </View>
                                    <Text style={styles.cardName}>{event.name}</Text>
                                </View>
                                <IconSymbol name="chevron.right" size={16} color={MUTED}/>
                            </View>

                            <View style={styles.cardStats}>
                                <View style={styles.stat}>
                                    <Text style={styles.statLabel}>BUY-IN</Text>
                                    <Text style={styles.statValue}>
                                        {event.buy_in ? formatBuyIn(event.buy_in, event.currency) : '—'}
                                    </Text>
                                </View>
                                <View style={styles.statDivider}/>
                                <View style={styles.stat}>
                                    <Text style={styles.statLabel}>STACK</Text>
                                    <Text style={styles.statValue}>
                                        {event.starting_stack ? event.starting_stack.toLocaleString() : '—'}
                                    </Text>
                                </View>
                                <View style={styles.statDivider}/>
                                <View style={styles.stat}>
                                    <Text style={styles.statLabel}>CHIPS</Text>
                                    <View style={styles.chipDots}>
                                        {event.event_chips.length > 0
                                            ? event.event_chips.map((c, i) => (
                                                <View key={i}
                                                      style={[styles.chipDot, {backgroundColor: c.color ?? MUTED}]}/>
                                            ))
                                            : <Text style={styles.noneText}>—</Text>
                                        }
                                    </View>
                                </View>
                            </View>
                        </Pressable>
                    ))}
                </ScrollView>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: BG},
    header: {
        flexDirection: 'row', alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20, paddingVertical: 16,
    },
    headerTitle: {color: TEXT, fontSize: 28, fontWeight: '800', letterSpacing: -0.5},
    addBtn: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        backgroundColor: ACCENT, borderRadius: 20,
        paddingHorizontal: 14, paddingVertical: 8,
    },
    addBtnText: {color: '#000', fontWeight: '700', fontSize: 14},
    centered: {
        flex: 1, alignItems: 'center', justifyContent: 'center',
        gap: 12, paddingHorizontal: 40,
    },
    centeredScroll: {
        flex: 1, alignItems: 'center', justifyContent: 'center',
        gap: 12, paddingHorizontal: 40,
    },
    emptyTitle: {color: TEXT, fontSize: 18, fontWeight: '700'},
    emptyBody: {color: TEXT_DIM, fontSize: 14, textAlign: 'center', lineHeight: 20},
    retryBtn: {
        marginTop: 4, backgroundColor: SURFACE,
        borderWidth: 1, borderColor: BORDER,
        borderRadius: 20, paddingHorizontal: 20, paddingVertical: 10,
    },
    retryText: {color: TEXT, fontSize: 14, fontWeight: '600'},
    list: {paddingHorizontal: 20, paddingTop: 8, gap: 12},
    card: {
        backgroundColor: SURFACE, borderRadius: 16,
        borderWidth: 1, borderColor: BORDER, overflow: 'hidden',
    },
    cardTop: {
        flexDirection: 'row', alignItems: 'center',
        padding: 16, gap: 12,
    },
    cardMeta: {flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4},
    statusDot: {width: 6, height: 6, borderRadius: 3},
    cardDate: {color: TEXT_DIM, fontSize: 12},
    cardName: {color: TEXT, fontSize: 16, fontWeight: '700'},
    cardStats: {
        flexDirection: 'row',
        borderTopWidth: 1, borderTopColor: BORDER,
        paddingVertical: 12, paddingHorizontal: 16,
    },
    stat: {flex: 1, alignItems: 'center', gap: 4},
    statDivider: {width: 1, backgroundColor: BORDER, marginVertical: 2},
    statLabel: {color: MUTED, fontSize: 10, fontWeight: '700', letterSpacing: 0.8},
    statValue: {color: TEXT, fontSize: 14, fontWeight: '700'},
    chipDots: {flexDirection: 'row', gap: 4},
    chipDot: {width: 10, height: 10, borderRadius: 5},
    noneText: {color: MUTED, fontSize: 14},
});