'use client';

// src/components/editor/player.ts
//
// The editor's playhead: one clock the stage, the fullscreen Preview, the
// timeline and the time readout all follow. While the clip plays the clock is
// the hidden <video>'s own time (so picture and sound stay together); past the
// clip, through the end card, and when there is no clip at all (demo mode), it
// runs on performance.now().
//
// It lives outside React state on purpose: the playhead moves every frame, and
// re-rendering the whole editor sixty times a second would be the slow part.
// Components that show the time subscribe with useTime(); canvases redraw from
// subscribe() without rendering at all.

import { useSyncExternalStore } from 'react';

export class Player {
    t = 0;
    playing = false;
    clip = 20;
    total = 23;
    private video: HTMLVideoElement | null = null;
    private listeners = new Set<() => void>();
    private raf = 0;
    private mode: 'video' | 'clock' = 'clock';
    private clockStart = 0;
    private clockBase = 0;

    subscribe = (fn: () => void) => {
        this.listeners.add(fn);
        return () => { this.listeners.delete(fn); };
    };

    getTime = () => this.t;
    getPlaying = () => this.playing;

    /** Tells every subscriber to look again: the time moved, or the video has a new frame. */
    emit = () => {
        for (const fn of this.listeners) fn();
    };

    attach(video: HTMLVideoElement | null) {
        this.video = video;
    }

    /** The video, when it has a frame to draw. */
    frame(): HTMLVideoElement | null {
        const v = this.video;
        return v && v.readyState >= 2 && v.videoWidth > 0 ? v : null;
    }

    /** Puts a video that has just loaded where the playhead already is. */
    sync() {
        const v = this.usable();
        if (v && !this.playing && Math.abs(v.currentTime - Math.min(this.t, this.clip - 0.05)) > 0.1) v.currentTime = Math.max(0, Math.min(this.t, this.clip - 0.05));
        this.emit();
    }

    setLengths(clip: number, total: number) {
        this.clip = clip;
        this.total = total;
        if (this.t > total) this.seek(total);
    }

    private usable(): HTMLVideoElement | null {
        const v = this.video;
        return v && v.readyState >= 1 && !v.error ? v : null;
    }

    seek(t: number) {
        this.t = Math.max(0, Math.min(this.total, t));
        const v = this.usable();
        // Into the end card the video holds its last frame, for the layouts that blur it.
        if (v) v.currentTime = this.t < this.clip ? this.t : Math.max(0, this.clip - 0.05);
        if (this.playing) this.segment();
        this.emit();
    }

    play() {
        if (this.playing) return;
        if (this.t >= this.total - 0.02) this.t = 0;
        this.playing = true;
        this.segment();
        cancelAnimationFrame(this.raf);
        this.raf = requestAnimationFrame(this.tick);
        this.emit();
    }

    pause() {
        if (!this.playing) return;
        this.playing = false;
        cancelAnimationFrame(this.raf);
        this.video?.pause();
        this.emit();
    }

    toggle() {
        if (this.playing) this.pause(); else this.play();
    }

    destroy() {
        cancelAnimationFrame(this.raf);
        this.playing = false;
        this.listeners.clear();
    }

    /** Starts the stretch the playhead is in: the clip on the video, or the clock. */
    private segment() {
        const v = this.usable();
        if (v && this.t < this.clip - 0.02) {
            this.mode = 'video';
            if (Math.abs(v.currentTime - this.t) > 0.05) v.currentTime = this.t;
            v.play().catch(() => {
                // No sound allowed yet, or the clip can't play: run on the clock.
                this.mode = 'clock';
                this.clockStart = performance.now();
                this.clockBase = this.t;
            });
        } else {
            v?.pause();
            this.mode = 'clock';
            this.clockStart = performance.now();
            this.clockBase = this.t;
        }
    }

    private tick = () => {
        if (!this.playing) return;
        if (this.mode === 'video' && this.video) {
            const v = this.video;
            this.t = v.currentTime;
            if (v.ended || this.t >= this.clip - 0.02) {
                v.pause();
                this.t = this.clip;
                this.mode = 'clock';
                this.clockStart = performance.now();
                this.clockBase = this.clip;
            }
        } else {
            this.t = this.clockBase + (performance.now() - this.clockStart) / 1000;
            if (this.t >= this.total) {
                this.t = this.total;
                this.emit();
                this.pause();
                return;
            }
        }
        this.emit();
        this.raf = requestAnimationFrame(this.tick);
    };
}

/** The playhead's time, re-rendering the caller as it moves. */
export function useTime(player: Player): number {
    return useSyncExternalStore(player.subscribe, player.getTime, () => 0);
}

export function usePlaying(player: Player): boolean {
    return useSyncExternalStore(player.subscribe, player.getPlaying, () => false);
}
