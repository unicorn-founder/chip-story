// app/(tabs)/_layout.tsx
//
// Two tabs around the + button: Live (the running event: stats and timeline)
// and Events (results and history). Profile opens from the avatar on Live
// (app/profile.tsx). The tab screens follow the light/dark theme; see
// hooks/use-theme.tsx.

import { Tabs } from 'expo-router';
import React from 'react';
import { CustomTabBar } from '@/components/ui/custom-tab-bar';
import { AppThemeProvider } from '@/hooks/use-theme';
import { t } from '@/lib/i18n';

export default function TabLayout() {
    return (
        <AppThemeProvider>
            <Tabs tabBar={(props) => <CustomTabBar {...props} />} screenOptions={{ headerShown: false }}>
                <Tabs.Screen name="index" options={{ title: t.events.tabs.live }} />
                <Tabs.Screen name="events" options={{ title: t.events.tabs.events }} />
            </Tabs>
        </AppThemeProvider>
    );
}
