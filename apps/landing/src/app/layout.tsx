// src/app/layout.tsx — marketing site shell (chipsstory.com).

import { Analytics } from '@vercel/analytics/next';
import type { Metadata, Viewport } from 'next';
import { Geist_Mono, Schibsted_Grotesk } from 'next/font/google';
import Script from 'next/script';
import './globals.css';

// Schibsted Grotesk for headings and text, Geist Mono for code and the numbers
// in the product mockups. Self-hosted at build time, so no page pays for a
// render-blocking Google Fonts request.
const sans = Schibsted_Grotesk({ subsets: ['latin'], display: 'swap', variable: '--font-sans' });
const mono = Geist_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-mono' });

// The share card (opengraph-image.jpg, twitter-image.jpg in this folder) is a
// 1200×630 render of the light brand with a frame from the sample hand reel.
// WhatsApp, iMessage and Slack need an absolute og:image URL, hence metadataBase.
export const metadata: Metadata = {
    metadataBase: new URL('https://chipsstory.com'),
    title: {
        default: 'PokerCreator.ai — The creator studio for poker',
        template: '%s — PokerCreator.ai',
    },
    description:
        'Capture an all-in on your phone and turn it into a Reel with a hook, hand graphics and the full runout. Count your stack from one photo and show the climb. The creator studio for poker players.',
    openGraph: {
        type: 'website',
        siteName: 'PokerCreator.ai',
        title: 'PokerCreator.ai — Every hand, ready to post',
        description: 'The creator studio for every poker player. Film the all-in, post the Reel. No editing skills needed.',
    },
    twitter: {
        card: 'summary_large_image',
        title: 'PokerCreator.ai — Every hand, ready to post',
        description: 'The creator studio for every poker player. Film the all-in, post the Reel. No editing skills needed.',
    },
};

export const viewport: Viewport = {
    themeColor: '#FAFAFA',
    colorScheme: 'light',
};

// Applies dark mode, if it was chosen with the nav toggle, before first paint,
// so a returning visitor never sees a flash of the light default.
const THEME_SCRIPT = `try{if(localStorage.getItem('theme')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
            <body>
                <Script id="theme" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
                {children}
                {/* Vercel Web Analytics: visitors and page views, no cookies. Only
                    reports from Vercel deployments; a no-op in dev. */}
                <Analytics />
            </body>
        </html>
    );
}
