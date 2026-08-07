// src/app/layout.tsx
//
// Root layout for the portal app (portal.chipsstory.com). Auth redirects happen
// in src/proxy.ts — which, unlike a Server Component, can write the refreshed
// session cookies. This layout only decides what the chrome looks like.

import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { getPortalUser } from '@/lib/supabase-portal';
import { getCurrentOrg } from './data';
import { PortalNav } from './PortalNav';
import { COLORS, FONT_STACK } from './theme';
import './globals.css';

export const metadata: Metadata = {
    title: {
        default: 'Chips Story API Portal',
        template: '%s — Chips Story API',
    },
    description: 'API keys, usage and documentation for the Chips Story chip counting API.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
    const user = await getPortalUser();
    // Only signed-in users have an org; /docs renders for anonymous visitors.
    const org = user ? await getCurrentOrg() : null;

    return (
        <html lang="en">
            <head>
                <link rel="preconnect" href="https://fonts.googleapis.com" />
                <link
                    href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800;900&display=swap"
                    rel="stylesheet"
                />
            </head>
            <body
                style={{
                    background: COLORS.bg,
                    color: COLORS.white,
                    minHeight: '100vh',
                    margin: 0,
                    fontFamily: FONT_STACK,
                    WebkitFontSmoothing: 'antialiased',
                }}
            >
                {user && <PortalNav orgName={org?.name ?? null} email={user.email ?? null} />}
                <main style={{ maxWidth: 1080, margin: '0 auto', padding: '36px 24px 80px' }}>
                    {children}
                </main>
            </body>
        </html>
    );
}
