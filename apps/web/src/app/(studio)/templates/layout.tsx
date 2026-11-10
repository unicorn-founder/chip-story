// src/app/(studio)/templates/layout.tsx
//
// The Templates page is behind the `templates` feature flag (lib/flags.ts),
// off for now: with the flag off the route doesn't exist, whatever links to it.

import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { isEnabled } from '@/lib/flags';

export default function TemplatesLayout({ children }: { children: ReactNode }) {
    if (!isEnabled('templates')) notFound();
    return children;
}
