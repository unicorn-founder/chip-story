// components/hand/creator-sheet.tsx
//
// The creator profile from inside the editor (components/hand/creator-form):
// asked once, on the first export, when it isn't set up in Profile → Your brand
// yet ("Not now" exports without it); opened again from the End card tool,
// where it also switches the end card on this reel. Changes are the profile's,
// so they go on every reel.

import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { SheetGrabber } from '@/components/cs/layout';
import { CreatorForm } from '@/components/hand/creator-form';
import { cleanHandle, newCreator, type CreatorProfile } from '@/lib/hand/creator';
import type { ReelStyle } from '@/lib/hand/style';
import { t as tr } from '@/lib/i18n';

export function CreatorSheet({ visible, mode, initial, background, reelStyle, outro, onOutro, onSave, onSkip, onClose }: {
    visible: boolean;
    /** 'export': asked before the first export; 'edit': from the End card tool. */
    mode: 'export' | 'edit';
    initial: CreatorProfile | null;
    /** The reel's last frame, under the end card previews. */
    background: string | null;
    reelStyle: ReelStyle;
    /** Whether this reel ends on the card; edit mode only. */
    outro: boolean;
    onOutro: (on: boolean) => void;
    onSave: (profile: CreatorProfile) => void;
    /** Export mode: export without a profile, and don't ask again. */
    onSkip: () => void;
    onClose: () => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const [draft, setDraft] = useState<CreatorProfile>(() => initial ?? newCreator());

    useEffect(() => {
        if (visible) setDraft(initial ?? newCreator());
    }, [visible, initial]);

    const valid = cleanHandle(draft.handle).length > 0;
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <KeyboardAvoidingView behavior="padding" style={s.fill}>
                <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} accessibilityLabel={tr.common.close} />
                <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
                    <SheetGrabber />
                    <ScrollView contentContainerStyle={{ gap: 20, paddingTop: 6 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                        <View style={{ gap: 6 }}>
                            <Text style={t.titleL}>{mode === 'export' ? tr.hand.creator.signTitle : tr.hand.creator.brandTitle}</Text>
                            <Text style={[t.bodyS, { color: c.textSecondary }]}>
                                {mode === 'export' ? tr.hand.creator.signBody : tr.hand.creator.brandBody}
                            </Text>
                        </View>

                        <CreatorForm value={draft} onChange={setDraft} background={background} reelStyle={reelStyle} autoFocus={mode === 'export' && !initial} />

                        {mode === 'edit' ? (
                            <View style={s.rows}>
                                <Pressable onPress={() => onOutro(!outro)} style={s.row} accessibilityRole="switch" accessibilityState={{ checked: outro }}>
                                    <Text style={[t.bodyM, { flex: 1 }]}>{tr.hand.creator.endOnCard}</Text>
                                    <Text style={[t.labelM, { color: outro ? c.accentInk : c.textTertiary }]}>{outro ? tr.common.on : tr.common.off}</Text>
                                </Pressable>
                            </View>
                        ) : null}

                        <View style={{ gap: 10 }}>
                            <Button label={mode === 'export' ? tr.hand.creator.saveExport : tr.common.save} disabled={!valid} onPress={() => onSave(draft)} />
                            <Button label={mode === 'export' ? tr.common.notNow : tr.common.cancel} variant="ghost" onPress={mode === 'export' ? onSkip : onClose} />
                        </View>
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    fill: { flex: 1, justifyContent: 'flex-end' },
    sheet: {
        maxHeight: '92%', backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 10, paddingHorizontal: 20,
    },
    rows: { backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.borderSubtle, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 52 },
});
