// src/app/(studio)/brand/page.tsx
//
// Brand kit: reads the creator profile, the user's style kits and this month's
// style allowance on the server, and hands them to the editor
// (components/brand/BrandKit.tsx), which saves as you go. Renders with the
// defaults while creator_profiles isn't there yet (getProfile falls back).

import type { Metadata } from 'next';
import { getViewer, getViewerPro } from '@/lib/session';
import { ALLOWANCE, getProfile, listKits, usedThisMonth } from '@/lib/data/profile';
import { BrandKit } from '@/components/brand/BrandKit';

export const metadata: Metadata = { title: 'Brand kit' };

export default async function BrandPage() {
    const [viewer, profile, kits, used, pro] = await Promise.all([getViewer(), getProfile(), listKits(), usedThisMonth('style'), getViewerPro()]);
    // The allowance starts again on the 1st (UTC), as the backend counts it.
    const now = new Date();
    const resetsOn = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

    return (
        <BrandKit
            userId={viewer!.id}
            fallbackInitial={viewer!.initials}
            profile={profile}
            kits={kits}
            styleUsed={used}
            allowance={ALLOWANCE.style}
            resetsOn={resetsOn}
            pro={pro}
        />
    );
}
