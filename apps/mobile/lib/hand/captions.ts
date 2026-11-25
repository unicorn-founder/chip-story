// lib/hand/captions.ts
//
// Subtitles for a voice-over that carries its words (a voice-over in the
// creator's voice, lib/hand/voice.ts, or one they recorded and then had heard),
// timed as the web studio times them (apps/web lib/reel/render.ts captionLines,
// drawCaptions) so a reel shows the same lines in both apps: the words in short
// lines — at most three words and 18 characters, broken after punctuation or a
// pause — each line on screen from its first word until the next one starts,
// never more than 0.6 s past its last word, with the word being said lit up.
//
// The words are seconds into the sound, so they move and trim with the layer.
// The preview draws the line at the playhead (components/hand/reel-overlay);
// the export captures one picture per line and spoken word (captionCuts) and
// lays them over the clip as one image sequence (lib/hand/video composite).
// Pure: no React.

import type { AudioLayer, ReelLayer } from '@/lib/hand/store';

export type CaptionWord = NonNullable<AudioLayer['words']>[number];
export interface CaptionLine { words: CaptionWord[]; from: number; to: number }
/**
 * The subtitles of one voice-over at one moment: the line, which word is being
 * said, where it was moved to, if it was, and else the height it sits at when
 * that isn't CAPTION_Y (a replay's, across the felt).
 */
export interface CaptionShot { id: string; words: { text: string; on: boolean }[]; at?: { x: number; y: number }; y?: number }

/** Where subtitles sit when not moved, as a fraction of the height: the web's for a clip reel (render.ts CAPTION_Y), above every platform's caption area. */
export const CAPTION_Y = 0.68;
/** A line: at most this many words and characters; it breaks at a pause this long or the end of a sentence. */
const CAPTION_WORDS = 3;
const CAPTION_CHARS = 18;
const CAPTION_PAUSE = 0.35;
/** How long a line stays up after its last word when nothing follows straight away. */
const CAPTION_HOLD = 0.6;

/** A sound that shows subtitles: it has words and they aren't turned off. */
export const captionsOn = (l: ReelLayer): l is AudioLayer => l.kind === 'audio' && !!l.words?.length && l.captions !== false;

/** The words in lines as they're shown, each with when it's on screen (seconds into the sound). */
export function captionLines(words: CaptionWord[]): CaptionLine[] {
    const lines: CaptionLine[] = [];
    let cur: CaptionWord[] = [];
    const flush = () => { if (cur.length) lines.push({ words: cur, from: cur[0].from, to: cur[cur.length - 1].to }); cur = []; };
    words.forEach((w, i) => {
        const chars = cur.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length;
        if (cur.length && (cur.length >= CAPTION_WORDS || chars > CAPTION_CHARS)) flush();
        cur.push(w);
        const next = words[i + 1];
        if (/[.!?;:,]$/.test(w.text) || (next && next.from - w.to > CAPTION_PAUSE)) flush();
    });
    flush();
    // Each line stays up until the next begins (a short pause keeps it), never far past its last word.
    return lines.map((x, i) => ({ ...x, to: Math.min(lines[i + 1]?.from ?? Infinity, x.to + CAPTION_HOLD) }));
}

// The preview asks many times a second; a layer's lines change only with its words.
const cache = new WeakMap<CaptionWord[], CaptionLine[]>();
function linesOf(l: AudioLayer): CaptionLine[] {
    const words = l.words ?? [];
    let lines = cache.get(words);
    if (!lines) { lines = captionLines(words); cache.set(words, lines); }
    return lines;
}

/** The subtitles showing at `t` (seconds on the clip): for every voice-over playing then, the line being said. */
export function captionsAt(layers: ReelLayer[], t: number, y?: number): CaptionShot[] {
    const out: CaptionShot[] = [];
    for (const l of layers) {
        if (!captionsOn(l) || t < l.from || t >= l.to) continue;
        const ft = t - l.from + l.offset;
        const line = linesOf(l).find((x) => ft >= x.from && ft < x.to);
        if (!line) continue;
        out.push({
            id: l.id,
            words: line.words.map((w, i) => {
                const next = line.words[i + 1];
                return { text: w.text, on: ft >= w.from && (next ? ft < next.from : true) };
            }),
            ...(l.captionAt ? { at: l.captionAt } : y !== undefined ? { y } : {}),
        });
    }
    return out;
}

/** Every moment on the clip, up to `end`, at which the subtitles change: a line comes or goes, the next word is said, a voice-over starts or stops. */
export function captionCuts(layers: ReelLayer[], end: number): number[] {
    const cuts: number[] = [];
    for (const l of layers) {
        if (!captionsOn(l)) continue;
        const to = Math.min(l.to, end);
        const zero = l.from - l.offset;
        const add = (x: number) => { if (x >= l.from && x <= to) cuts.push(x); };
        add(l.from);
        add(to);
        for (const line of linesOf(l)) {
            add(zero + line.from);
            add(zero + line.to);
            for (const w of line.words) add(zero + w.from);
        }
    }
    return [...new Set(cuts)].sort((a, b) => a - b);
}
