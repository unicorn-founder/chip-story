import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import 'react-native-reanimated';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuth } from '@/hooks/use-auth';
import {initAnalytics} from "@/services/mixpanel";
import { GiphySDK } from '@giphy/react-native-sdk';

export const unstable_settings = {
    anchor: '(tabs)',
};

export default function RootLayout() {
    const colorScheme = useColorScheme();
    const { user, isLoading } = useAuth();
    const router = useRouter();
    const segments = useSegments();

    GiphySDK.configure({ apiKey: process.env.EXPO_PUBLIC_GIPHY_API_KEY! });

    useEffect(() => {
        if (isLoading) return;

        const inAuthGroup = segments[0] === 'login';

        if (!user && !inAuthGroup) {
            router.replace('/login');
        } else if (user && inAuthGroup) {
            router.replace('/');
        }
    }, [user, isLoading, segments]);

    useEffect(() => {
        initAnalytics();
    }, []);

    if (isLoading) return null;

    return (
        <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
            <Stack>
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="login" options={{ headerShown: false }} />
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
            <StatusBar style="auto" />
        </ThemeProvider>
    );
}