import { DarkTheme, DefaultTheme, ThemeProvider, type Theme } from '@react-navigation/native';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import 'react-native-reanimated';

import { useFonts } from 'expo-font';
import { InstrumentSerif_400Regular, InstrumentSerif_400Regular_Italic } from '@expo-google-fonts/instrument-serif';
import { Geist_400Regular, Geist_500Medium, Geist_600SemiBold } from '@expo-google-fonts/geist';
import { GeistMono_400Regular, GeistMono_500Medium } from '@expo-google-fonts/geist-mono';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuth } from '@/hooks/use-auth';
import { useSubscription } from '@/hooks/use-subscription';
import {initAnalytics} from "@/services/mixpanel";
import { consumePostPurchaseWelcome, syncOnboardingAnswers } from '@/services/onboarding';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { GiphySDK } from '@giphy/react-native-sdk';

// Hold the native splash until auth has resolved and we are on the screen we
// will stay on. Left to auto-hide, it dropped on the first JS frame — which
// rendered nothing while the session loaded — and that gap was the white screen.
void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ fade: true, duration: 250 });

// Every screen paints its own dark background, but the navigator paints the
// theme's background underneath first, and in light mode that is white.
const BG = '#0a0c0a';
const withAppBackground = (theme: Theme): Theme => ({
    ...theme,
    colors: { ...theme.colors, background: BG },
});

export const unstable_settings = {
    anchor: '(tabs)',
};

export default function RootLayout() {
    const colorScheme = useColorScheme();
    const { user, isLoading } = useAuth();
    const subscription = useSubscription(user?.id ?? null, !isLoading);
    const router = useRouter();
    const segments = useSegments();
    const [fontsLoaded, fontError] = useFonts({
        InstrumentSerif_400Regular,
        InstrumentSerif_400Regular_Italic,
        Geist_400Regular,
        Geist_500Medium,
        Geist_600SemiBold,
        GeistMono_400Regular,
        GeistMono_500Medium,
    });
    // A font that fails to load falls back to the system font; it must not
    // hold the splash forever.
    const fontsReady = fontsLoaded || !!fontError;

    GiphySDK.configure({ apiKey: process.env.EXPO_PUBLIC_GIPHY_API_KEY! });

    // Where each kind of user may be, in the order a new user meets them:
    //   signed out, not subscribed  → onboarding → paywall (sign-in from Welcome)
    //   signed out, subscribed      → sign-up, to save their stacks to an account
    //   signed in, not subscribed   → paywall
    //   signed in, subscribed       → the app (via "You're in" once, after onboarding)
    useEffect(() => {
        if (isLoading || !fontsReady) return;
        // Hold where we are until the entitlement is known, rather than flash
        // the paywall at someone who has already paid.
        if (subscription === 'loading') return;

        const screen = segments[0];
        const subscribed = subscription === 'active';

        // Screenshot builds go wherever the deep link points (services/screenshot-mode.ts).
        if (SCREENSHOT_MODE) {
            SplashScreen.hide();
            return;
        }

        if (!user && subscribed) {
            if (screen !== 'login') router.replace({ pathname: '/login', params: { mode: 'signup', after: 'purchase' } });
            else SplashScreen.hide();
        } else if (!user && screen !== 'onboarding' && screen !== 'paywall' && screen !== 'login') {
            router.replace('/onboarding');
        } else if (user && !subscribed && screen !== 'paywall') {
            router.replace('/paywall');
        } else if (user && subscribed && (screen === 'login' || screen === 'paywall' || screen === 'onboarding')) {
            router.replace(consumePostPurchaseWelcome() ? '/trial-started' : '/');
        } else {
            SplashScreen.hide();
        }
    }, [user, isLoading, fontsReady, subscription, segments, router]);

    useEffect(() => {
        initAnalytics();
    }, []);

    const userId = user?.id;
    useEffect(() => {
        if (userId) void syncOnboardingAnswers(userId);
    }, [userId]);

    if (isLoading || !fontsReady) return null;

    return (
        <ThemeProvider value={withAppBackground(colorScheme === 'dark' ? DarkTheme : DefaultTheme)}>
            <Stack>
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen
                    name="onboarding"
                    options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }}
                />
                <Stack.Screen name="login" options={{ headerShown: false }} />
                <Stack.Screen
                    name="paywall"
                    options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }}
                />
                <Stack.Screen
                    name="trial-started"
                    options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }}
                />
                <Stack.Screen
                    name="select-event"
                    options={{
                        presentation: 'modal',
                        headerShown: false,
                    }}
                />
                <Stack.Screen
                    name="chipstack-modal"
                    options={{
                        presentation: 'modal',
                        headerShown: false,
                    }}
                />
                <Stack.Screen
                    name="chip-processing"
                    options={{
                        presentation: 'modal',
                        headerShown: false,
                    }}
                />
                <Stack.Screen
                    name="chip-detail"
                    options={{ headerShown: false, presentation: 'card' }}
                />
                <Stack.Screen
                    name="add-event"
                    options={{ headerShown: false, presentation: 'card' }}
                />
                <Stack.Screen
                    name="event-detail"
                    options={{ headerShown: false, presentation: 'card' }}
                />
                <Stack.Screen
                    name="event-chips"
                    options={{ headerShown: false, presentation: 'card' }}
                />
                <Stack.Screen
                    name="busto-share"
                    options={{ headerShown: false, presentation: 'card' }}
                />
                <Stack.Screen
                    name="snapshot-detail"
                    options={{
                        presentation: 'fullScreenModal',
                        headerShown: false,
                        animation: 'slide_from_bottom',
                    }}
                />
                <Stack.Screen name="event-chart-share" options={{presentation: 'fullScreenModal', headerShown: false}}/>
            </Stack>
            {/* Screenshot builds hide it; the listing compositor draws a clean 9:41 bar. */}
            <StatusBar style="auto" hidden={SCREENSHOT_MODE} />
        </ThemeProvider>
    );
}