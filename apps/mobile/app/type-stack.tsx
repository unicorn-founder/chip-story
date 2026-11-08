// app/type-stack.tsx
//
// Type stack (Figma "v2 · Type stack — quick log"): log a stack as a number,
// no camera. Big blind and players left carry over from the last update, so
// most of the time it is the number and Save.
//
// With `snapshotId` it edits a saved stack instead (Figma "Edit saved stack"):
// same fields, prefilled, plus Delete. Snapshots used to be delete-only.
// Without `eventId` it first asks which running event the stack belongs to.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { radius } from '@/constants/design';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Badge, Button } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { Card, NavBar, formatNumber } from '@/components/cs/layout';
import {
    deleteSnapshot, fetchEvent, fetchEventsWithSnapshots, insertTypedSnapshot, isLive, latestSnapshot, updateSnapshot,
    type EventWithSnapshots,
} from '@/services/events';

export default function TypeStackRoute() {
    return (
        <AppThemeProvider>
            <TypeStack />
        </AppThemeProvider>
    );
}

const KEY_ROWS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['000', '0', 'del']];

function TypeStack() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const params = useLocalSearchParams<{ eventId?: string; snapshotId?: string }>();
    const [eventId, setEventId] = useState<string | undefined>(params.eventId);
    const [event, setEvent] = useState<EventWithSnapshots | null>(null);
    const [choices, setChoices] = useState<EventWithSnapshots[] | null>(null);
    const [digits, setDigits] = useState('');
    const [players, setPlayers] = useState('');
    const [field, setField] = useState('');
    const [bigBlind, setBigBlind] = useState('');
    const [notes, setNotes] = useState('');
    const [saving, setSaving] = useState(false);
    // The system keyboard is up for players, big blind or the note. The stack keypad
    // hides meanwhile; it used to sit under the system keyboard with its top row showing.
    const [kb, setKb] = useState(0);
    const editing = params.snapshotId ? event?.stack_snapshots.find((x) => x.id === params.snapshotId) ?? null : null;

    useEffect(() => {
        if (eventId) return;
        fetchEventsWithSnapshots().then((all) => {
            const open = all.filter((e) => !e.result);
            const live = open.filter((e) => isLive(e));
            if (live.length === 1) setEventId(live[0].id);
            else setChoices(open);
        }).catch(() => setChoices([]));
    }, [eventId]);

    useEffect(() => {
        const ios = Platform.OS === 'ios';
        const a = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb(e.endCoordinates.height));
        const b = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
        return () => { a.remove(); b.remove(); };
    }, []);

    useEffect(() => {
        if (!eventId) return;
        fetchEvent(eventId).then((e) => {
            setEvent(e);
            if (!e) return;
            const snap = params.snapshotId ? e.stack_snapshots.find((x) => x.id === params.snapshotId) : latestSnapshot(e);
            if (params.snapshotId && snap) {
                setDigits(String(snap.total_value));
                setNotes(snap.notes ?? '');
            }
            if (snap?.big_blind) setBigBlind(String(snap.big_blind));
            if (snap?.players_remaining) setPlayers(String(snap.players_remaining));
            const f = snap?.total_players ?? e.field_size;
            if (f) setField(String(f));
        }).catch(() => Alert.alert('Could not load the event'));
    }, [eventId, params.snapshotId]);

    const total = Number(digits || '0');
    const prev = useMemo(() => {
        if (!event) return null;
        // Snapshots come oldest first. Editing compares with the one before the edited
        // snapshot; a new stack compares with the latest.
        const list = event.stack_snapshots;
        const end = params.snapshotId ? list.findIndex((x) => x.id === params.snapshotId) : list.length;
        return end > 0 ? list[end - 1] : null;
    }, [event, params.snapshotId]);
    const bbNum = Number(bigBlind) || null;

    function press(k: string) {
        void Haptics.selectionAsync();
        setDigits((d) => {
            if (k === 'del') return d.slice(0, -1);
            const next = (d + k).replace(/^0+(?=\d)/, '');
            return next.length > 10 ? d : next;
        });
    }

    async function save() {
        if (!event) return;
        setSaving(true);
        try {
            const patch = {
                total,
                bigBlind: bbNum,
                playersRemaining: Number(players) || null,
                totalPlayers: Number(field) || null,
                notes: notes.trim() || null,
            };
            if (editing) await updateSnapshot(editing.id, patch);
            else await insertTypedSnapshot({ eventId: event.id, ...patch, notes: patch.notes });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            router.back();
        } catch (e) {
            Alert.alert('Could not save', e instanceof Error ? e.message : 'Please try again.');
            setSaving(false);
        }
    }

    function remove() {
        if (!editing) return;
        Alert.alert('Delete this stack?', 'It disappears from the event and its chart.', [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Delete', style: 'destructive', onPress: async () => {
                    try {
                        await deleteSnapshot(editing.id);
                        router.back();
                    } catch (e) {
                        Alert.alert('Could not delete', e instanceof Error ? e.message : 'Please try again.');
                    }
                },
            },
        ]);
    }

    // Which event? (only when opened without one and several are running)
    if (!eventId) {
        return (
            <View style={[styles.container, { backgroundColor: c.canvas, paddingTop: 8 }]}>
                <NavBar title="Type stack" onBack={() => router.back()} backIcon="close" />
                {!choices ? <ActivityIndicator color={c.accentInk} style={{ marginTop: 40 }} /> : (
                    <ScrollView contentContainerStyle={{ padding: 20, gap: 10 }}>
                        <Text style={t.titleL}>Which event?</Text>
                        {choices.length === 0 ? (
                            <Text style={[t.bodyM, { color: c.textSecondary }]}>No running events. Start one first.</Text>
                        ) : choices.map((e) => (
                            <Card key={e.id} style={styles.choice} onPress={() => setEventId(e.id)}>
                                <View style={{ flex: 1, gap: 2 }}>
                                    <Text style={t.labelM}>{e.name}</Text>
                                    <Text style={[t.bodyS, { color: c.textTertiary }]}>
                                        {latestSnapshot(e) ? `Last stack ${formatNumber(latestSnapshot(e)!.total_value)}` : 'No stacks yet'}
                                    </Text>
                                </View>
                                {isLive(e) ? <Badge label="Live" tone="accent" dot /> : null}
                            </Card>
                        ))}
                    </ScrollView>
                )}
            </View>
        );
    }

    return (
        // Android resizes the window for the keyboard itself; iOS needs the room made here.
        <View style={[styles.container, { backgroundColor: c.canvas, paddingTop: 8, paddingBottom: (kb && Platform.OS === 'ios' ? kb : insets.bottom) + 12 }]}>
            <NavBar title={editing ? 'Edit stack' : 'Type stack'} subtitle={event?.name} onBack={() => router.back()} backIcon="close" />
            {/* Tapping the stack puts the keyboard away and brings the keypad back. */}
            <Pressable style={styles.amount} onPress={Keyboard.dismiss} accessible={false}>
                <Text style={[t.overline, { color: c.textTertiary }]}>Stack</Text>
                <View style={styles.amountRow}>
                    <Text style={[t.numXL, { fontSize: 52, lineHeight: 58, color: digits ? c.text : c.textTertiary }]} adjustsFontSizeToFit numberOfLines={1}>
                        {digits ? formatNumber(total) : '0'}
                    </Text>
                    <View style={[styles.caret, { backgroundColor: c.accent }]} />
                </View>
                <View style={styles.chipsRow}>
                    {bbNum && total ? <Badge label={`${(total / bbNum).toFixed(1)} BB`} tone="neutral" /> : null}
                    {prev && digits ? (
                        <Badge
                            label={`${total >= prev.total_value ? '▲' : '▼'} ${formatNumber(Math.abs(total - prev.total_value))} vs last`}
                            tone={total >= prev.total_value ? 'positive' : 'negative'}
                        />
                    ) : null}
                </View>
            </Pressable>

            <View style={styles.fields}>
                <Field icon="users" label="Players left" value={players} onChange={setPlayers} outOf={field} onOutOfChange={setField} />
                <Field icon="clock" label="Big blind" value={bigBlind} onChange={setBigBlind} />
            </View>
            <View style={[styles.note, { backgroundColor: c.surface, borderColor: c.borderSubtle }]}>
                <Icon name="pencil" size={16} color={c.textTertiary} />
                <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    placeholder='Add a note — "doubled AK vs QQ"'
                    placeholderTextColor={c.textTertiary}
                    style={[t.bodyM, { flex: 1, padding: 0 }]}
                />
            </View>

            {/* Explicit rows: percentage widths in a wrapping row resolve against the padded width and wrap to two columns. */}
            <View style={styles.keypad}>
                {kb ? null : KEY_ROWS.map((row) => (
                    <View key={row.join()} style={styles.keyRow}>
                        {row.map((k) => (
                            <Pressable
                                key={k}
                                onPress={() => press(k)}
                                onLongPress={k === 'del' ? () => setDigits('') : undefined}
                                accessibilityRole="button"
                                accessibilityLabel={k === 'del' ? 'Delete' : k}
                                style={({ pressed }) => [styles.key, { backgroundColor: pressed ? c.borderStrong : c.raised }]}
                            >
                                {k === 'del' ? <Icon name="chevron-left" size={26} color={c.text} /> : <Text style={t.numL}>{k}</Text>}
                            </Pressable>
                        ))}
                    </View>
                ))}
            </View>

            <View style={{ paddingHorizontal: 20, gap: 4 }}>
                <Button label={editing ? 'Save changes' : 'Save stack'} icon="check" onPress={save} loading={saving} disabled={!event || !digits} />
                {editing && !kb ? <Button label="Delete this stack" variant="ghost" onPress={remove} /> : null}
            </View>
        </View>
    );
}

/** A number field; with `onOutOfChange` a second, dimmer "/ total" number sits after it (players left of the field). */
function Field({ icon, label, value, onChange, outOf, onOutOfChange }: {
    icon: IconName; label: string; value: string; onChange: (v: string) => void; outOf?: string; onOutOfChange?: (v: string) => void;
}) {
    const { c, t } = useTheme();
    const ref = useRef<TextInput>(null);
    const input = [t.numM, { padding: 0, minWidth: 40 }];
    return (
        // The whole card focuses the number: the input alone was a 40pt strip around the "—".
        <Pressable onPress={() => ref.current?.focus()} accessible={false} style={[styles.field, { backgroundColor: c.surface, borderColor: c.borderSubtle }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name={icon} size={14} color={c.textTertiary} />
                <Text style={[t.overline, { color: c.textTertiary }]}>{label}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                <TextInput
                    ref={ref}
                    accessibilityLabel={label}
                    value={value}
                    onChangeText={(v) => onChange(v.replace(/\D/g, ''))}
                    keyboardType="number-pad"
                    placeholder="—"
                    placeholderTextColor={c.textTertiary}
                    style={[input, !onOutOfChange && { flex: 1 }]}
                />
                {onOutOfChange ? (
                    <>
                        <Text style={[t.numM, { color: c.textTertiary }]}> / </Text>
                        <TextInput
                            value={outOf}
                            onChangeText={(v) => onOutOfChange(v.replace(/\D/g, ''))}
                            keyboardType="number-pad"
                            placeholder="total"
                            placeholderTextColor={c.textTertiary}
                            accessibilityLabel={`${label}, total`}
                            style={[input, { flex: 1, color: c.textSecondary }]}
                        />
                    </>
                ) : null}
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, gap: 14 },
    choice: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
    amount: { alignItems: 'center', gap: 6, paddingTop: 4 },
    amountRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 20 },
    caret: { width: 3, height: 46, borderRadius: 2 },
    chipsRow: { flexDirection: 'row', gap: 8, minHeight: 22 },
    fields: { flexDirection: 'row', gap: 10, paddingHorizontal: 20 },
    field: { flex: 1, gap: 6, padding: 12, borderRadius: radius.md, borderWidth: 1 },
    note: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, paddingHorizontal: 16, paddingVertical: 14, borderRadius: radius.md, borderWidth: 1 },
    keypad: { gap: 8, paddingHorizontal: 20, flex: 1, justifyContent: 'flex-end' },
    keyRow: { flexDirection: 'row', gap: 8 },
    key: { flex: 1, height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
