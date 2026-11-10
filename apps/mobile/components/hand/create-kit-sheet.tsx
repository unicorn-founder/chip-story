// components/hand/create-kit-sheet.tsx
//
// "Create a style": the player describes a look in their own words and a style
// kit is drawn from it (lib/hand/kits createKit, about a minute): the board,
// player plates, callouts, card back and stickers in that art. The sheet
// closes once the drawing has started; the kit shows as drawing in the Style
// drawer and the player gets a push when it's ready.

import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { font, radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';
import { SheetModal } from '@/components/cs/sheet-modal';
import { createKit } from '@/lib/hand/kits';
import { t as tr } from '@/lib/i18n';

export function CreateKitSheet({ visible, onClose, onStarted }: {
    visible: boolean;
    onClose: () => void;
    /** The kit is being drawn: its id, to pick it once it's ready. */
    onStarted: (kitId: string) => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const input = useRef<TextInput>(null);
    const L = tr.hand.style;
    const ready = text.trim().length >= 3 && !busy;

    async function start() {
        if (!ready) return;
        void Haptics.selectionAsync();
        setBusy(true);
        setError(null);
        try {
            const kitId = await createKit(text.trim());
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setText('');
            onStarted(kitId);
            onClose();
        } catch (e) {
            setError(e instanceof Error ? e.message : L.createFailed);
        } finally {
            setBusy(false);
        }
    }

    return (
        <SheetModal visible={visible} onClose={onClose} onShown={() => input.current?.focus()} avoidKeyboard style={{ paddingTop: insets.top + 8 }}>
            <View style={[s.sheet, { paddingBottom: insets.bottom + 12 }]}>
                <SheetGrabber />
                <View style={s.head}>
                    <Icon name="palette" size={18} color={c.text} />
                    <Text style={[t.titleM, { flex: 1 }]} numberOfLines={1}>{L.createTitle}</Text>
                    <IconButton icon="close" variant="plain" size={36} onPress={onClose} accessibilityLabel={tr.common.close} />
                </View>
                <Text style={[t.bodyS, { color: c.textSecondary }]}>{L.createBody}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }} style={{ flexGrow: 0, flexShrink: 0 }}>
                    {L.createExamples.map((x) => (
                        <Pressable key={x} onPress={() => { void Haptics.selectionAsync(); setText(x); }} accessibilityRole="button" style={({ pressed }) => [s.chip, pressed && { opacity: 0.7 }]}>
                            <Text style={s.chipText}>{x}</Text>
                        </Pressable>
                    ))}
                </ScrollView>
                <TextInput
                    ref={input}
                    value={text}
                    onChangeText={setText}
                    placeholder={L.createPlaceholder}
                    placeholderTextColor={c.textTertiary}
                    style={[t.bodyM, s.input]}
                    multiline
                    maxLength={500}
                    accessibilityLabel={L.createPlaceholder}
                />
                {error ? <Text style={[t.bodyS, { color: c.negative }]}>{error}</Text> : null}
                <Pressable onPress={() => void start()} disabled={!ready} accessibilityRole="button"
                    style={({ pressed }) => [s.button, !ready && { opacity: 0.45 }, pressed && { opacity: 0.85 }]}>
                    {busy ? <ActivityIndicator color={c.onAccent} /> : <Icon name="sparkles" size={18} color={c.onAccent} />}
                    <Text style={s.buttonText}>{L.createGo}</Text>
                </Pressable>
                <Text style={[t.caption, { color: c.textTertiary, textAlign: 'center' }]}>{L.createNote}</Text>
            </View>
        </SheetModal>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: {
        backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 6, paddingHorizontal: 20, gap: 12, maxHeight: '100%',
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.full, borderWidth: 1, borderColor: c.borderStrong },
    chipText: { fontFamily: font.sansMedium, fontSize: 13, color: c.textSecondary },
    input: {
        minHeight: 96, maxHeight: 160, padding: 14, paddingTop: 12, borderRadius: radius.md, backgroundColor: c.sunken,
        color: c.text, textAlignVertical: 'top',
    },
    button: {
        height: 50, borderRadius: radius.full, backgroundColor: c.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    },
    buttonText: { fontFamily: font.sansSemiBold, fontSize: 16, color: c.onAccent },
});
