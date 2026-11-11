'use client';

// src/components/editor/history.ts
//
// Undo and redo for the editor: the reel (doc and read together) as a list of
// states. A drag on the stage or the timeline is one gesture — begin() when it
// starts, end() when it lets go — so it undoes in one step however many moves
// it made.

import { useCallback, useEffect, useRef, useState } from 'react';

interface Stacks<T> { past: T[]; present: T; future: T[] }

export interface History<T> {
    present: T;
    /** A new state; inside a gesture it replaces the present without adding a step. */
    set: (next: T | ((p: T) => T)) => void;
    /**
     * Changes the present without a step of its own: what follows from it (the
     * auto sounds laid out again, the clip's loudness measured). Undo goes back
     * past it with the edit it followed.
     */
    amend: (fn: (p: T) => T) => void;
    begin: () => void;
    end: () => void;
    undo: () => void;
    redo: () => void;
    /** Starts over from `value`, forgetting every step (a new read landed). */
    reset: (value: T) => void;
    canUndo: boolean;
    canRedo: boolean;
}

const LIMIT = 100;

export function useHistory<T>(initial: T): History<T> {
    const [s, setS] = useState<Stacks<T>>(() => ({ past: [], present: initial, future: [] }));
    const present = useRef(initial);
    const gesture = useRef<{ before: T } | null>(null);

    useEffect(() => { present.current = s.present; }, [s.present]);

    const set = useCallback((next: T | ((p: T) => T)) => {
        const transient = gesture.current !== null;
        setS((h) => {
            const value = typeof next === 'function' ? (next as (p: T) => T)(h.present) : next;
            if (Object.is(value, h.present)) return h;
            return transient ? { ...h, present: value } : { past: [...h.past.slice(-LIMIT + 1), h.present], present: value, future: [] };
        });
    }, []);

    const amend = useCallback((fn: (p: T) => T) => {
        setS((h) => {
            const value = fn(h.present);
            return Object.is(value, h.present) ? h : { ...h, present: value };
        });
    }, []);

    const begin = useCallback(() => {
        // A gesture already under way (a key held on a slider) keeps where it started.
        if (gesture.current) return;
        gesture.current = { before: present.current };
    }, []);

    const end = useCallback(() => {
        const g = gesture.current;
        gesture.current = null;
        if (!g) return;
        setS((h) => (Object.is(g.before, h.present) ? h : { past: [...h.past.slice(-LIMIT + 1), g.before], present: h.present, future: [] }));
    }, []);

    const undo = useCallback(() => {
        setS((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h));
    }, []);

    const redo = useCallback(() => {
        setS((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h));
    }, []);

    const reset = useCallback((value: T) => {
        gesture.current = null;
        setS({ past: [], present: value, future: [] });
    }, []);

    return { present: s.present, set, amend, begin, end, undo, redo, reset, canUndo: s.past.length > 0, canRedo: s.future.length > 0 };
}
