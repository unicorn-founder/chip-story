import { DarkTheme, DefaultTheme, ThemeProvider, type Theme } from '@react-navigation/native';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, LogBox } from 'react-native';
import 'react-native-reanimated';

import { useFonts } from 'expo-font';
import {
    SchibstedGrotesk_400Regular, SchibstedGrotesk_500Medium, SchibstedGrotesk_600SemiBold, SchibstedGrotesk_700Bold,
} from '@expo-google-fonts/schibsted-grotesk';
import { GeistMono_400Regular, GeistMono_500Medium } from '@expo-google-fonts/geist-mono';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { palettes } from '@/constants/design';
import { useAuth } from '@/hooks/use-auth';
import { useSubscription } from '@/hooks/use-subscription';
import { analytics, initAnalytics } from "@/services/mixpanel";
import { reportLastCrash } from '@/services/crash-report';
import { consumePostPurchaseWelcome, syncOnboardingAnswers } from '@/services/onboarding';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { GiphySDK } from '@giphy/react-native-sdk';
import * as Notifications from 'expo-notifications';
import { HandReadBanner } from '@/components/hand/read-banner';
import { resumeReads } from '@/lib/hand/read';
import { draftRestored, openDraft } from '@/lib/hand/store';
import { syncBrand } from '@/lib/sync/brand';
import { syncReels } from '@/lib/sync/reels';
import { BrandClashSheet } from '@/components/sync/brand-clash-sheet';

// Screenshot builds capture the screen as it is: no dev warning toasts over it.
if (SCREENSHOT_MODE) LogBox.ignoreAllLogs(true);

// Hold the native splash until auth has resolved and we are on the screen we
// will stay on. Left to auto-hide, it dropped on the first JS frame — which
// rendered nothing while the session loaded — and that gap was the white screen.
void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ fade: true, duration: 250 });

// Every screen paints its own background, but the navigator paints the
// theme's background underneath first; match it to the active palette.
const withAppBackground = (theme: Theme, scheme: 'light' | 'dark'): Theme => ({
    ...theme,
    colors: { ...theme.colors, background: palettes[scheme].canvas },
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
        SchibstedGrotesk_400Regular,
        SchibstedGrotesk_500Medium,
        SchibstedGrotesk_600SemiBold,
        SchibstedGrotesk_700Bold,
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
        // auth/callback is let through so a sign-in link can set the session before this redirects.
        } else if (!user && screen !== 'onboarding' && screen !== 'paywall' && screen !== 'login' && screen !== 'auth') {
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
        // Why the last run died, when an uncaught exception ended it.
        reportLastCrash();
        // A hand read cut off when the app was last suspended or closed.
        void resumeReads();
        // app_opened: Mixpanel's automatic events are off (services/mixpanel.ts), so this is the
        // daily-use and retention event. Back from the background counts; back from a system
        // sheet (Face ID, a permission prompt: inactive, not background) doesn't.
        void analytics.track('app_opened', { from: 'launch' });
        let last = AppState.currentState;
        const sub = AppState.addEventListener('change', (st) => {
            if (st === 'active' && last === 'background') void analytics.track('app_opened', { from: 'background' });
            last = st;
        });
        return () => sub.remove();
    }, []);

    // A tapped "Your hand reel is ready" notification (local or pushed) opens the reel,
    // also from a cold start: held until the user is in the app and the drafts are loaded.
    const [tapped, setTapped] = useState<{ url: string; draftId: string | null } | null>(null);
    useEffect(() => {
        const take = (r: Notifications.NotificationResponse | null) => {
            const data = r?.notification.request.content.data;
            if (typeof data?.url !== 'string' || !data.url.startsWith('/hand/')) return;
            setTapped({ url: data.url, draftId: typeof data.draftId === 'string' ? data.draftId : null });
            // Handled once: the next cold start shouldn't open it again.
            void Notifications.clearLastNotificationResponseAsync();
        };
        void Notifications.getLastNotificationResponseAsync().then(take);
        const sub = Notifications.addNotificationResponseReceivedListener(take);
        return () => sub.remove();
    }, []);
    const inApp = !isLoading && fontsReady && !!user && subscription === 'active';
    useEffect(() => {
        if (!tapped || !inApp) return;
        let gone = false;
        void draftRestored.then(() => {
            if (gone) return;
            setTapped(null);
            // The notification is about one draft: make it the one the flow shows.
            if (tapped.draftId && !openDraft(tapped.draftId)) return;
            router.push(tapped.url as never);
        });
        return () => { gone = true; };
    }, [tapped, inApp, router]);

    const userId = user?.id;
    useEffect(() => {
        if (userId) void syncOnboardingAnswers(userId);
    }, [userId]);

    // The brand, saved styles and hand reels, shared with the web studio: on sign-in and whenever the app comes back.
    useEffect(() => {
        if (!inApp || SCREENSHOT_MODE) return;
        const sync = () => { void syncBrand(); void syncReels(); };
        sync();
        const sub = AppState.addEventListener('change', (st) => { if (st === 'active') sync(); });
        return () => sub.remove();
    }, [inApp, userId]);

    if (isLoading || !fontsReady) return null;

    return (
        <ThemeProvider value={withAppBackground(colorScheme === 'light' ? DefaultTheme : DarkTheme, colorScheme === 'light' ? 'light' : 'dark')}>
            {/* Light text for the screens that are always dark; themed screens set their own
                (AppThemeProvider). It must come before the Stack: status bar entries stack in
                mount order, and the last one wins. Screenshot builds hide it; the listing
                compositor draws a clean 9:41 bar. */}
            <StatusBar style="light" hidden={SCREENSHOT_MODE} />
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
                <Stack.Screen name="editor" options={{ presentation: 'fullScreenModal', headerShown: false, animation: 'slide_from_bottom' }} />
                <Stack.Screen
                    name="capture"
                    options={{ presentation: 'transparentModal', headerShown: false, animation: 'fade' }}
                />
                <Stack.Screen name="type-stack" options={{ presentation: 'modal', headerShown: false }} />
                <Stack.Screen name="add-moment" options={{ presentation: 'modal', headerShown: false }} />
                <Stack.Screen name="share-timeline" options={{ presentation: 'modal', headerShown: false }} />
                <Stack.Screen name="profile" options={{ presentation: 'card', headerShown: false }} />
                <Stack.Screen name="finish-event" options={{ presentation: 'card', headerShown: false }} />
                <Stack.Screen name="event-switcher" options={{ presentation: 'transparentModal', headerShown: false, animation: 'fade' }} />
                <Stack.Screen name="creator" options={{ presentation: 'card', headerShown: false }} />
                <Stack.Screen name="end-card" options={{ presentation: 'fullScreenModal', headerShown: false, animation: 'slide_from_bottom' }} />
                <Stack.Screen name="hand/pick" options={{ presentation: 'card', headerShown: false }} />
                <Stack.Screen name="hand/record" options={{ presentation: 'fullScreenModal', headerShown: false }} />
                <Stack.Screen name="hand/reading" options={{ presentation: 'card', headerShown: false }} />
                <Stack.Screen name="hand/review" options={{ presentation: 'card', headerShown: false }} />
                <Stack.Screen name="hand/fix" options={{ presentation: 'card', headerShown: false }} />
                <Stack.Screen name="hand/editor" options={{ presentation: 'card', headerShown: false, gestureEnabled: false }} />
                <Stack.Screen name="hand/tell" options={{ presentation: 'card', headerShown: false }} />
                <Stack.Screen name="hand/told" options={{ presentation: 'card', headerShown: false }} />
            </Stack>
            {user ? <HandReadBanner /> : null}
            {inApp && !SCREENSHOT_MODE ? <BrandClashSheet /> : null}
        </ThemeProvider>
    );
}