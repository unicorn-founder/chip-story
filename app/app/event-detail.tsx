// app/event-detail.tsx
import React, { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, Pressable,
  StyleSheet, ActivityIndicator, Dimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { supabase } from '@/services/supabase';
import Svg, { Polyline, Circle, Line, Text as SvgText } from 'react-native-svg';

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const TEXT_COLOR = '#eef0ee';
const TEXT_DIM = '#8a918a';
const MUTED = '#555e55';

const CHART_WIDTH = Dimensions.get('window').width - 40;
const CHART_HEIGHT = 200;
const CHART_PADDING = { top: 20, right: 16, bottom: 32, left: 52 };

interface Event {
  id: string;
  name: string;
  date: string;
  buy_in: number | null;
  starting_stack: number | null;
  location: string | null;
}

interface Snapshot {
  id: string;
  total_value: number;
  chip_counts: Record<string, number>;
  created_at: string;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit',
  });
}

function formatDate(iso: string) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
  });
}

function abbreviateValue(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
  return n.toString();
}

/* ── Minimal SVG line chart ── */
function StackChart({
  snapshots,
  startingStack,
}: {
  snapshots: Snapshot[];
  startingStack: number | null;
}) {
  if (snapshots.length === 0) {
    return (
      <View style={chartStyles.empty}>
        <IconSymbol name="chart.line.uptrend.xyaxis" size={28} color={MUTED} />
        <Text style={chartStyles.emptyText}>No snapshots yet</Text>
      </View>
    );
  }

  const values = snapshots.map(s => s.total_value);
  const minVal = Math.min(...values, startingStack ?? Infinity);
  const maxVal = Math.max(...values, startingStack ?? -Infinity);
  const range = maxVal - minVal || 1;

  const plotW = CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right;
  const plotH = CHART_HEIGHT - CHART_PADDING.top - CHART_PADDING.bottom;

  const points = snapshots.map((s, i) => {
    const x = CHART_PADDING.left + (snapshots.length === 1
      ? plotW / 2
      : (i / (snapshots.length - 1)) * plotW);
    const y = CHART_PADDING.top + plotH - ((s.total_value - minVal) / range) * plotH;
    return { x, y, value: s.total_value, time: formatTime(s.created_at) };
  });

  const polylinePoints = points.map(p => `${p.x},${p.y}`).join(' ');

  // Y-axis labels (3 ticks)
  const yTicks = [minVal, minVal + range / 2, maxVal];

  // Starting stack reference line
  const startY = startingStack != null
    ? CHART_PADDING.top + plotH - ((startingStack - minVal) / range) * plotH
    : null;

  return (
    <View style={chartStyles.container}>
      <Svg width={CHART_WIDTH} height={CHART_HEIGHT}>
        {/* Y-axis ticks */}
        {yTicks.map((tick, i) => {
          const y = CHART_PADDING.top + plotH - ((tick - minVal) / range) * plotH;
          return (
            <React.Fragment key={`y-${i}`}>
              <Line
                x1={CHART_PADDING.left} y1={y}
                x2={CHART_WIDTH - CHART_PADDING.right} y2={y}
                stroke={BORDER} strokeWidth={1}
              />
              <SvgText
                x={CHART_PADDING.left - 8} y={y + 4}
                fill={MUTED} fontSize={10} textAnchor="end"
              >
                {abbreviateValue(Math.round(tick))}
              </SvgText>
            </React.Fragment>
          );
        })}

        {/* Starting stack reference line */}
        {startY != null && (
          <>
            <Line
              x1={CHART_PADDING.left} y1={startY}
              x2={CHART_WIDTH - CHART_PADDING.right} y2={startY}
              stroke={ACCENT} strokeWidth={1} strokeDasharray="4,4" opacity={0.4}
            />
            <SvgText
              x={CHART_WIDTH - CHART_PADDING.right} y={startY - 6}
              fill={ACCENT} fontSize={9} textAnchor="end" opacity={0.6}
            >
              start
            </SvgText>
          </>
        )}

        {/* Line */}
        <Polyline
          points={polylinePoints}
          fill="none"
          stroke={ACCENT}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Data points */}
        {points.map((p, i) => (
          <React.Fragment key={`dot-${i}`}>
            <Circle cx={p.x} cy={p.y} r={4} fill={ACCENT} />
            <Circle cx={p.x} cy={p.y} r={2} fill={BG} />
          </React.Fragment>
        ))}

        {/* X-axis time labels (first, last, or single) */}
        {points.length === 1 ? (
          <SvgText
            x={points[0].x} y={CHART_HEIGHT - 4}
            fill={TEXT_DIM} fontSize={10} textAnchor="middle"
          >
            {points[0].time}
          </SvgText>
        ) : (
          <>
            <SvgText
              x={points[0].x} y={CHART_HEIGHT - 4}
              fill={TEXT_DIM} fontSize={10} textAnchor="start"
            >
              {points[0].time}
            </SvgText>
            <SvgText
              x={points[points.length - 1].x} y={CHART_HEIGHT - 4}
              fill={TEXT_DIM} fontSize={10} textAnchor="end"
            >
              {points[points.length - 1].time}
            </SvgText>
          </>
        )}
      </Svg>
    </View>
  );
}

/* ── Main screen ── */
export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [event, setEvent] = useState<Event | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function fetchData() {
    try {
      setError(null);

      const [eventRes, snapshotsRes] = await Promise.all([
        supabase
          .from('events')
          .select('id, name, date, buy_in, starting_stack, location')
          .eq('id', id)
          .single(),
        supabase
          .from('stack_snapshots')
          .select('id, total_value, chip_counts, created_at')
          .eq('event_id', id)
          .order('created_at', { ascending: true }),
      ]);

      if (eventRes.error) throw eventRes.error;
      if (snapshotsRes.error) throw snapshotsRes.error;

      setEvent(eventRes.data);
      setSnapshots(snapshotsRes.data ?? []);
    } catch {
      setError('Failed to load event.');
    } finally {
      setLoading(false);
    }
  }

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      fetchData();
    }, [id])
  );

  const latestStack = snapshots.length > 0
    ? snapshots[snapshots.length - 1].total_value
    : null;

  const delta = latestStack != null && event?.starting_stack
    ? latestStack - event.starting_stack
    : null;

  if (loading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.centered}>
          <ActivityIndicator color={ACCENT} />
        </View>
      </View>
    );
  }

  if (error || !event) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.centered}>
          <Text style={styles.errorText}>{error ?? 'Event not found.'}</Text>
          <Pressable style={styles.retryBtn} onPress={() => { setLoading(true); fetchData(); }}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <IconSymbol name="chevron.left" size={20} color={TEXT_COLOR} />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>{event.name}</Text>
        <View style={{ width: 20 }} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Event info bar */}
        <View style={styles.infoBar}>
          <View style={styles.infoItem}>
            <Text style={styles.infoLabel}>DATE</Text>
            <Text style={styles.infoValue}>{formatDate(event.date)}</Text>
          </View>
          {event.buy_in != null && (
            <>
              <View style={styles.infoDivider} />
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>BUY-IN</Text>
                <Text style={styles.infoValue}>${event.buy_in.toLocaleString()}</Text>
              </View>
            </>
          )}
          {event.starting_stack != null && (
            <>
              <View style={styles.infoDivider} />
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>START</Text>
                <Text style={styles.infoValue}>{event.starting_stack.toLocaleString()}</Text>
              </View>
            </>
          )}
        </View>

        {/* Current stack summary */}
        {latestStack != null && (
          <View style={styles.stackSummary}>
            <Text style={styles.stackLabel}>CURRENT STACK</Text>
            <Text style={styles.stackValue}>{latestStack.toLocaleString()}</Text>
            {delta != null && (
              <Text style={[
                styles.stackDelta,
                { color: delta >= 0 ? '#4ade80' : '#f87171' },
              ]}>
                {delta >= 0 ? '▲' : '▼'} {Math.abs(delta).toLocaleString()}
                {event.starting_stack
                  ? ` (${delta >= 0 ? '+' : ''}${((delta / event.starting_stack) * 100).toFixed(0)}%)`
                  : ''}
              </Text>
            )}
          </View>
        )}

        {/* Chart */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Stack Progression</Text>
          <StackChart snapshots={snapshots} startingStack={event.starting_stack} />
        </View>

        {/* Snapshot history */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            History ({snapshots.length})
          </Text>
          {snapshots.length === 0 ? (
            <Text style={styles.noDataText}>
              Take your first stack snapshot to start tracking.
            </Text>
          ) : (
            [...snapshots].reverse().map((snap, i) => (
              <View key={snap.id} style={styles.historyRow}>
                <View style={styles.historyDot} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.historyValue}>
                    {snap.total_value.toLocaleString()}
                  </Text>
                  <Text style={styles.historyTime}>
                    {formatTime(snap.created_at)}
                  </Text>
                </View>
                {i < snapshots.length - 1 && (
                  <Text style={[
                    styles.historyDelta,
                    {
                      color: snap.total_value >= snapshots[snapshots.length - 1 - i - 1].total_value
                        ? '#4ade80'
                        : '#f87171',
                    },
                  ]}>
                    {snap.total_value >= snapshots[snapshots.length - 1 - i - 1].total_value ? '+' : ''}
                    {(snap.total_value - snapshots[snapshots.length - 1 - i - 1].total_value).toLocaleString()}
                  </Text>
                )}
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/* ── Styles ── */
const chartStyles = StyleSheet.create({
  container: {
    backgroundColor: SURFACE,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 8,
    marginTop: 8,
  },
  empty: {
    alignItems: 'center', justifyContent: 'center',
    paddingVertical: 40, gap: 8,
  },
  emptyText: { color: MUTED, fontSize: 14 },
});

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BG },
  centered: {
    flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12,
  },
  errorText: { color: TEXT_DIM, fontSize: 14 },
  retryBtn: {
    backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER,
    borderRadius: 20, paddingHorizontal: 20, paddingVertical: 10,
  },
  retryText: { color: TEXT_COLOR, fontSize: 14, fontWeight: '600' },

  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 14, gap: 12,
  },
  headerTitle: {
    flex: 1, color: TEXT_COLOR, fontSize: 18, fontWeight: '700',
    textAlign: 'center',
  },

  content: { paddingHorizontal: 20, gap: 20 },

  infoBar: {
    flexDirection: 'row', backgroundColor: SURFACE,
    borderRadius: 12, borderWidth: 1, borderColor: BORDER,
    paddingVertical: 14, paddingHorizontal: 16,
  },
  infoItem: { flex: 1, alignItems: 'center', gap: 4 },
  infoDivider: { width: 1, backgroundColor: BORDER, marginVertical: 2 },
  infoLabel: { color: MUTED, fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  infoValue: { color: TEXT_COLOR, fontSize: 14, fontWeight: '700' },

  stackSummary: {
    alignItems: 'center', backgroundColor: SURFACE,
    borderRadius: 12, borderWidth: 1, borderColor: BORDER,
    paddingVertical: 20, gap: 4,
  },
  stackLabel: { color: MUTED, fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  stackValue: { color: TEXT_COLOR, fontSize: 32, fontWeight: '800' },
  stackDelta: { fontSize: 14, fontWeight: '600' },

  section: { gap: 4 },
  sectionTitle: { color: TEXT_DIM, fontSize: 13, fontWeight: '600', marginBottom: 4 },

  noDataText: { color: MUTED, fontSize: 14, paddingVertical: 20, textAlign: 'center' },

  historyRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: BORDER,
  },
  historyDot: {
    width: 8, height: 8, borderRadius: 4, backgroundColor: ACCENT,
  },
  historyValue: { color: TEXT_COLOR, fontSize: 15, fontWeight: '700' },
  historyTime: { color: TEXT_DIM, fontSize: 12, marginTop: 2 },
  historyDelta: { fontSize: 13, fontWeight: '600' },
});
