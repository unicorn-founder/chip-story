import React, { useState } from 'react';
import {
  View, Text, ScrollView, Pressable,
  StyleSheet, Image, Dimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconSymbol } from '@/components/ui/icon-symbol';

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';
const MUTED = '#555e55';

// Mock data — replace with Supabase query
const MOCK_EVENTS = [
  {
    id: '1',
    name: 'WSOP Main Event 2026',
    date: 'Apr 3, 2026',
    buyIn: 10000,
    chipCount: 50000,
    status: 'active',
    chipColors: ['#fbbf24', '#f87171', '#818cf8'],
  },
  {
    id: '2',
    name: 'EPT Barcelona',
    date: 'Mar 18, 2026',
    buyIn: 5300,
    chipCount: 30000,
    status: 'finished',
    chipColors: ['#6ee7b7', '#f87171'],
  },
];

export default function EventsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Events</Text>
          <Pressable
              style={styles.addBtn}
              onPress={() => router.push('/add-event')}
          >
            <IconSymbol name="plus" size={16} color="#000" />
            <Text style={styles.addBtnText}>New Event</Text>
          </Pressable>
        </View>

        <ScrollView
            contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 80 }]}
            showsVerticalScrollIndicator={false}
        >
          {MOCK_EVENTS.length === 0 && (
              <View style={styles.empty}>
                <IconSymbol name="trophy.fill" size={40} color={MUTED} />
                <Text style={styles.emptyTitle}>No events yet</Text>
                <Text style={styles.emptyBody}>Tap "New Event" to add your first tournament</Text>
              </View>
          )}
          {MOCK_EVENTS.map(event => (
              <Pressable
                  key={event.id}
                  style={styles.card}
                  onPress={() => router.push({ pathname: '/event-detail', params: { id: event.id } })}
              >
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.cardMeta}>
                      <View style={[
                        styles.statusDot,
                        { backgroundColor: event.status === 'active' ? ACCENT : MUTED }
                      ]} />
                      <Text style={styles.cardDate}>{event.date}</Text>
                    </View>
                    <Text style={styles.cardName}>{event.name}</Text>
                  </View>
                  <IconSymbol name="chevron.right" size={16} color={MUTED} />
                </View>

                <View style={styles.cardStats}>
                  <View style={styles.stat}>
                    <Text style={styles.statLabel}>BUY-IN</Text>
                    <Text style={styles.statValue}>${event.buyIn.toLocaleString()}</Text>
                  </View>
                  <View style={styles.statDivider} />
                  <View style={styles.stat}>
                    <Text style={styles.statLabel}>STACK</Text>
                    <Text style={styles.statValue}>{event.chipCount.toLocaleString()}</Text>
                  </View>
                  <View style={styles.statDivider} />
                  <View style={styles.stat}>
                    <Text style={styles.statLabel}>CHIPS</Text>
                    <View style={styles.chipDots}>
                      {event.chipColors.map((c, i) => (
                          <View key={i} style={[styles.chipDot, { backgroundColor: c }]} />
                      ))}
                    </View>
                  </View>
                </View>
              </Pressable>
          ))}
        </ScrollView>
      </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BG },
  header: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 16,
  },
  headerTitle: { color: TEXT, fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  addBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: ACCENT, borderRadius: 20,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  addBtnText: { color: '#000', fontWeight: '700', fontSize: 14 },
  list: { paddingHorizontal: 20, paddingTop: 8, gap: 12 },
  empty: { alignItems: 'center', marginTop: 80, gap: 10 },
  emptyTitle: { color: TEXT, fontSize: 18, fontWeight: '700' },
  emptyBody: { color: TEXT_DIM, fontSize: 14, textAlign: 'center' },
  card: {
    backgroundColor: SURFACE, borderRadius: 16,
    borderWidth: 1, borderColor: BORDER, overflow: 'hidden',
  },
  cardTop: {
    flexDirection: 'row', alignItems: 'center',
    padding: 16, gap: 12,
  },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  cardDate: { color: TEXT_DIM, fontSize: 12 },
  cardName: { color: TEXT, fontSize: 16, fontWeight: '700' },
  cardStats: {
    flexDirection: 'row',
    borderTopWidth: 1, borderTopColor: BORDER,
    paddingVertical: 12, paddingHorizontal: 16,
  },
  stat: { flex: 1, alignItems: 'center', gap: 4 },
  statDivider: { width: 1, backgroundColor: BORDER, marginVertical: 2 },
  statLabel: { color: MUTED, fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  statValue: { color: TEXT, fontSize: 14, fontWeight: '700' },
  chipDots: { flexDirection: 'row', gap: 4 },
  chipDot: { width: 10, height: 10, borderRadius: 5 },
});