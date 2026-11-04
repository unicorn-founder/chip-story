// app/(tabs)/_layout.tsx
//
// Four tabs around the lime Capture button: Live (the running event), Events
// (results and history), Studio (everything you post) and You. The tab screens
// follow the light/dark theme; see hooks/use-theme.tsx.

import { Tabs } from 'expo-router';
import React from 'react';
import { CustomTabBar } from '@/components/ui/custom-tab-bar';
import { AppThemeProvider } from '@/hooks/use-theme';

export default function TabLayout() {
    return (
        <AppThemeProvider>
            <Tabs tabBar={(props) => <CustomTabBar {...props} />} screenOptions={{ headerShown: false }}>
                <Tabs.Screen name="index" options={{ title: 'Live' }} />
                <Tabs.Screen name="events" options={{ title: 'Events' }} />
                <Tabs.Screen name="studio" options={{ title: 'Studio' }} />
                <Tabs.Screen name="profile" options={{ title: 'You' }} />
            </Tabs>
        </AppThemeProvider>
    );
}
