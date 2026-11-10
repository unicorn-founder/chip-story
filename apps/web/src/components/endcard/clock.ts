'use client';

// src/components/endcard/clock.ts
//
// The end card editor's playhead: the card's own clock, ticked every frame
// with requestAnimationFrame and looping while it plays, as the card is short
// and you watch it go round. The stage, the timeline's playhead, the time
// readout, the fullscreen Preview and the sound (audio.ts) all follow it.
//
// Like the reel editor's Player (components/editor/player.ts) it lives
// outside React state, so the editor doesn't re-render sixty times a second:
// canvases redraw from subscribe(), readouts use useClockTime(). Play, pause,
// seek and each loop are also announced to onTransport(), which is where the
// sound starts and stops.

import { useSyncExternalStore } from 'react';

export type Transport = 'play' | 'pause' | 'seek' | 'loop';

export class CardClock {
    t = 0;
    playing = false;
    duration = 3;
    private listeners = new Set<() => void>();
    private transports = new Set<(ev: Transport) => void>();
    private raf = 0;
    private start = 0;
    private base = 0;

    constructor(t = 0, duration = 3) {
        this.t = t;
        this.duration = duration;
    }

    subscribe = (fn: () => void) => {
        this.listeners.add(fn);
        return () => { this.listeners.delete(fn); };
    };

    onTransport(fn: (ev: Transport) => void) {
        this.transports.add(fn);
        return () => { this.transports.delete(fn); };
    }

    getTime = () => this.t;
    getPlaying = () => this.playing;

    private emit() {
        for (const fn of this.listeners) fn();
    }

    private announce(ev: Transport) {
        for (const fn of this.transports) fn(ev);
    }

    setDuration(d: number) {
        if (d === this.duration) return;
        this.duration = d;
        if (this.t > d) this.seek(d);
        else this.emit();
    }

    seek(t: number) {
        this.t = Math.max(0, Math.min(this.duration, t));
        if (this.playing) { this.base = this.t; this.start = performance.now(); }
        this.emit();
        this.announce('seek');
    }

    play() {
        if (this.playing) return;
        if (this.t >= this.duration - 0.02) this.t = 0;
        this.playing = true;
        this.base = this.t;
        this.start = performance.now();
        cancelAnimationFrame(this.raf);
        this.raf = requestAnimationFrame(this.tick);
        this.emit();
        this.announce('play');
    }

    pause() {
        if (!this.playing) return;
        this.playing = false;
        cancelAnimationFrame(this.raf);
        this.emit();
        this.announce('pause');
    }

    toggle() {
        if (this.playing) this.pause(); else this.play();
    }

    destroy() {
        cancelAnimationFrame(this.raf);
        this.playing = false;
        this.listeners.clear();
        this.transports.clear();
    }

    private tick = () => {
        if (!this.playing) return;
        const t = this.base + (performance.now() - this.start) / 1000;
        if (t >= this.duration) {
            // Round again from the top.
            this.t = 0;
            this.base = 0;
            this.start = performance.now();
            this.emit();
            this.announce('loop');
        } else {
            this.t = t;
            this.emit();
        }
        this.raf = requestAnimationFrame(this.tick);
    };
}

/** The playhead's time, re-rendering the caller as it moves. */
export function useClockTime(clock: CardClock): number {
    return useSyncExternalStore(clock.subscribe, clock.getTime, () => clock.t);
}

export function useClockPlaying(clock: CardClock): boolean {
    return useSyncExternalStore(clock.subscribe, clock.getPlaying, () => false);
}
