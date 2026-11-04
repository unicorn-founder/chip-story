// app/chip-setup-modal.tsx
//
// "Set up chips" for an event that has none yet, opened in a modal from the
// scan flow (select-event, chip-detail). The v2 chips step (Figma 58:843 /
// light 63:3847) on its own: reuse a set photographed for an earlier event,
// or photograph each chip with the chip-face camera (59:781). Done inserts
// the chips and calls onComplete. Rendered as a component, not a route.

import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import type { Palette, TypeScale } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { NavBar } from '@/components/cs/layout';
import { saveEventChips, useChipCapture } from '@/components/event/chip-capture';
import {
    REUSED_PREFIX, chipDraftsFromSet, chipSetsFrom, fetchPastEvents, type ChipSet, type PastEvent,
} from '@/components/event/chip-sets';
import { CaptureCamera, ChipsSetup } from '@/components/event/chips-setup';

interface Props {
    eventId: string;
    onClose: () => void;
    onComplete: () => void;
}

export default function ChipSetupModal(props: Props) {
    return (
        <AppThemeProvider>
            <ChipSetup {...props} />
        </AppThemeProvider>
    );
}

function ChipSetup({ eventId, onClose, onComplete }: Props) {
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const capture = useChipCapture();
    const [past, setPast] = useState<PastEvent[]>([]);
    const [appliedSet, setAppliedSet] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        fetchPastEvents().then(setPast).catch(() => {});
    }, []);

    const here = past.find((e) => e.id === eventId);
    const sets = chipSetsFrom(past, here?.location, eventId);
    const canSave = capture.chips.length > 0 && capture.ready;

    function applySet(set: ChipSet) {
        void Haptics.selectionAsync();
        capture.setChips((prev) => [...prev.filter((x) => !x.id.startsWith(REUSED_PREFIX)), ...chipDraftsFromSet(set)]);
        setAppliedSet(set.key);
    }

    async function save() {
        setSaving(true);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        try {
            await saveEventChips(eventId, capture.chips);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onComplete();
        } catch (e) {
            console.error('chip setup save error:', e);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert('Save failed', e instanceof Error ? e.message : 'Something went wrong.');
        } finally {
            setSaving(false);
        }
    }

    if (capture.cameraOpen) return <CaptureCamera capture={capture} />;

    return (
        <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[s.fill, { paddingTop: insets.top }]}>
                <NavBar title="Set up chips" subtitle={here?.name} onBack={onClose} backIcon="close" right={null} />
                <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                    <View style={{ gap: 6 }}>
                        <Text style={t.displayM}>Chips</Text>
                        <Text style={[t.bodyS, { color: c.textSecondary }]}>
                            Photograph each denomination once, so scans can read values. Same casino as before? Reuse your set.
                        </Text>
                    </View>
                    <ChipsSetup capture={capture} sets={sets} appliedSet={appliedSet} onUseSet={applySet} />
                </ScrollView>
                <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                    <Button label="Done" onPress={() => void save()} loading={saving} disabled={!canSave} />
                </View>
            </View>
        </KeyboardAvoidingView>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    fill: { flex: 1, backgroundColor: c.canvas },
    body: { gap: 16, paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24 },
    footer: { paddingTop: 12, paddingHorizontal: 24, backgroundColor: c.canvas },
});
