// lib/foreground.ts
//
// Waiting for the app to be in front again. Work the phone does itself during
// an export (view-shot captures, ffmpeg, downloads) can't run while iOS has the
// app in the background: a capture there may come back blank, and iOS takes the
// hardware video encoder away. Awaiting this before each step pauses the export
// while the user is away and picks it up where it was when they're back;
// timesAway tells a step whether the app left while it ran, so it can go again.

import { AppState } from 'react-native';

/** Resolves at once in front, else as soon as the app comes back to the front. */
export function whenActive(): Promise<void> {
    if (AppState.currentState === 'active') return Promise.resolve();
    return new Promise((resolve) => {
        const sub = AppState.addEventListener('change', (s) => {
            if (s !== 'active') return;
            sub.remove();
            resolve();
        });
    });
}

let away = 0;
AppState.addEventListener('change', (s) => {
    if (s === 'background') away++;
});

/** How often the app has gone to the background: read before and after a step, whether it did meanwhile. */
export const timesAway = () => away;
