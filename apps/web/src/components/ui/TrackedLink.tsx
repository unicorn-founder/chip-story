'use client';

// src/components/ui/TrackedLink.tsx
//
// A link that sends a studio event (lib/analytics.ts) when clicked, so the
// server components around it can stay server components.

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { track, type AnalyticsEvent, type AnalyticsEvents } from '@/lib/analytics';

type Props<E extends AnalyticsEvent> = ComponentProps<typeof Link> & { event: E; data: AnalyticsEvents[E] };

export function TrackedLink<E extends AnalyticsEvent>({ event, data, onClick, ...props }: Props<E>) {
    return (
        <Link
            {...props}
            onClick={(e) => {
                track(event, data);
                onClick?.(e);
            }}
        />
    );
}
