// app/event-chips.tsx
//
// Event — manage chips (Figma 59:911 / light 63:3976): the event's chip
// denominations in one list, each with edit and delete, a note that the set is
// offered again for the next event at the same place, and "Photograph a chip"
// (the chip-face camera, 59:781). Changes save as they happen: a chip read by
// the camera is inserted straight away, an edit on the check, a delete after
// confirming.

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { demoEvent } from '@/services/screenshot-fixtures';
import { radius, type Palette, type TypeScale } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button, IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Card, NavBar, StatePanel } from '@/components/cs/layout';
import { saveEventChips, savedToDraft, useChipCapture, type ChipDraft, type SavedChip } from '@/components/event/chip-capture';
import { ChipRow } from '@/components/event/chip-row';
import { CaptureCamera } from '@/components/event/chips-setup';

export default function EventChipsRoute() {
    return (
        <AppThemeProvider>
            <EventChips />
        </AppThemeProvider>
    );
}

function EventChips() {
    const { eventId } = useLocalSearchParams<{ eventId: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [event, setEvent] = useState<{ name: string; location: string | null } | null>(null);
    const [loading, setLoading] = useState(true);
    const saving = useRef(new Set<string>());
    const capture = useChipCapture({ onRead: (read) => void insert(read) });
    const { setChips } = capture;

    useEffect(() => {
        async function load() {
            try {
                if (SCREENSHOT_MODE) {
                    // Screenshot builds show the demo event's chips (services/screenshot-fixtures.ts).
                    const demo = demoEvent(eventId);
                    setEvent({ name: demo.name, location: demo.location });
                    setChips(demo.event_chips.map(savedToDraft));
                    return;
                }
                const [eventRes, chipsRes] = await Promise.all([
                    supabase.from('events').select('name, location').eq('id', eventId).maybeSingle(),
                    supabase.from('event_chips').select('id, value, color, color_name, photo_url').eq('event_id', eventId).order('value', { ascending: true }),
                ]);
                if (eventRes.error) throw eventRes.error;
                if (chipsRes.error) throw chipsRes.error;
                setEvent(eventRes.data);
                setChips(((chipsRes.data ?? []) as SavedChip[]).map(savedToDraft));
            } catch (e) {
                console.error('load chips error:', e);
            } finally {
                setLoading(false);
            }
        }
        void load();
    }, [eventId, setChips]);

    /** Insert new chips and swap each draft for its saved row. */
    async function insert(drafts: ChipDraft[]) {
        const fresh = drafts.filter((d) => !d.existing && !saving.current.has(d.id));
        if (fresh.length === 0 || SCREENSHOT_MODE) return;
        fresh.forEach((d) => saving.current.add(d.id));
        try {
            const rows = await saveEventChips(eventId, fresh);
            setChips((prev) => prev.map((chip) => {
                const i = fresh.findIndex((f) => f.id === chip.id);
                return i >= 0 && rows[i] ? savedToDraft(rows[i]) : chip;
            }));
        } catch (e) {
            Alert.alert('Could not save the chip', e instanceof Error ? e.message : 'Please try again.');
        } finally {
            fresh.forEach((d) => saving.current.delete(d.id));
        }
    }

    async function commit(chip: ChipDraft) {
        if (!chip.existing) {
            await insert([chip]);
            return;
        }
        if (SCREENSHOT_MODE) return;
        const { error } = await supabase
            .from('event_chips')
            .update({ value: chip.value, color_name: chip.colorName?.trim() || null })
            .eq('id', chip.id);
        if (error) Alert.alert('Could not save the chip', error.message);
        else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }

    function remove(chip: ChipDraft) {
        if (!chip.existing) {
            capture.remove(chip.id);
            return;
        }
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        Alert.alert('Remove chip?', 'Scans of this event will no longer read this denomination.', [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Delete', style: 'destructive', onPress: async () => {
                    if (!SCREENSHOT_MODE) {
                        const { error } = await supabase.from('event_chips').delete().eq('id', chip.id);
                        if (error) {
                            Alert.alert('Error', 'Could not delete chip.');
                            return;
                        }
                    }
                    setChips((prev) => prev.filter((x) => x.id !== chip.id));
                },
            },
        ]);
    }

    function back() {
        const unsaved = capture.chips.filter((x) => !x.existing && !x.analyzing);
        if (unsaved.length === 0) {
            router.back();
            return;
        }
        Alert.alert('Discard unfinished chips?', 'Chips the camera could not read are not saved until you fill them in.', [
            { text: 'Keep editing', style: 'cancel' },
            { text: 'Discard', style: 'destructive', onPress: () => router.back() },
        ]);
    }

    if (capture.cameraOpen) return <CaptureCamera capture={capture} />;

    const chips = capture.chips;
    const where = event?.location?.split(',')[0].trim();
    const openCamera = () => void capture.openCamera();

    return (
        <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[s.fill, { paddingTop: insets.top }]}>
                <NavBar
                    title="Chips"
                    subtitle={event?.name}
                    onBack={back}
                    right={<IconButton icon="plus" onPress={openCamera} accessibilityLabel="Photograph a chip" />}
                />
                {loading ? (
                    <View style={s.centered}><ActivityIndicator color={c.accentInk} /></View>
                ) : chips.length === 0 ? (
                    <View style={s.centered}>
                        <StatePanel title="No chips yet" body="Photograph each denomination once, so scans can read values." />
                    </View>
                ) : (
                    <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                        <Card>
                            {chips.map((chip, i) => (
                                <ChipRow
                                    key={chip.id}
                                    chip={chip}
                                    grouped
                                    last={i === chips.length - 1}
                                    onChange={(patch) => capture.update(chip.id, patch)}
                                    onCommit={(done) => void commit(done)}
                                    onRemove={() => remove(chip)}
                                />
                            ))}
                        </Card>
                        <View style={s.note}>
                            <Icon name="layers" size={18} color={c.accentInk} />
                            <Text style={[t.bodyS, { color: c.textSecondary, flex: 1 }]}>
                                {where
                                    ? `Saved as “${where} set” — offered again next time you play there.`
                                    : 'Saved with this event — offered as a set when you create your next one.'}
                            </Text>
                        </View>
                    </ScrollView>
                )}
                <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                    <Button label="Photograph a chip" icon="camera" onPress={openCamera} />
                    <Button label="Type a chip in" icon="pencil" variant="ghost" onPress={capture.addManual} />
                </View>
            </View>
        </KeyboardAvoidingView>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    fill: { flex: 1, backgroundColor: c.canvas },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    body: { gap: 14, paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24 },
    note: {
        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.lg,
        backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    footer: { paddingTop: 12, paddingHorizontal: 24, backgroundColor: c.canvas },
});
