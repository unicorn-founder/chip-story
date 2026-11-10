// src/app/(editor)/layout.tsx
//
// The reel editor and Ready to post: full-window pages with no Studio sidebar.
// The same gate as app/(studio)/layout.tsx — signed out → /login (the proxy
// already sends them), no Pro → /checkout — and nothing else: each page brings
// its own top bar.

import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getViewer, getViewerPlan } from '@/lib/session';

export default async function EditorLayout({ children }: { children: ReactNode }) {
    const viewer = await getViewer();
    if (!viewer) redirect('/login');
    const plan = (await getViewerPlan())!;
    if (plan.status === 'error') redirect('/checkout?error=check_failed');
    if (plan.status !== 'active') redirect('/checkout');
    return children;
}
