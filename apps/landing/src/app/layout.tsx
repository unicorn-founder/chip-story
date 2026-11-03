// src/app/layout.tsx — marketing site shell (chipsstory.com).

import type { Metadata, Viewport } from 'next';
import { Geist_Mono, Schibsted_Grotesk } from 'next/font/google';
import Script from 'next/script';
import './globals.css';

// Schibsted Grotesk for headings and text, Geist Mono for code and the numbers
// in the product mockups. Self-hosted at build time, so no page pays for a
// render-blocking Google Fonts request.
const sans = Schibsted_Grotesk({ subsets: ['latin'], display: 'swap', variable: '--font-sans' });
const mono = Geist_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-mono' });

export const metadata: Metadata = {
    title: {
        default: 'Poker Creator — The creator studio for poker',
        template: '%s — Poker Creator',
    },
    description:
        'Capture an all-in on your phone and turn it into a Reel with a hook, hand graphics and the full runout. Count your stack from one photo and show the climb. The creator studio for poker players.',
};

export const viewport: Viewport = {
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: '#FAFAFA' },
        { media: '(prefers-color-scheme: dark)', color: '#0A0A0A' },
    ],
    colorScheme: 'dark light',
};

// Applies a theme chosen with the nav toggle before first paint, so a visitor
// who picked light on a dark system (or the reverse) never sees a flash.
const THEME_SCRIPT = `try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
            <body>
                <Script id="theme" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
                {children}
            </body>
        </html>
    );
}
