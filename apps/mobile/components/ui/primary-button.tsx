import React, { useRef } from 'react';
import {
    Pressable,
    Text,
    View,
    StyleSheet,
    Animated,
    ViewStyle,
    ActivityIndicator,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { IconSymbol } from '@/components/ui/icon-symbol';

const DEPTH_OFFSET = 4;
const ACCENT = '#D4E815';
const ACCENT_DEPTH = '#8aac00';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const MUTED = '#555e55';

type ButtonVariant = 'pill' | 'block';
type ButtonTone = 'primary' | 'secondary';

export default function PrimaryButton({
                                          label,
                                          icon,
                                          onPress,
                                          disabled = false,
                                          loading = false,
                                          style,
                                          variant = 'block',
                                          tone = 'primary',
                                      }: {
    label: string;
    icon?: string;
    onPress: () => void;
    disabled?: boolean;
    loading?: boolean;
    style?: ViewStyle;
    variant?: ButtonVariant;
    tone?: ButtonTone;
}) {
    const pressAnim = useRef(new Animated.Value(0)).current;

    const isPill = variant === 'pill';
    const isPrimary = tone === 'primary';

    const handlePressIn = () => {
        if (disabled) return;

        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Animated.spring(pressAnim, {
            toValue: 1,
            useNativeDriver: true,
            speed: 40,
            bounciness: 0,
        }).start();
    };

    const handlePressOut = () => {
        Animated.spring(pressAnim, {
            toValue: 0,
            useNativeDriver: true,
            speed: 30,
            bounciness: 4,
        }).start();
    };

    const buttonTranslateY = pressAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, DEPTH_OFFSET],
    });

    const depthTranslateY = pressAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [DEPTH_OFFSET, 0],
    });

    const depthOpacity = pressAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [1, 0],
    });

    const buttonStyle = [
        styles.button,
        isPill ? styles.buttonPill : styles.buttonBlock,
        isPrimary ? styles.buttonPrimary : styles.buttonSecondary,
        disabled && (isPrimary ? styles.buttonPrimaryDisabled : styles.buttonSecondaryDisabled),
    ];

    const depthStyle = [
        styles.depth,
        isPill ? styles.depthPill : styles.depthBlock,
        isPrimary ? styles.depthPrimary : styles.depthSecondary,
        disabled && styles.depthDisabled,
    ];

    const textStyle = [
        styles.text,
        isPrimary ? styles.textPrimary : styles.textSecondary,
        disabled && styles.textDisabled,
        isPill && styles.textPill,
    ];

    const iconColor = disabled
        ? MUTED
        : isPrimary
            ? '#000'
            : ACCENT;

    return (
        <View
            style={[
                styles.wrapper,
                isPill ? styles.wrapperPill : styles.wrapperBlock,
                style,
            ]}
        >
            {isPrimary && (
                <Animated.View
                    pointerEvents="none"
                    style={[
                        ...depthStyle,
                        {
                            transform: [{ translateY: depthTranslateY }],
                            opacity: depthOpacity,
                        },
                    ]}
                />
            )}

            <Animated.View style={{ transform: [{ translateY: buttonTranslateY }] }}>
                <Pressable
                    style={buttonStyle}
                    onPress={onPress}
                    onPressIn={handlePressIn}
                    onPressOut={handlePressOut}
                    disabled={disabled}
                >
                    {loading ? (
                        <ActivityIndicator
                            size="small"
                            color={isPrimary ? '#000' : ACCENT}
                        />
                    ) : (
                        <>
                            {icon && <IconSymbol name={icon} size={16} color={iconColor} />}
                            <Text style={textStyle}>{label}</Text>
                        </>
                    )}
                </Pressable>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrapper: {
        position: 'relative',
    },

    wrapperPill: {
        alignSelf: 'flex-start',
    },

    wrapperBlock: {
        alignSelf: 'stretch',
    },

    depth: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
    },

    depthPill: {
        borderRadius: 999,
    },

    depthBlock: {
        borderRadius: 14,
    },

    depthPrimary: {
        backgroundColor: ACCENT_DEPTH,
    },

    depthSecondary: {
        backgroundColor: 'transparent',
    },

    depthDisabled: {
        backgroundColor: 'transparent',
    },

    button: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },

    buttonPill: {
        minHeight: 40,
        paddingHorizontal: 14,
        borderRadius: 999,
    },

    buttonBlock: {
        minHeight: 50,
        paddingHorizontal: 16,
        borderRadius: 14,
    },

    buttonPrimary: {
        backgroundColor: ACCENT,
    },

    buttonSecondary: {
        backgroundColor: ACCENT + '0d',
        borderWidth: 1.5,
        borderColor: ACCENT + '60',
    },

    buttonPrimaryDisabled: {
        backgroundColor: SURFACE,
        borderWidth: 1,
        borderColor: BORDER,
    },

    buttonSecondaryDisabled: {
        backgroundColor: 'transparent',
        borderColor: BORDER,
    },

    text: {
        fontWeight: '700',
    },

    textPill: {
        fontSize: 14,
    },

    textPrimary: {
        color: '#000',
        fontSize: 16,
        letterSpacing: 0.2,
    },

    textSecondary: {
        color: ACCENT,
        fontSize: 15,
    },

    textDisabled: {
        color: MUTED,
    },
});