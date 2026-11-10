'use client';

// src/components/studio/Greeting.tsx
//
// The Studio home's heading: "Studio · Tuesday, Nov 10" over "Good evening,
// Felix". The time of day is the viewer's, which the server (in UTC) can't
// know, so it renders a neutral "Welcome back" and the browser fills in its
// own clock once it hydrates.

import { useSyncExternalStore } from 'react';

const everyMinute = (onChange: () => void) => {
    const t = setInterval(onChange, 60_000);
    return () => clearInterval(t);
};

function localStamp(): string {
    const d = new Date();
    const h = d.getHours();
    const part = h >= 4 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening';
    return `${part}|${d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}`;
}

export function Greeting({ firstName, firstRun, line }: { firstName: string; firstRun: boolean; line: string }) {
    const stamp = useSyncExternalStore(everyMinute, localStamp, () => null);
    const [hello, day] = stamp ? stamp.split('|') : ['Welcome back', null];
    return (
        <header className="page-head">
            <div className="titles">
                <span className="overline">{firstRun ? 'Studio · Welcome' : day ? `Studio · ${day}` : 'Studio'}</span>
                <h1 className="h-display">{firstRun ? 'Let’s make your first reel' : `${hello}, ${firstName}`}</h1>
                <p className="body-l">{line}</p>
            </div>
        </header>
    );
}
