// components/cs/sheet-modal.tsx
//
// A bottom sheet in a Modal. The backdrop fades in while the sheet slides up,
// and on close both go out together before the Modal goes away. Modal's own
// "slide" moves the dimmed backdrop up with the sheet: a dark band climbing
// the screen ahead of it.
//
// The sliding layer covers the whole screen and lays its child out at the
// bottom, so a sheet keeps its own styles — a maxHeight in percent, the
// keyboard pushing it up — as if it sat in the Modal directly. While it goes
// out it keeps showing what it showed open: callers often clear the sheet's
// data the moment they close it.

import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/hooks/use-theme';
import { t as tr } from '@/lib/i18n';

const IN_MS = 320;
const OUT_MS = 220;

export function SheetModal({ visible, onClose, onShown, avoidKeyboard = false, style, children }: {
    visible: boolean;
    onClose: () => void;
    /** Once the sheet has landed: the moment to focus a field, so the keyboard follows the sheet up. */
    onShown?: () => void;
    /** Lifts the sheet with the keyboard (iOS). */
    avoidKeyboard?: boolean;
    /** On the full-screen layer the sheet sits at the bottom of: a top inset, say. */
    style?: StyleProp<ViewStyle>;
    children: React.ReactNode;
}) {
    const { c } = useTheme();
    const { height } = useWindowDimensions();
    // Stays up while the sheet goes out, then lets the Modal close.
    const [shown, setShown] = useState(visible);
    const p = useRef(new Animated.Value(0)).current;
    const last = useRef(children);
    const shownRef = useRef(onShown);
    shownRef.current = onShown;
    if (visible) last.current = children;

    useEffect(() => {
        if (visible) setShown(true);
    }, [visible]);

    useEffect(() => {
        if (!shown) return;
        if (visible) {
            Animated.timing(p, { toValue: 1, duration: IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true })
                .start(({ finished }) => { if (finished) shownRef.current?.(); });
        } else {
            // The keyboard goes with the sheet, not after it.
            Keyboard.dismiss();
            Animated.timing(p, { toValue: 0, duration: OUT_MS, easing: Easing.in(Easing.cubic), useNativeDriver: true })
                .start(({ finished }) => { if (finished) setShown(false); });
        }
    }, [visible, shown, p]);

    const Layer = avoidKeyboard ? KeyboardAvoidingView : View;
    return (
        <Modal visible={shown} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay, opacity: p }]}>
                <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={tr.common.close} />
            </Animated.View>
            <Layer style={{ flex: 1 }} pointerEvents="box-none" {...(avoidKeyboard ? { behavior: Platform.OS === 'ios' ? 'padding' as const : undefined } : {})}>
                <Animated.View
                    pointerEvents="box-none"
                    style={[s.layer, style, { transform: [{ translateY: p.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] }]}
                >
                    {visible ? children : last.current}
                </Animated.View>
            </Layer>
        </Modal>
    );
}

const s = StyleSheet.create({
    layer: { flex: 1, justifyContent: 'flex-end' },
});
