// src/lib/use-in-app-browser.ts
//
// lib/in-app-browser.ts for client components that only learn it in the
// browser (the signed-out dialog, Settings). The server render and the first
// client render say null, so hydration matches; then it's the real answer.

import { useSyncExternalStore } from 'react';
import { inAppBrowser, type InAppBrowser } from './in-app-browser';

const noop = () => () => {};

export function useInAppBrowser(): InAppBrowser | null {
    return useSyncExternalStore(noop, () => inAppBrowser(navigator.userAgent), () => null);
}
