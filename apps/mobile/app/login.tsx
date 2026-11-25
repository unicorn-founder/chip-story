// app/login.tsx
//
// Sign in or create an account (email + password, Apple on iOS, Google).
// "I already have an account" (Welcome) and "Sign in" (paywall) open it in
// sign-in mode. After subscribing without an account, the root layout sends
// people here in sign-up mode with `after=purchase`: their stacks need an
// account to be saved, and there is no way back to the paywall. There is no
// navigation after success — the root layout sees the new session and routes
// to the paywall or home.

import React, { useRef, useState } from 'react';
import {
    KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as WebBrowser from 'expo-web-browser';
import * as Haptics from 'expo-haptics';
import * as AuthSession from 'expo-auth-session';
import { supabase } from '@/services/supabase';
import { TERMS_URL, PRIVACY_URL } from '@/services/config';
import { font, type Palette, type TypeScale } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button, IconButton } from '@/components/cs/controls';
import { BrandChip, Glow } from '@/components/cs/art';
import { Icon } from '@/components/cs/icon';
import { TextField } from '@/components/cs/text-field';
import { Headline } from '@/components/onboarding/step-shell';
import { t as i18n } from '@/lib/i18n';

WebBrowser.maybeCompleteAuthSession();

const copy = i18n.account.login;

/** Supabase's auth error in the app's language; one it doesn't know passes through as it came. */
function authErrorText(error: { code?: string; message: string }): string {
    switch (error.code) {
        case 'invalid_credentials': return copy.errors.invalidCredentials;
        case 'user_already_exists':
        case 'email_exists': return copy.errors.emailExists;
        case 'weak_password': return copy.errors.weakPassword;
        case 'email_not_confirmed': return copy.errors.emailNotConfirmed;
        case 'email_address_invalid':
        case 'validation_failed': return copy.errors.invalidEmail;
        case 'over_request_rate_limit':
        case 'over_email_send_rate_limit': return copy.errors.tooManyTries;
        default: return error.message;
    }
}

export default function LoginScreen() {
    return (
        <AppThemeProvider>
            <Login />
        </AppThemeProvider>
    );
}

function Login() {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const params = useLocalSearchParams<{ mode?: string; after?: string }>();
    const afterPurchase = params.after === 'purchase';
    const passwordRef = useRef<TextInput>(null);

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    // After a sign-up that waits on its confirmation email: where to look, instead of a screen that does nothing.
    const [notice, setNotice] = useState('');
    const [mode, setMode] = useState<'login' | 'signup'>(params.mode === 'signup' ? 'signup' : 'login');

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

            if (result.type === 'success') {
                const url = result.url;
                const fragment = url.includes('#') ? url.split('#')[1] : url.split('?')[1];
                const params = new URLSearchParams(fragment);
                const accessToken = params.get('access_token');
                const refreshToken = params.get('refresh_token');

                if (accessToken) {
                    const { error: sessionError } = await supabase.auth.setSession({
                        access_token: accessToken,
                        refresh_token: refreshToken ?? '',
                    });
                    if (sessionError) throw sessionError;
                }
            }
        } catch (e: any) {
            console.error('Google login error:', e);
            setError(copy.googleFailed);
        }
    }

    async function handleEmailAuth() {
        setError('');
        setNotice('');
        if (!email.trim() || !password.trim()) {
            setError(copy.missingFields);
            return;
        }
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        setLoading(true);
        try {
            if (mode === 'login') {
                const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
                if (authError) setError(authErrorText(authError));
                return;
            }
            // With "Confirm email" off in Supabase the new account comes back signed in and the
            // root layout takes over. With it on there is no session: the link in the email signs
            // them in through auth/callback, and until then they're told where to look.
            const { data, error: authError } = await supabase.auth.signUp({
                email: email.trim(), password,
                options: { emailRedirectTo: AuthSession.makeRedirectUri({ scheme: 'chipstory', path: 'auth/callback' }) },
            });
            if (authError) setError(authErrorText(authError));
            // An address that already has an account comes back as a user with no identities.
            else if (!data.session && data.user?.identities?.length === 0) setError(copy.errors.emailExists);
            else if (!data.session) setNotice(copy.checkInbox(email.trim()));
        } catch {
            setError(i18n.common.somethingWentWrongRetry);
        } finally {
            setLoading(false);
        }
    }

    const signup = mode === 'signup';

    return (
        <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <Glow width={320} height={220} tint={c.accentInk} opacity={0.1} style={{ right: -60, top: -60 }} />
            <ScrollView
                contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 4, paddingBottom: Math.max(insets.bottom, 16) }]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.nav}>
                    {afterPurchase ? (
                        <View style={{ width: 44 }} />
                    ) : (
                        <IconButton
                            icon="chevron-left"
                            accessibilityLabel={i18n.common.back}
                            onPress={() => (router.canGoBack() ? router.back() : router.replace('/onboarding'))}
                        />
                    )}
                    <View style={styles.logo}>
                        <BrandChip size={22} />
                        <Text style={t.labelM}>Poker Creator AI</Text>
                    </View>
                    <View style={{ width: 44 }} />
                </View>

                <View style={styles.header}>
                    {afterPurchase && <Badge label={i18n.account.shared.proUnlocked} tone="solid" dot />}
                    {afterPurchase && signup ? (
                        <Headline text={copy.afterPurchaseTitle} italic={copy.afterPurchaseAccent} />
                    ) : (
                        <Headline text={signup ? copy.signUpTitle : copy.signInTitle} italic={signup ? copy.signUpAccent : copy.signInAccent} />
                    )}
                    <Text style={[t.bodyL, { color: c.textSecondary }]}>
                        {afterPurchase ? (signup ? copy.afterPurchaseSignUp : copy.afterPurchaseSignIn) : copy.tagline}
                    </Text>
                </View>

                <View style={styles.form}>
                    {Platform.OS === 'ios' && (
                        <Button
                            label={copy.apple}
                            variant="light"
                            iconNode={<Icon name="apple" size={20} color={c.canvas} />}
                            onPress={handleAppleLogin}
                        />
                    )}
                    <Button
                        label={copy.google}
                        variant="secondary"
                        iconNode={<Icon name="google" size={20} />}
                        onPress={handleGoogleLogin}
                    />

                    <View style={styles.orRow}>
                        <View style={styles.orLine} />
                        <Text style={[t.overline, { color: c.textTertiary }]}>{copy.orEmail}</Text>
                        <View style={styles.orLine} />
                    </View>

                    <TextField
                        label={copy.email}
                        placeholder={copy.emailPlaceholder}
                        value={email}
                        onChangeText={setEmail}
                        autoCapitalize="none"
                        autoComplete="email"
                        keyboardType="email-address"
                        returnKeyType="next"
                        onSubmitEditing={() => passwordRef.current?.focus()}
                    />
                    <TextField
                        ref={passwordRef}
                        label={copy.password}
                        placeholder={signup ? copy.newPassword : copy.yourPassword}
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry
                        autoComplete={signup ? 'new-password' : 'current-password'}
                        returnKeyType="done"
                        onSubmitEditing={handleEmailAuth}
                        error={error || null}
                    />

                    {notice ? (
                        <View style={styles.notice}>
                            <Icon name="mail" size={18} color={c.accentInk} />
                            <Text style={[t.bodyM, { flex: 1, color: c.text }]}>{notice}</Text>
                        </View>
                    ) : null}
                    <View style={{ gap: 14, paddingTop: 6, alignItems: 'center' }}>
                        <Button label={signup ? copy.createAccount : i18n.common.signIn} onPress={handleEmailAuth} loading={loading} disabled={loading} />
                        <Pressable onPress={() => { setError(''); setNotice(''); setMode((m) => (m === 'login' ? 'signup' : 'login')); }} hitSlop={8}>
                            <Text style={[t.bodyM, { color: c.textSecondary }]}>
                                {signup ? copy.haveAccount : copy.noAccount}
                                <Text style={{ fontFamily: font.sansSemiBold, color: c.accentInk }}>{signup ? i18n.common.signIn : copy.signUp}</Text>
                            </Text>
                        </Pressable>
                    </View>
                </View>

                <View style={{ flex: 1, minHeight: 24 }} />

                <Text style={[t.bodyS, styles.legal]}>
                    {copy.legalBefore}
                    <Text style={styles.legalLink} onPress={() => WebBrowser.openBrowserAsync(TERMS_URL)}>{i18n.account.shared.terms}</Text>
                    {copy.legalBetween}
                    <Text style={styles.legalLink} onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL)}>{i18n.account.shared.privacy}</Text>
                    {copy.legalAfter}
                </Text>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas, overflow: 'hidden' },
    scroll: { flexGrow: 1 },
    nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
    logo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    header: { gap: 10, paddingHorizontal: 24, paddingTop: 16, paddingBottom: 24 },
    form: { gap: 12, paddingHorizontal: 24 },
    orRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
    orLine: { flex: 1, height: 1, backgroundColor: c.borderStrong },
    notice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, backgroundColor: c.accentSoft },
    legal: { color: c.textTertiary, textAlign: 'center', paddingHorizontal: 40 },
    legalLink: { color: c.textSecondary, textDecorationLine: 'underline' },
});
