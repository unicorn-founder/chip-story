// src/app/layout.tsx
//
// Root layout. Auth redirects happen in src/proxy.ts — which, unlike a Server
// Component, can write the refreshed session cookies. This decides chrome only.

import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { Outfit } from 'next/font/google';
import { getPortalUser } from '@/lib/supabase-portal';
import { getCurrentOrg } from './data';
import { Sidebar } from './Sidebar';
import './globals.css';

// Self-hosted by Next at build time: no render-blocking request to Google, no
// layout shift, no third-party connection from a page that handles credentials.
const outfit = Outfit({
    subsets: ['latin'],
    display: 'swap',
    variable: '--font-outfit',
});

export const metadata: Metadata = {
    title: {
        default: 'Chips Story API Portal',
        template: '%s — Chips Story API',
    },
    description: 'API keys, usage and documentation for the Chips Story chip counting API.',
};

export const viewport: Viewport = {
    // One entry per scheme so the browser chrome matches the page in both.
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: '#fbfbfa' },
        { media: '(prefers-color-scheme: dark)', color: '#0a0c0d' },
    ],
    colorScheme: 'light dark',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
    const user = await getPortalUser();
    // Only signed-in users have an org; /docs renders for anonymous visitors.
    const org = user ? await getCurrentOrg() : null;

    return (
        <html lang="en" className={outfit.variable}>
            <body>
                {/* One shell, signed in or out. The sidebar's contents change;
                    its position does not, so signing up rearranges the nav
                    rather than relocating it. */}
                <div className="shell shell--app">
                    <Sidebar
                        signedIn={!!user}
                        orgName={org?.name ?? null}
                        email={user?.email ?? null}
                    />
                    <main className="main">
                        <div className="container container--app">{children}</div>
                    </main>
                </div>
            </body>
        </html>
    );
}
