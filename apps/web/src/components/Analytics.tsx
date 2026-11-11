'use client';

// src/components/Analytics.tsx
//
// Vercel Web Analytics page views for the studio, with every URL cleaned
// before it leaves the browser (lib/analytics.ts cleanUrl): no query strings,
// no reel or event ids. A client component because beforeSend is a function.

import { Analytics as VercelAnalytics } from '@vercel/analytics/next';
import { cleanUrl } from '@/lib/analytics';

export function Analytics() {
    return <VercelAnalytics beforeSend={(e) => ({ ...e, url: cleanUrl(e.url) })} />;
}
