// app/finish-event.tsx
//
// Finish event (Figma "v2 · Finish event — result"): how it ended — busted,
// cashed or won — with place and payout for tournaments, or the cash-out for
// a cash game. The result feeds lifetime profit, ROI and cashes on Events and
// You. A bust also records a final 0-chip stack so the chart ends where the
// event did.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { radius } from '@/constants/design';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { Card, NavBar } from '@/components/cs/layout';
import {
    fetchEvent, finishEvent, insertTypedSnapshot, latestSnapshot, money,
    type EventResult, type EventWithSnapshots,
} from '@/services/events';

export default function FinishEventRoute() {
    return (
        <AppThemeProvider>
            <FinishEvent />
        </AppThemeProvider>
    );
}

const RESULTS: { key: EventResult; label: string; icon: IconName }[] = [
    { key: 'busted', label: 'Busted', icon: 'skull' },
    { key: 'cashed', label: 'Cashed', icon: 'trophy' },
    { key: 'won', label: 'Won it', icon: 'star' },
];

function FinishEvent() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const { eventId } = useLocalSearchParams<{ eventId: string }>();
    const [event, setEvent] = useState<EventWithSnapshots | null>(null);
    const [result, setResult] = useState<EventResult>('cashed');
    const [place, setPlace] = useState('');
    const [field, setField] = useState('');
    const [payout, setPayout] = useState('');
    const [recap, setRecap] = useState(true);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!eventId) return;
        fetchEvent(eventId).then((e) => {
            setEvent(e);
            if (!e) return;
            const f = latestSnapshot(e)?.total_players ?? e.field_size;
            if (f) setField(String(f));
            if (e.result) {
                setResult(e.result);
                if (e.finish_place) setPlace(String(e.finish_place));
                if (e.payout != null) setPayout(String(e.payout));
            }
        }).catch(() => Alert.alert('Could not load the event'));
    }, [eventId]);

    if (!event) {
        return <View style={[styles.fill, { backgroundColor: c.canvas, justifyContent: 'center' }]}><ActivityIndicator color={c.accentInk} /></View>;
    }

    const cash = event.game_type === 'cash';
    const busted = !cash && result === 'busted';
    const payoutNum = busted ? 0 : Number(payout) || 0;
    const net = event.buy_in != null ? payoutNum - event.buy_in : null;
    const roi = event.buy_in ? ((payoutNum - event.buy_in) / event.buy_in) * 100 : null;
    const fieldNum = Number(field) || null;
    const placeNum = Number(place) || null;
    const topPct = placeNum && fieldNum ? (placeNum / fieldNum) * 100 : null;

    async function save() {
        if (!event) return;
        setSaving(true);
        try {
            const finalResult: EventResult = cash ? (payoutNum > 0 ? 'cashed' : 'busted') : result;
            await finishEvent(event.id, {
                result: finalResult,
                finishPlace: busted || cash ? null : placeNum,
                payout: payoutNum,
                fieldSize: fieldNum,
            });
            if (finalResult === 'busted' && latestSnapshot(event)?.total_value !== 0) {
                await insertTypedSnapshot({ eventId: event.id, total: 0, notes: 'Busted out' });
            }
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            if (recap) router.replace({ pathname: '/busto-share', params: { eventId: event.id } });
            else router.back();
        } catch (e) {
            Alert.alert('Could not save the result', e instanceof Error ? e.message : 'Please try again.');
            setSaving(false);
        }
    }

    return (
        <KeyboardAvoidingView style={[styles.fill, { backgroundColor: c.canvas }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={{ paddingTop: insets.top }}>
                <NavBar title="Finish event" subtitle={event.name} onBack={() => router.back()} backIcon="close" />
            </View>
            <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
                <View style={{ gap: 4 }}>
                    <Text style={t.displayM}>{cash ? 'How did the session go?' : 'How did it end?'}</Text>
                    <Text style={[t.bodyS, { color: c.textTertiary }]}>Your result feeds lifetime profit, ROI and cashes.</Text>
                </View>

                {!cash ? (
                    <View style={styles.results}>
                        {RESULTS.map((r) => {
                            const on = result === r.key;
                            return (
                                <Pressable
                                    key={r.key}
                                    onPress={() => { void Haptics.selectionAsync(); setResult(r.key); }}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: on }}
                                    style={[styles.result, { backgroundColor: c.surface, borderColor: on ? c.accentInk : c.borderSubtle, borderWidth: on ? 2 : 1 }]}
                                >
                                    <Icon name={r.icon} size={24} color={on ? c.accentInk : c.textSecondary} />
                                    <Text style={[t.labelM, { color: on ? c.text : c.textSecondary }]}>{r.label}</Text>
                                </Pressable>
                            );
                        })}
                    </View>
                ) : null}

                {!cash && !busted ? (
                    <View style={styles.row}>
                        <NumberField label="Finish place" value={place} onChange={setPlace} placeholder={String(latestSnapshot(event)?.players_remaining ?? 12)} />
                        <NumberField label="Field size" value={field} onChange={setField} placeholder="1,850" />
                    </View>
                ) : null}
                {!busted ? (
                    <NumberField label={cash ? `Cash-out (${event.currency})` : `Payout (${event.currency})`} value={payout} onChange={setPayout} placeholder="0" />
                ) : null}

                <Card style={styles.summary}>
                    <View style={styles.summaryRow}>
                        <View style={{ gap: 2 }}>
                            <Text style={[t.overline, { color: c.textTertiary }]}>Net result</Text>
                            <Text style={[t.numL, { color: net == null ? c.textTertiary : net >= 0 ? c.positive : c.negative }]}>
                                {net == null ? '—' : money(net, event.currency, true)}
                            </Text>
                        </View>
                        <View style={{ gap: 2, alignItems: 'flex-end' }}>
                            <Text style={[t.overline, { color: c.textTertiary }]}>ROI</Text>
                            <Text style={t.numL}>{roi == null ? '—' : `${Math.round(roi)}%`}</Text>
                        </View>
                    </View>
                    <Text style={[t.bodyS, { color: c.textTertiary }]}>
                        {[
                            event.buy_in != null ? `Buy-in ${money(event.buy_in, event.currency)}` : 'No buy-in recorded',
                            `${cash ? 'cash-out' : 'payout'} ${money(payoutNum, event.currency)}`,
                            topPct != null && !busted ? `top ${topPct < 10 ? topPct.toFixed(1) : Math.round(topPct)}%` : null,
                        ].filter(Boolean).join(' · ')}
                    </Text>
                </Card>

                <Pressable style={[styles.recap, { backgroundColor: c.raised }]} onPress={() => setRecap((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: recap }}>
                    <View style={[styles.check, recap ? { backgroundColor: c.accent } : { borderWidth: 1.5, borderColor: c.borderStrong }]}>
                        {recap ? <Icon name="check" size={16} color={c.onAccent} /> : null}
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                        <Text style={t.labelM}>{busted ? 'Make a bust recap' : 'Make a recap'}</Text>
                        <Text style={[t.bodyS, { color: c.textTertiary }]}>Opens the recap with your run and result</Text>
                    </View>
                    <Icon name="sparkles" size={18} color={c.accentInk} />
                </Pressable>

                <Button label="Save result" onPress={save} loading={saving} />
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

function NumberField({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder: string }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flex: 1, gap: 8 }}>
            <Text style={[t.overline, { color: c.textTertiary }]}>{label}</Text>
            <TextInput
                value={value}
                onChangeText={(v) => onChange(v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                placeholder={placeholder}
                placeholderTextColor={c.textTertiary}
                style={[t.bodyL, styles.input, { backgroundColor: c.surface, borderColor: c.borderSubtle, color: c.text }]}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    content: { paddingHorizontal: 20, gap: 18, paddingTop: 8 },
    results: { flexDirection: 'row', gap: 10 },
    result: { flex: 1, alignItems: 'center', gap: 10, paddingVertical: 16, borderRadius: radius.lg },
    row: { flexDirection: 'row', gap: 10 },
    input: { height: 54, paddingHorizontal: 16, borderRadius: radius.md, borderWidth: 1 },
    summary: { padding: 18, gap: 10, borderRadius: radius.xl },
    summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
    recap: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: radius.lg },
    check: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
});
