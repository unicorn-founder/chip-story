// app/hand/review.tsx
//
// Hand reel — check the read, full screen: reached from "Watch the clip" on the
// reading and fix-up screens. The screen itself is components/hand/check-read,
// which the editor's Cards tool opens in a sheet instead.

import React from 'react';
import { useRouter } from 'expo-router';
import { AppThemeProvider } from '@/hooks/use-theme';
import { CheckRead } from '@/components/hand/check-read';

export default function HandReviewRoute() {
    const router = useRouter();
    return (
        <AppThemeProvider>
            <CheckRead onClose={() => router.back()} />
        </AppThemeProvider>
    );
}
