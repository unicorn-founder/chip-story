// lib/replay/player/entry.ts
//
// The reel player that runs inside a WebView (components/replay/reel-player.tsx):
// the web studio's own renderer (lib/replay/web/render.ts, copied from
// apps/web by scripts/sync-replay.mjs) drawing a web-format reel — a table
// replay, its texts, subtitles and end card — on a canvas, frame by frame,
// with its sounds. The app talks to it with window.__pc(message):
//
//   { type: 'load', draft, profile }   the reel to play, and the brand it's drawn in
//   { type: 'seek', t } · { type: 'play' } · { type: 'pause' }
//
// and hears back (ReactNativeWebView.postMessage, JSON):
//
//   { type: 'ready', total, clip }     loaded: the whole length, and where the end card starts
//   { type: 'time', t }                about ten times a second while playing
//   { type: 'ended' }
//   { type: 'error', message }         something in the page went wrong (logged by the app)
//
// Never imported by the app itself: scripts/sync-replay.mjs bundles it with
// esbuild into lib/replay/player-html.ts.

import { clipLength, drawFrame, onImageLoad, reelLength, type RenderProfile } from '../web/render';
import type { ReelDraft, ReelLayer } from '../web/types';

type Msg =
    | { type: 'load'; draft: Pick<ReelDraft, 'doc' | 'read' | 'clipDuration'>; profile: RenderProfile }
    | { type: 'seek'; t: number }
    | { type: 'play' }
    | { type: 'pause' };

declare global {
    interface Window {
        ReactNativeWebView?: { postMessage(s: string): void };
        __pc?: (m: Msg) => void;
    }
}

const post = (m: Record<string, unknown>) => window.ReactNativeWebView?.postMessage(JSON.stringify(m));

/** The web app's /audio files (the built-in sound effects and music beds). */
const WEB = 'https://app.pokercreator.ai';

// Anything that goes wrong in the page is said in the app's log.
window.addEventListener('error', (e) => post({ type: 'error', message: `${e.message} @${e.lineno}:${e.colno}` }));
window.addEventListener('unhandledrejection', (e) => post({ type: 'error', message: String((e as PromiseRejectionEvent).reason) }));

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
let draft: Pick<ReelDraft, 'doc' | 'read' | 'clipDuration'> | null = null;
let profile: RenderProfile | null = null;
let clip = 0;
let total = 0;
let t = 0;
let playing = false;
let startedAt = 0;
let startT = 0;
let lastTime = 0;
let dirty = true;

function fit() {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    dirty = true;
}

function draw() {
    if (!draft || !profile) return;
    drawFrame(ctx as unknown as CanvasRenderingContext2D, { draft: draft as ReelDraft, profile, t, video: null, scale: canvas.width / 1080, duration: clip });
}

// ── Sound ─────────────────────────────────────────────────────────────

interface Voice { el: HTMLAudioElement; timer: ReturnType<typeof setTimeout> | null }
let voices: Voice[] = [];

const srcOf = (src: string) => (src.startsWith('/') ? `${WEB}${src}` : src);

function stopSounds() {
    for (const v of voices) { if (v.timer) clearTimeout(v.timer); v.el.pause(); }
    voices = [];
}

/** Every sound still to come from `t`: the ones already going start part-way in, the rest when they're due. */
function startSounds() {
    stopSounds();
    if (!draft) return;
    for (const l of draft.doc.layers as ReelLayer[]) {
        const s = l.sound;
        if (l.kind !== 'audio' || !s?.src || l.until <= t) continue;
        const el = new Audio(srcOf(s.src));
        el.preload = 'auto';
        el.volume = Math.max(0, Math.min(1, s.volume ?? 1));
        const voice: Voice = { el, timer: null };
        const begin = () => {
            el.currentTime = Math.max(0, (s.offset ?? 0) + Math.max(0, t - l.from));
            void el.play().catch(() => undefined);
            // Trimmed: it stops where the layer ends.
            const left = (l.until - Math.max(t, l.from)) * 1000;
            setTimeout(() => el.pause(), Math.max(0, left));
        };
        if (t >= l.from) begin();
        else voice.timer = setTimeout(begin, (l.from - t) * 1000);
        voices.push(voice);
    }
}

// ── Playing ───────────────────────────────────────────────────────────

function frame(now: number) {
    if (playing) {
        t = Math.min(total, startT + (now - startedAt) / 1000);
        if (now - lastTime > 100) { post({ type: 'time', t }); lastTime = now; }
        if (t >= total) { playing = false; stopSounds(); post({ type: 'time', t }); post({ type: 'ended' }); }
        draw();
    } else if (dirty) {
        draw();
        dirty = false;
    }
    requestAnimationFrame(frame);
}

window.__pc = (m: Msg) => {
    if (m.type === 'load') {
        draft = m.draft;
        profile = m.profile;
        clip = clipLength({ clipDuration: draft.clipDuration, doc: draft.doc });
        total = reelLength({ doc: draft.doc }, clip, profile);
        t = Math.min(t, total);
        if (playing) startSounds();
        dirty = true;
        post({ type: 'ready', total, clip });
    } else if (m.type === 'seek') {
        t = Math.max(0, Math.min(total, m.t));
        startT = t;
        startedAt = performance.now();
        if (playing) startSounds();
        dirty = true;
    } else if (m.type === 'play') {
        if (t >= total - 0.05) t = 0;
        playing = true;
        startT = t;
        startedAt = performance.now();
        startSounds();
    } else if (m.type === 'pause') {
        playing = false;
        stopSounds();
        post({ type: 'time', t });
        dirty = true;
    }
};

onImageLoad(() => { dirty = true; });
window.addEventListener('resize', fit);
fit();
// The faces arrive from Google Fonts after the page starts: draw again as each comes in.
void document.fonts?.ready.then(() => { dirty = true; });
document.fonts?.addEventListener?.('loadingdone', () => { dirty = true; });
requestAnimationFrame(frame);
post({ type: 'boot' });
