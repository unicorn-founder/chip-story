// app/(tabs)/_layout.tsx
import {Tabs} from 'expo-router';
import React from 'react';
import {CustomTabBar} from "@/components/ui/custom-tab-bar";

export default function TabLayout() {
    return (
        <Tabs tabBar={(props) => <CustomTabBar {...props} />}>
            <Tabs.Screen
                name="index"
                options={{
                    title: 'Home',
                    headerShown: false,
                }}
            />
            <Tabs.Screen
                name="history"
                options={{
                    title: 'History',
                    headerShown: false,
                }}
            />
            <Tabs.Screen
                name="profile"
                options={{
                    title: 'Profile',
                    headerShown: false,
                }}
            />
        </Tabs>
    );
}