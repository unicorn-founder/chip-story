// src/app/(editor)/layout.tsx
//
// The reel editor and Ready to post: full-window pages with no Studio sidebar.
// The same gate as app/(studio)/layout.tsx — signed out → /login (the proxy
// already sends them); Free and Pro both get in — and nothing else: each page
// brings its own top bar, and reads the plan itself (getViewerPro) for the
// Free plan's watermark lock and upgrade prompts.

import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getViewer } from '@/lib/session';

export default async function EditorLayout({ children }: { children: ReactNode }) {
    const viewer = await getViewer();
    if (!viewer) redirect('/login');
    return children;
}
