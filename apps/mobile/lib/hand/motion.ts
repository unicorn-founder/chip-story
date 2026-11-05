// lib/hand/motion.ts
//
// How a reel's equity percentages animate when they appear or change: count up
// to the new value with a small pop (the default), roll like an odometer, pop
// in, cross-fade, or not at all. A preference, kept on the phone: every reel
// uses it — the preview and the export — until the creator picks another one
// in the editor's Style → Overlay. The timing lives in lib/hand/timeline.ts
// (animatedState); components/hand/reel-overlay.tsx draws each kind.

import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type EquityAnim = 'count' | 'roll' | 'pop' | 'fade' | 'none';

export const EQUITY_ANIMS: { id: EquityAnim; label: string }[] = [
    { id: 'count', label: 'Count' },
    { id: 'roll', label: 'Roll' },
    { id: 'pop', label: 'Pop' },
    { id: 'fade', label: 'Fade' },
    { id: 'none', label: 'None' },
];

export const DEFAULT_EQUITY_ANIM: EquityAnim = 'count';

const KEY = 'reel_equity_anim_v1';
let current: EquityAnim = DEFAULT_EQUITY_ANIM;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

void AsyncStorage.getItem(KEY).then((v) => {
    if (v && EQUITY_ANIMS.some((a) => a.id === v)) { current = v as EquityAnim; emit(); }
}).catch(() => {});

export function getEquityAnim(): EquityAnim {
    return current;
}

export function setEquityAnim(next: EquityAnim) {
    current = next;
    void AsyncStorage.setItem(KEY, next).catch(() => {});
    emit();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => current;

export function useEquityAnim(): EquityAnim {
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}
