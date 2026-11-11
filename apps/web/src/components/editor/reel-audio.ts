'use client';

// src/components/editor/reel-audio.ts
//
// What the reel sounds like while it plays in the editor: its audio layers
// (the auto sounds the Sounds level keeps, lib/reel/autosound.ts presentSounds,
// and the ones the creator added), decoded once with Web Audio and scheduled
// against the editor's playhead (player.ts) — from wherever it is on play and
// on a seek while playing, silent on pause. The clip's own sound plays from
// the <video> itself, at the reel's clip volume. The export mixes the same
// layers (apps/backend app/lib/reel-export.ts), plus ducking and loudness the
// preview leaves out.
//
// The Player has no transport events, only "look again" (subscribe): this
// watches it for play, pause and a playhead that jumped. Starting waits for the
// playhead to move, so a clip that takes a moment to start doesn't leave the
// sounds running ahead of it.
//
// previewSound() is the one-off "hear it" for a row in a sound list: one at a
// time, on the same decoded buffers.

import { useEffect, useRef } from 'react';
import { presentSounds } from '@/lib/reel/autosound';
import type { ReelDoc, ReelLayer } from '@/lib/reel/types';
import type { Player } from './player';

/** How far the playhead may drift from the sounds' clock before they start again from it, seconds. */
const DRIFT = 0.3;
/** How long a play waits for the playhead to move before starting the sounds anyway, ms. */
const START_WAIT = 400;

/** A layer's sound; `auto` ones may run on into the end card, the creator's stop with the clip. */
interface Item { src: string; from: number; until: number; offset: number; volume: number; auto: boolean }

// ── Shared context and buffers ────────────────────────────────────────

let shared: AudioContext | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();

/** One AudioContext for the page's reel sounds and previews; made in the first click that plays. */
function context(): AudioContext | null {
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
    if (!shared || shared.state === 'closed') shared = new AudioContext();
    return shared;
}

/** A sound file decoded, cached by src; a failure isn't kept, so the next play tries again. */
function bufferOf(src: string): Promise<AudioBuffer | null> {
    let p = buffers.get(src);
    if (!p) {
        const ctx = context();
        p = ctx
            ? fetch(src)
                .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
                .then((b) => ctx.decodeAudioData(b))
                .catch((e: unknown) => {
                    if (buffers.get(src) === p) buffers.delete(src);
                    console.warn('[reel] sound did not load', src, e);
                    return null;
                })
            : Promise.resolve(null);
        buffers.set(src, p);
    }
    return p;
}

// ── The reel's sounds ─────────────────────────────────────────────────

export class ReelAudio {
    private items: Item[] = [];
    private key = '';
    private nodes: AudioBufferSourceNode[] = [];
    private run = 0;
    private wasPlaying = false;
    /** Waiting for the playhead to move before starting: where it was and since when. */
    private pending: { t: number; since: number } | null = null;
    /** The playhead and the context's clock when the sounds last started: where the playhead should be now. */
    private anchor: { t: number; at: number } | null = null;
    private unsubscribe: (() => void) | null = null;

    constructor(private player: Player) {}

    /** Starts following the player; the returned function stops. */
    attach(): () => void {
        this.unsubscribe?.();
        this.unsubscribe = this.player.subscribe(this.onChange);
        return () => { this.unsubscribe?.(); this.unsubscribe = null; this.stop(); };
    }

    /**
     * The layers to play: their audio layers with the auto sounds the level
     * leaves out taken away. While playing, a change is heard at once.
     */
    setLayers(layers: ReelLayer[], level: number) {
        const next = presentSounds(layers, level).flatMap((l): Item[] => (l.kind === 'audio' && l.sound?.src && l.until > l.from
            ? [{ src: l.sound.src, from: l.from, until: l.until, offset: Math.max(0, l.sound.offset), volume: Math.max(0, l.sound.volume), auto: !!l.sound.auto }]
            : []));
        const key = JSON.stringify(next);
        if (key === this.key) return;
        this.key = key;
        this.items = next;
        // Decoded ahead, so play starts on time; without a context yet (no click so far) on the first play.
        if (shared) for (const it of next) void bufferOf(it.src);
        if (this.player.playing && this.anchor) this.start(this.player.t);
    }

    private onChange = () => {
        const p = this.player;
        if (p.playing !== this.wasPlaying) {
            this.wasPlaying = p.playing;
            if (!p.playing) { this.stop(); return; }
            // In the click that pressed play (Player.play emits at once): the context may start here.
            const ctx = context();
            void ctx?.resume().catch(() => undefined);
            for (const it of this.items) void bufferOf(it.src);
            this.wait();
            return;
        }
        if (!p.playing) return;
        const ctx = shared;
        if (this.pending) {
            if (Math.abs(p.t - this.pending.t) > 1e-3 || performance.now() - this.pending.since > START_WAIT) this.start(p.t);
            return;
        }
        // A seek while playing, or the clip stalled: start again from the playhead once it moves.
        if (ctx && this.anchor && Math.abs(p.t - (this.anchor.t + ctx.currentTime - this.anchor.at)) > DRIFT) this.wait();
    };

    private wait() {
        this.stop();
        this.pending = { t: this.player.t, since: performance.now() };
    }

    private start(t: number) {
        this.stop();
        const ctx = context();
        if (!ctx) return;
        const run = this.run;
        this.anchor = { t, at: ctx.currentTime };
        for (const it of this.items) {
            const end = Math.min(it.auto ? it.until : Math.min(it.until, this.player.clip), this.player.total);
            if (t >= end) continue;
            void bufferOf(it.src).then((buf) => {
                if (!buf || run !== this.run || !this.player.playing || !this.anchor) return;
                // Where the playhead is now: decoding may have taken a moment.
                const now = ctx.currentTime;
                const at = this.anchor.t + (now - this.anchor.at);
                const until = end;
                if (at >= until) return;
                const into = at - it.from;
                const from = it.offset + Math.max(0, into);
                if (from >= buf.duration) return;
                const node = ctx.createBufferSource();
                node.buffer = buf;
                const gain = ctx.createGain();
                gain.gain.value = it.volume;
                node.connect(gain).connect(ctx.destination);
                node.start(into < 0 ? now - into : now, from);
                node.stop(now + (until - at));
                node.onended = () => { gain.disconnect(); this.nodes = this.nodes.filter((n) => n !== node); };
                this.nodes.push(node);
            });
        }
    }

    stop() {
        this.run++;
        this.pending = null;
        this.anchor = null;
        for (const n of this.nodes) { try { n.stop(); } catch { /* never started */ } }
        this.nodes = [];
    }

    destroy() {
        this.unsubscribe?.();
        this.unsubscribe = null;
        this.stop();
    }
}

/** The clip's own sound at the reel's clip volume (0 muted … 1 as filmed). */
export function applyClipVolume(video: HTMLVideoElement | null, clipVolume: number | undefined) {
    if (!video) return;
    const v = Math.max(0, Math.min(1, clipVolume ?? 1));
    video.volume = v;
    video.muted = v === 0;
}

/**
 * The reel's sound in the editor, in step with `player`: its audio layers at
 * the Sounds `level` (soundLevelOf), and the clip <video> at doc.clipVolume.
 * Call once in the editor, with the same Player the stage follows.
 */
export function useReelAudio(player: Player, doc: Pick<ReelDoc, 'layers' | 'clipVolume'>, level: number, video: HTMLVideoElement | null): void {
    const audio = useRef<ReelAudio | null>(null);

    useEffect(() => {
        const a = new ReelAudio(player);
        audio.current = a;
        const detach = a.attach();
        return () => { detach(); a.destroy(); if (audio.current === a) audio.current = null; };
    }, [player]);

    const { layers, clipVolume } = doc;
    useEffect(() => { audio.current?.setLayers(layers, level); }, [player, layers, level]);
    useEffect(() => { applyClipVolume(video, clipVolume); }, [video, clipVolume]);
}

// ── Hearing one sound ─────────────────────────────────────────────────

let previewing: { node: AudioBufferSourceNode | null; end: () => void } | null = null;
let previewRun = 0;

/** Stops the sound previewSound is playing (or still loading), if any. */
export function stopPreview() {
    previewRun++;
    const p = previewing;
    previewing = null;
    if (!p) return;
    if (p.node) { try { p.node.stop(); } catch { /* never started */ } }
    p.end();
}

/**
 * Plays one sound on its own (a row in a sound list), stopping the one before.
 * Call it from the click. `onEnd` runs once, when it finishes, is stopped or
 * won't load; the returned function stops it.
 */
export function previewSound(src: string, o: { volume?: number; offset?: number; length?: number; onEnd?: () => void } = {}): () => void {
    stopPreview();
    const run = previewRun;
    let ended = false;
    const end = () => { if (!ended) { ended = true; o.onEnd?.(); } };
    const ctx = context();
    if (!ctx) { end(); return () => {}; }
    const me: NonNullable<typeof previewing> = { node: null, end };
    previewing = me;
    void ctx.resume().catch(() => undefined);
    void bufferOf(src).then((buf) => {
        if (run !== previewRun) return;
        if (!buf) { previewing = null; end(); return; }
        const node = ctx.createBufferSource();
        node.buffer = buf;
        const gain = ctx.createGain();
        gain.gain.value = o.volume ?? 1;
        node.connect(gain).connect(ctx.destination);
        const offset = Math.max(0, Math.min(buf.duration, o.offset ?? 0));
        if (o.length && o.length > 0) node.start(0, offset, o.length); else node.start(0, offset);
        node.onended = () => {
            gain.disconnect();
            if (previewing === me) previewing = null;
            end();
        };
        me.node = node;
    });
    return () => { if (previewing === me) stopPreview(); };
}
