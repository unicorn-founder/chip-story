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
import {TERMS_URL, PRIVACY_URL} from '@/services/config';
import PrimaryButton from "@/components/ui/primary-button";
import * as AuthSession from 'expo-auth-session';
import Svg, {Path} from 'react-native-svg';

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

    async function handleGoogleLogin() {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        try {
            const redirectUrl = AuthSession.makeRedirectUri({
                scheme: 'chipstory',
                path: 'auth/callback',
            });

            const { data, error } = await supabase.auth.signInWithOAuth({
                provider: 'google',
                options: {
                    redirectTo: redirectUrl,
                    skipBrowserRedirect: true,
                },
            });
            if (error) throw error;
            if (!data.url) throw new Error('No OAuth URL returned');

            const result = await WebBrowser.openAuthSessionAsync(
                data.url,
                redirectUrl,
                { showInRecents: true }  // keeps browser in recent apps on Android
            );

            console.log('result type:', result.type);

            if (result.type === 'success') {
                const url = result.url;
                const fragment = url.includes('#') ? url.split('#')[1] : url.split('?')[1];
                const params = new URLSearchParams(fragment);
                const accessToken = params.get('access_token');
                const refreshToken = params.get('refresh_token');

                console.log('access_token found:', !!accessToken);

                if (accessToken) {
                    const { error: sessionError } = await supabase.auth.setSession({
                        access_token: accessToken,
                        refresh_token: refreshToken ?? '',
                    });
                    const { data: check } = await supabase.auth.getSession();
                    console.log('Session after set:', check.session?.user?.email);
                    if (sessionError) throw sessionError;
                }
            }
        } catch (e: any) {
            console.error('Google login error:', e);
            setError('Google sign in failed. Please try again.');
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

                    <PrimaryButton
                        label={mode === 'login' ? 'Sign In' : 'Create Account'}
                        onPress={handleEmailAuth}
                        disabled={loading}
                        loading={loading}
                        tone="primary"
                        variant="block"
                    />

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
                        <AppleSignInButton onPress={handleAppleLogin}/>
                    )}
                    <GoogleSignInButton onPress={handleGoogleLogin}/>
                </Animated.View>

                {/* Footer */}
                <Animated.View style={[styles.footer, { opacity: footerOpacity }]}>
                    <View style={styles.divider} />
                    <Text style={styles.footerText}>
                        By continuing, you agree to our{' '}
                        <Text
                            style={styles.footerLink}
                            onPress={() => WebBrowser.openBrowserAsync(TERMS_URL)}
                        >
                            Terms of Service
                        </Text>
                        {' '}and{' '}
                        <Text
                            style={styles.footerLink}
                            onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL)}
                        >
                            Privacy Policy
                        </Text>
                    </Text>
                </Animated.View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

function AppleSignInButton({onPress}: {onPress: () => void}) {
    const pressAnim = useRef(new Animated.Value(0)).current;

    const handlePressIn = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Animated.spring(pressAnim, {toValue: 1, useNativeDriver: true, speed: 40, bounciness: 0}).start();
    };
    const handlePressOut = () => {
        Animated.spring(pressAnim, {toValue: 0, useNativeDriver: true, speed: 30, bounciness: 4}).start();
    };

    const translateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [0, 4]});
    const depthTranslateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [4, 0]});
    const depthOpacity = pressAnim.interpolate({inputRange: [0, 1], outputRange: [1, 0]});

    return (
        <View style={{position: 'relative'}}>
            <Animated.View
                pointerEvents="none"
                style={[styles.appleDepth, {
                    transform: [{translateY: depthTranslateY}],
                    opacity: depthOpacity,
                }]}
            />
            <Animated.View style={{transform: [{translateY}]}}>
                <Pressable
                    style={styles.appleBtn}
                    onPress={onPress}
                    onPressIn={handlePressIn}
                    onPressOut={handlePressOut}
                >
                    <Svg width={20} height={20} viewBox="0 0 814 1000">
                        <Path
                            fill="#fff"
                            d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76 0-103.7 40.8-165.9 40.8s-105-57.8-155.5-127.4C46 790.7 0 663 0 541.8c0-207.5 135.4-317.3 269-317.3 70.1 0 128.4 46.4 172.5 46.4 42.8 0 110.2-49 192.5-49 31 0 110.7 2.6 168.4 83.1zm-198.5-160.1c31.6-37.6 54.1-89.9 54.1-142.1 0-7.1-.6-14.3-1.9-20.1-51.5 2-112.3 34.4-148.7 75.8-28.5 32.4-55.1 84.7-55.1 137.6 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 46.5 0 102.5-30.4 136.1-70.6z"
                        />
                    </Svg>
                    <Text style={styles.appleBtnText}>Continue with Apple</Text>
                </Pressable>
            </Animated.View>
        </View>
    );
}

function GoogleSignInButton({onPress}: {onPress: () => void}) {
    const pressAnim = useRef(new Animated.Value(0)).current;

    const handlePressIn = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Animated.spring(pressAnim, {toValue: 1, useNativeDriver: true, speed: 40, bounciness: 0}).start();
    };
    const handlePressOut = () => {
        Animated.spring(pressAnim, {toValue: 0, useNativeDriver: true, speed: 30, bounciness: 4}).start();
    };

    const translateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [0, 4]});
    const depthTranslateY = pressAnim.interpolate({inputRange: [0, 1], outputRange: [4, 0]});
    const depthOpacity = pressAnim.interpolate({inputRange: [0, 1], outputRange: [1, 0]});

    return (
        <View style={{position: 'relative'}}>
            <Animated.View
                pointerEvents="none"
                style={[styles.googleDepth, {
                    transform: [{translateY: depthTranslateY}],
                    opacity: depthOpacity,
                }]}
            />
            <Animated.View style={{transform: [{translateY}]}}>
                <Pressable
                    style={styles.googleBtn}
                    onPress={onPress}
                    onPressIn={handlePressIn}
                    onPressOut={handlePressOut}
                >
                    <Svg width={20} height={20} viewBox="0 0 48 48">
                        <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                        <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                        <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                        <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                        <Path fill="none" d="M0 0h48v48H0z"/>
                    </Svg>
                    <Text style={styles.googleBtnText}>Continue with Google</Text>
                </Pressable>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    footerLink: { color: ACCENT, fontWeight: '600' },
    appleBtn: {
        width: '100%', height: 56,
        backgroundColor: '#000',
        borderRadius: 14,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        gap: 12,
    },
    appleDepth: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        borderRadius: 14,
        backgroundColor: '#2a2a2a',
    },
    appleBtnText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: '600',
    },
    googleBtn: {
        width: '100%', height: 56,
        backgroundColor: '#fff',
        borderRadius: 14,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        gap: 12,
    },
    googleDepth: {
        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
        borderRadius: 14,
        backgroundColor: '#c0c0c0',
    },
    googleBtnText: {
        color: '#1f1f1f',
        fontSize: 16,
        fontWeight: '600',
    },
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