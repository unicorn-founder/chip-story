// components/hand/hand-sheet.tsx
//
// The editor's Action tool: the hand's players and its betting in one tall
// sheet, in the style of Check the read's (components/hand/check-read) — a
// grabber, a close button and two tabs. Players (components/hand/players-panel)
// has the blinds, who's in and their stacks; Action (components/hand/
// betting-panel) the betting street by street. The editor picks the tab it
// opens on and makes whatever the sheet changed one undo step when it closes.

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';
import { Segmented } from '@/components/cs/segmented';
import { SheetModal } from '@/components/cs/sheet-modal';
import { BettingPanel } from '@/components/hand/betting-panel';
import { PlayersPanel } from '@/components/hand/players-panel';
import { t as tr } from '@/lib/i18n';

export type HandSheetTab = 'players' | 'action';

export function HandSheet({ visible, tab, onTab, onClose }: {
    visible: boolean;
    tab: HandSheetTab;
    onTab: (tab: HandSheetTab) => void;
    onClose: () => void;
}) {
    const insets = useSafeAreaInsets();
    const { c } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <SheetModal visible={visible} onClose={onClose} style={{ paddingTop: insets.top + 8 }}>
            <View style={s.sheet}>
                <SheetGrabber style={{ marginTop: 6, marginBottom: 6 }} />
                <View style={s.top}>
                    <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={tr.common.close} style={({ pressed }) => [s.close, pressed && { opacity: 0.7 }]}>
                        <Icon name="close" size={18} color={c.text} />
                    </Pressable>
                    <Segmented
                        options={[{ key: 'players', label: tr.hand.editor.players }, { key: 'action', label: tr.hand.editor.tools.action }]}
                        value={tab}
                        onChange={onTab}
                        style={{ flex: 1 }}
                    />
                </View>
                {tab === 'players'
                    ? <PlayersPanel onNext={() => onTab('action')} />
                    : <BettingPanel onDone={onClose} onPlayers={() => onTab('players')} />}
            </View>
        </SheetModal>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: { flex: 1, backgroundColor: c.canvas, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, overflow: 'hidden' },
    top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 20, paddingBottom: 6 },
    close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle },
});
