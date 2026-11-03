// src/app/layout.tsx — marketing site shell (chipsstory.com).

import type { Metadata, Viewport } from 'next';
import { Outfit } from 'next/font/google';
import './globals.css';

// Self-hosted at build time. Previously each of the four pages injected its own
// <link> to Google Fonts, so a visitor moving between them paid for a
// render-blocking third-party request on every page. Same typeface, no request.
const outfit = Outfit({
    subsets: ['latin'],
    display: 'swap',
    variable: '--font-outfit',
});

export const metadata: Metadata = {
    title: {
        default: 'Chips Story — The poker chip counting API',
        template: '%s — Chips Story',
    },
    description:
        'Send a photo of stacked poker chips, get back the chip count, per-stack breakdown, and total value as structured JSON. Built for casinos, tournament organisers, and streamers.',
};

export const viewport: Viewport = {
    themeColor: '#0B0E0F',
    colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" className={outfit.variable}>
            <body>{children}</body>
        </html>
    );
}
