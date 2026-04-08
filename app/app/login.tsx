// app/login.tsx
import React, { useEffect, useRef, useState } from 'react';
import {
    View, Text, StyleSheet, Platform, Pressable,
    Animated, Dimensions, TextInput, KeyboardAvoidingView,
    ScrollView, ActivityIndicator,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as WebBrowser from 'expo-web-browser';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';

WebBrowser.maybeCompleteAuthSession();

const { width } = Dimensions.get('window');

const ACCENT = '#D4E815';
const BG = '#0a0c0a';
const SURFACE = '#151915';
const BORDER = '#1f241f';
const TEXT_PRIMARY = '#eef0ee';
const TEXT_DIM = '#6b726b';
const GREEN_DARK = '#0d1a0d';
const ERROR = '#ff5f5f';

export default function LoginScreen() {
    const insets = useSafeAreaInsets();

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [mode, setMode] = useState<'login' | 'signup'>('login');

    // Staggered entrance animations
    const logoOpacity = useRef(new Animated.Value(0)).current;
    const logoTranslate = useRef(new Animated.Value(20)).current;
    const titleOpacity = useRef(new Animated.Value(0)).current;
    const titleTranslate = useRef(new Animated.Value(20)).current;
    const subtitleOpacity = useRef(new Animated.Value(0)).current;
    const buttonOpacity = useRef(new Animated.Value(0)).current;
    const buttonTranslate = useRef(new Animated.Value(30)).current;
    const footerOpacity = useRef(new Animated.Value(0)).current;

    const chip1Float = useRef(new Animated.Value(0)).current;
    const chip2Float = useRef(new Animated.Value(0)).current;
    const chip3Float = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        const stagger = (delay: number, opacity: Animated.Value, translate: Animated.Value) =>
            Animated.parallel([
                Animated.timing(opacity, { toValue: 1, duration: 600, delay, useNativeDriver: true }),
                Animated.timing(translate, { toValue: 0, duration: 700, delay, useNativeDriver: true }),
            ]);

        Animated.parallel([
            stagger(200, logoOpacity, logoTranslate),
            stagger(400, titleOpacity, titleTranslate),
            Animated.timing(subtitleOpacity, { toValue: 1, duration: 600, delay: 600, useNativeDriver: true }),
            stagger(800, buttonOpacity, buttonTranslate),
            Animated.timing(footerOpacity, { toValue: 1, duration: 500, delay: 1000, useNativeDriver: true }),
        ]).start();

        const floatLoop = (anim: Animated.Value, duration: number) =>
            Animated.loop(
                Animated.sequence([
                    Animated.timing(anim, { toValue: -8, duration, useNativeDriver: true }),
                    Animated.timing(anim, { toValue: 8, duration, useNativeDriver: true }),
                ])
            );

        floatLoop(chip1Float, 2800).start();
        floatLoop(chip2Float, 3400).start();
        floatLoop(chip3Float, 2200).start();
    }, []);

    async function handleAppleLogin() {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        try {
            const credential = await AppleAuthentication.signInAsync({
                requestedScopes: [
                    AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
                    AppleAuthentication.AppleAuthenticationScope.EMAIL,
                ],
            });
            if (credential.identityToken) {
                await supabase.auth.signInWithIdToken({
                    provider: 'apple',
                    token: credential.identityToken,
                });
            }
        } catch (e: any) {
            if (e.code !== 'ERR_REQUEST_CANCELED') {
                console.error('Apple login error:', e);
            }
        }
    }

    async function handleEmailAuth() {
        setError('');
        if (!email.trim() || !password.trim()) {
            setError('Please enter your email and password.');
            return;
        }
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        setLoading(true);
        try {
            const { error: authError } = mode === 'login'
                ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
                : await supabase.auth.signUp({ email: email.trim(), password });

            if (authError) setError(authError.message);
        } catch (e: any) {
            setError('Something went wrong. Please try again.');
        } finally {
            setLoading(false);
        }
    }

    return (
        <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <LinearGradient
                colors={[GREEN_DARK, BG, BG]}
                locations={[0, 0.4, 1]}
                style={StyleSheet.absoluteFill}
            />

            {/* Decorative chips */}
            <Animated.View style={[styles.floatingChip, styles.chip1, { transform: [{ translateY: chip1Float }] }]}>
                <View style={[styles.chipCircle, { borderColor: ACCENT + '15' }]} />
            </Animated.View>
            <Animated.View style={[styles.floatingChip, styles.chip2, { transform: [{ translateY: chip2Float }] }]}>
                <View style={[styles.chipCircle, styles.chipCircleMd, { borderColor: ACCENT + '0A' }]} />
            </Animated.View>
            <Animated.View style={[styles.floatingChip, styles.chip3, { transform: [{ translateY: chip3Float }] }]}>
                <View style={[styles.chipCircle, styles.chipCircleSm, { borderColor: ACCENT + '10' }]} />
            </Animated.View>

            <View style={styles.glowContainer}>
                <LinearGradient colors={[ACCENT + '08', 'transparent']} style={styles.glow} />
            </View>

            <ScrollView
                contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                {/* Logo */}
                <Animated.View style={[styles.logoContainer, { opacity: logoOpacity, transform: [{ translateY: logoTranslate }] }]}>
                    <View style={styles.logoMark}>
                        <View style={styles.logoChipOuter}>
                            <View style={styles.logoChipInner}>
                                <Text style={styles.logoChipText}>CS</Text>
                            </View>
                        </View>
                    </View>
                </Animated.View>

                {/* Title */}
                <Animated.View style={{ opacity: titleOpacity, transform: [{ translateY: titleTranslate }] }}>
                    <Text style={styles.title}>Chips Story</Text>
                    <View style={styles.titleAccent} />
                </Animated.View>

                {/* Subtitle */}
                <Animated.View style={{ opacity: subtitleOpacity }}>
                    <Text style={styles.subtitle}>Track your chips.{'\n'}Tell your story.</Text>
                </Animated.View>

                {/* Email / Password form */}
                <Animated.View style={[styles.form, { opacity: buttonOpacity, transform: [{ translateY: buttonTranslate }] }]}>

                    <TextInput
                        style={styles.input}
                        placeholder="Email"
                        placeholderTextColor={TEXT_DIM}
                        value={email}
                        onChangeText={setEmail}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        returnKeyType="next"
                        selectionColor={ACCENT}
                    />
                    <TextInput
                        style={styles.input}
                        placeholder="Password"
                        placeholderTextColor={TEXT_DIM}
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry
                        returnKeyType="done"
                        onSubmitEditing={handleEmailAuth}
                        selectionColor={ACCENT}
                    />

                    {error ? <Text style={styles.errorText}>{error}</Text> : null}

                    <Pressable
                        style={({ pressed }) => [styles.emailButton, pressed && { opacity: 0.85 }]}
                        onPress={handleEmailAuth}
                        disabled={loading}
                    >
                        {loading
                            ? <ActivityIndicator color={BG} />
                            : <Text style={styles.emailButtonText}>{mode === 'login' ? 'Sign In' : 'Create Account'}</Text>
                        }
                    </Pressable>

                    <Pressable onPress={() => { setError(''); setMode(m => m === 'login' ? 'signup' : 'login'); }}>
                        <Text style={styles.toggleText}>
                            {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
                            <Text style={styles.toggleAccent}>{mode === 'login' ? 'Sign up' : 'Sign in'}</Text>
                        </Text>
                    </Pressable>

                    {/* Divider */}
                    {Platform.OS === 'ios' && (
                        <View style={styles.orRow}>
                            <View style={styles.orLine} />
                            <Text style={styles.orText}>or</Text>
                            <View style={styles.orLine} />
                        </View>
                    )}

                    {/* Apple Sign In */}
                    {Platform.OS === 'ios' && (
                        <AppleAuthentication.AppleAuthenticationButton
                            buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                            cornerRadius={14}
                            style={styles.appleButton}
                            onPress={handleAppleLogin}
                        />
                    )}
                </Animated.View>

                {/* Footer */}
                <Animated.View style={[styles.footer, { opacity: footerOpacity }]}>
                    <View style={styles.divider} />
                    <Text style={styles.footerText}>By continuing, you agree to our Terms of Service</Text>
                </Animated.View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: BG },
    scroll: { paddingHorizontal: 32, flexGrow: 1 },

    floatingChip: { position: 'absolute' },
    chip1: { top: '8%', right: -20 },
    chip2: { top: '22%', left: -40 },
    chip3: { top: '15%', right: 40 },
    chipCircle: { width: 100, height: 100, borderRadius: 50, borderWidth: 1.5, borderStyle: 'dashed' },
    chipCircleMd: { width: 140, height: 140, borderRadius: 70 },
    chipCircleSm: { width: 60, height: 60, borderRadius: 30 },

    glowContainer: { position: 'absolute', top: 0, left: 0, right: 0, height: 300, alignItems: 'center' },
    glow: { width: width * 1.5, height: 300, borderRadius: 200 },

    logoContainer: { marginBottom: 24 },
    logoMark: { alignSelf: 'flex-start' },
    logoChipOuter: {
        width: 72, height: 72, borderRadius: 36, borderWidth: 3, borderColor: ACCENT,
        justifyContent: 'center', alignItems: 'center', backgroundColor: ACCENT + '0A',
    },
    logoChipInner: {
        width: 52, height: 52, borderRadius: 26, backgroundColor: ACCENT + '18',
        justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: ACCENT + '30',
    },
    logoChipText: { color: ACCENT, fontSize: 18, fontWeight: '900', letterSpacing: 1 },

    title: { color: TEXT_PRIMARY, fontSize: 42, fontWeight: '800', letterSpacing: -1, marginBottom: 8 },
    titleAccent: { width: 40, height: 4, borderRadius: 2, backgroundColor: ACCENT, marginBottom: 20 },
    subtitle: { color: TEXT_DIM, fontSize: 18, lineHeight: 28, fontWeight: '500', marginBottom: 36 },

    // Form
    form: { gap: 12 },
    input: {
        width: '100%', height: 54,
        backgroundColor: SURFACE,
        borderRadius: 14, borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 18,
        color: TEXT_PRIMARY,
        fontSize: 16,
    },
    errorText: { color: ERROR, fontSize: 13, marginTop: -4 },
    emailButton: {
        width: '100%', height: 56,
        backgroundColor: ACCENT,
        borderRadius: 14,
        justifyContent: 'center', alignItems: 'center',
        marginTop: 4,
    },
    emailButtonText: { color: BG, fontSize: 16, fontWeight: '700' },
    toggleText: { color: TEXT_DIM, fontSize: 13, textAlign: 'center', marginTop: 4 },
    toggleAccent: { color: ACCENT, fontWeight: '600' },

    orRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 },
    orLine: { flex: 1, height: 1, backgroundColor: BORDER },
    orText: { color: TEXT_DIM, fontSize: 13 },

    appleButton: { width: '100%', height: 56, borderRadius: 14 },

    footer: { marginTop: 32, alignItems: 'center', gap: 16 },
    divider: { width: 40, height: 1, backgroundColor: BORDER },
    footerText: { color: TEXT_DIM, fontSize: 12, textAlign: 'center' },
});