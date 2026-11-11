// src/app/layout.tsx
//
// Root layout: fonts, metadata, toasts, page views (components/Analytics.tsx). Signed-out pages (sign in, sign up,
// checkout) render straight in here; the Studio shell is app/(studio)/layout.tsx
// and the editor's is app/(editor)/layout.tsx.

import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { Geist_Mono, Schibsted_Grotesk } from 'next/font/google';
import { ToastProvider } from '@/components/ui/client';
import { Analytics } from '@/components/Analytics';
import './globals.css';

const sans = Schibsted_Grotesk({ subsets: ['latin'], display: 'swap', variable: '--font-sans' });
const mono = Geist_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-mono' });

export const metadata: Metadata = {
    title: { default: 'PokerCreator.ai', template: '%s · PokerCreator.ai' },
    description: 'The creator studio for every poker player: hand reels, hooks and captions, ready to post.',
};

// viewportFit cover: the shell pads itself with env(safe-area-inset-*) on phones with a notch.
export const viewport: Viewport = { themeColor: '#F5F6FA', colorScheme: 'light', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: ReactNode }) {
    return (
        <html lang="en" className={`${sans.variable} ${mono.variable}`}>
            <body>
                <ToastProvider>{children}</ToastProvider>
                <Analytics />
            </body>
        </html>
    );
}
