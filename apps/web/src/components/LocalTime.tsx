'use client';

// src/components/LocalTime.tsx
//
// A timestamp in the viewer's own time zone. Pages render on the server, which
// runs in UTC on Vercel, so a stack logged at 21:40 in Las Vegas would read
// 05:40 there. The server renders its guess and the browser corrects it on
// hydration; suppressHydrationWarning is for exactly that one text node.

const FORMATS = {
    time: { hour: 'numeric', minute: '2-digit' },
    date: { month: 'short', day: 'numeric' },
    dateTime: { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

export function LocalTime({ iso, format = 'time' }: { iso: string; format?: keyof typeof FORMATS }) {
    return (
        <time dateTime={iso} suppressHydrationWarning>
            {new Date(iso).toLocaleString('en-US', FORMATS[format])}
        </time>
    );
}
