'use client';

// src/components/endcard/audio.ts
//
// What the end card sounds like while it plays in the editor: everything
// cardAudio(design) lists (lib/reel/end-card.ts: the music bed, which may
// start before the card when it runs under the clip, and each sound) decoded
// once with Web Audio and scheduled against the clock (clock.ts) — from the
// playhead on play and seek, from the top on each loop, silent on pause. The
// export mixes the same list.
//
// usePreview() is the one-off "hear it first" player for the Music & sounds
// panel's rows and chips: one sound at a time, stopped when the card plays.

import { useCallback, useEffect, useRef, useState } from 'react';
import { cardAudio, type EndCardDesign } from '@/lib/reel/end-card';
import type { CardClock } from './clock';

type Item = ReturnType<typeof cardAudio>[number];

export class CardSound {
    private ctx: AudioContext | null = null;
    private buffers = new Map<string, Promise<AudioBuffer | null>>();
    private nodes: AudioBufferSourceNode[] = [];
    private run = 0;
    private items: Item[] = [];

    constructor(private clock: CardClock) {}

    /** Starts following the clock; the returned function stops. */
    attach(): () => void {
        return this.clock.onTransport((ev) => {
            if (ev === 'pause') this.stop();
            else if (this.clock.playing) void this.start();
        });
    }

    /** The card's sound changed: decode what's new, and while it plays, hear the change at once. */
    setDesign(d: EndCardDesign) {
        const next = cardAudio(d);
        const changed = JSON.stringify(next) !== JSON.stringify(this.items);
        this.items = next;
        for (const it of next) void this.buffer(it.src);
        if (changed && this.clock.playing) void this.start();
    }

    private context(): AudioContext | null {
        if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
        if (!this.ctx) this.ctx = new AudioContext();
        return this.ctx;
    }

    private buffer(src: string): Promise<AudioBuffer | null> {
        let p = this.buffers.get(src);
        if (!p) {
            const ctx = this.context();
            p = ctx
                ? fetch(src)
                    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
                    .then((b) => (ctx.state === 'closed' ? null : ctx.decodeAudioData(b)))
                    .catch((e) => {
                        // A failure isn't kept, so the next play tries again; one from a closed context (unmounted) isn't news.
                        if (this.buffers.get(src) === p) this.buffers.delete(src);
                        if (ctx.state !== 'closed') console.warn('[end card] sound did not load', src, e);
                        return null;
                    })
                : Promise.resolve(null);
            this.buffers.set(src, p);
        }
        return p;
    }

    private async start() {
        this.stop();
        const run = ++this.run;
        const ctx = this.context();
        if (!ctx) return;
        await ctx.resume().catch(() => undefined);
        for (const it of this.items) {
            const buf = await this.buffer(it.src);
            if (run !== this.run || !this.clock.playing || !buf) continue;
            // Read the time per item: decoding may have taken a moment.
            const t = this.clock.t;
            const until = Math.min(it.until, this.clock.duration);
            if (t >= until) continue;
            const offset = t - it.at;
            const from = Math.max(0, offset);
            if (from >= buf.duration) continue;
            const now = ctx.currentTime;
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(it.volume, now);
            if (it.fadeOut) {
                const fadeFrom = until - it.fadeOut - t;
                gain.gain.setValueAtTime(it.volume, now + Math.max(0, fadeFrom));
                gain.gain.linearRampToValueAtTime(0, now + (until - t));
            }
            src.connect(gain).connect(ctx.destination);
            src.start(offset < 0 ? now - offset : now, from);
            src.stop(now + (until - t));
            this.nodes.push(src);
        }
    }

    stop() {
        this.run++;
        for (const n of this.nodes) { try { n.stop(); } catch { /* already stopped */ } }
        this.nodes = [];
    }

    destroy() {
        this.stop();
        void this.ctx?.close().catch(() => undefined);
        this.ctx = null;
        this.buffers.clear();
    }
}

/** One sound heard on its own; `playing` is its key while it plays. */
export function usePreview() {
    const audio = useRef<HTMLAudioElement | null>(null);
    const [playing, setPlaying] = useState<string | null>(null);

    const stop = useCallback(() => {
        audio.current?.pause();
        setPlaying(null);
    }, []);

    const toggle = useCallback((key: string, src: string, restart = false) => {
        if (!audio.current) {
            audio.current = new Audio();
            audio.current.addEventListener('ended', () => setPlaying(null));
        }
        const a = audio.current;
        if (playing === key && !restart) { a.pause(); setPlaying(null); return; }
        a.src = src;
        a.currentTime = 0;
        void a.play().then(() => setPlaying(key)).catch(() => setPlaying(null));
    }, [playing]);

    useEffect(() => () => { audio.current?.pause(); }, []);

    return { playing, toggle, stop };
}
