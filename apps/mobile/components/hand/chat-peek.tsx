// components/hand/chat-peek.tsx
//
// The chat stepped aside: a message's "See it" slides the chat sheet away so the
// player sees its changes in the editor itself — playable, at full size — and
// this bar stays at the bottom of the screen to go back, with what changed and
// its Undo. Shared by the hand chat and the end card chat.

import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { t as tr } from '@/lib/i18n';

export function ChatPeek({ changes, onBack, onUndo, onClose }: {
    /** The titles of what the message changed. */
    changes: string[];
    onBack: () => void;
    /** Given while the message's Undo still applies. */
    onUndo?: () => void;
    /** Ends the chat. */
    onClose: () => void;
}) {
    const { c } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const p = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        Animated.timing(p, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    }, [p]);
    const w = tr.hand.chat;
    return (
        <Animated.View pointerEvents="box-none"
            style={[s.wrap, { bottom: Math.max(insets.bottom, 8) + 6, opacity: p, transform: [{ translateY: p.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }] }]}>
            <View style={s.bar}>
                <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={w.backToChat} style={s.back}>
                    <View style={s.badge}><Icon name="sparkles" size={16} color={c.onAccent} /></View>
                    <View style={{ flex: 1 }}>
                        <Text style={s.title} numberOfLines={1}>{w.backToChat}</Text>
                        {changes.length ? <Text style={s.detail} numberOfLines={1}>{changes.join(' · ')}</Text> : null}
                    </View>
                    <Icon name="chevron-up" size={18} color={c.textSecondary} />
                </Pressable>
                {onUndo ? (
                    <Pressable onPress={onUndo} hitSlop={8} accessibilityRole="button" style={s.undo}>
                        <Icon name="undo" size={14} color={c.accentInk} />
                        <Text style={s.undoText}>{w.undo}</Text>
                    </Pressable>
                ) : null}
                <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr.common.close} style={s.close}>
                    <Icon name="close" size={16} color={c.textSecondary} />
                </Pressable>
            </View>
        </Animated.View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    wrap: { position: 'absolute', left: 12, right: 12 },
    bar: {
        flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingLeft: 8, paddingRight: 12,
        borderRadius: radius.xl, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong,
        shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8,
    },
    back: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
    badge: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
    title: { fontFamily: font.sansSemiBold, fontSize: 14, lineHeight: 18, color: c.text },
    detail: { fontFamily: font.sansMedium, fontSize: 12, lineHeight: 16, color: c.textTertiary },
    undo: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full, backgroundColor: c.accentSoft },
    undoText: { fontFamily: font.sansSemiBold, fontSize: 13, color: c.accentInk },
    close: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.raised },
});
