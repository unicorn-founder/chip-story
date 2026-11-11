'use client';

// A link that reports a Vercel Web Analytics custom event when clicked, so the
// nav, footer and page can stay server components. Custom events need a Pro
// team, and Pro keeps at most two properties per event.

import { track } from '@vercel/analytics';
import Link from 'next/link';
import type { ComponentProps } from 'react';

type Props = ComponentProps<typeof Link> & { event: string; data?: Record<string, string> };

export function TrackedLink({ event, data, onClick, ...props }: Props) {
    return (
        <Link
            {...props}
            onClick={e => {
                track(event, data);
                onClick?.(e);
            }}
        />
    );
}
