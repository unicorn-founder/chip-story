// src/lib/reel/end-card-check.ts
//
// What a saved end card may hold, checked on the server before it's written
// (the brand save action, the reel's own copy): the design normalised, its
// lists capped, its texts cut to length, and every file it plays or shows
// either built in or in our own storage, since the renderer draws it into every
// reel and the export fetches it.

import { CARD_ELEMENTS, MUSIC_BEDS, SOUND_EFFECTS, normalizeDesign, type EndCardDesign } from './end-card';

const MAX_EXTRAS = 12;
const MAX_SOUNDS = 16;
const MAX_BYTES = 40_000;

/** Our public storage (chip-photos: uploads, drawn art, kit pieces) or a built-in sound. */
function fileOk(url: string | undefined): boolean {
    if (!url) return true;
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
    return (!!base && url.startsWith(`${base}/storage/v1/object/public/`)) || url.startsWith('/audio/');
}

const cut = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback);

export function checkDesign(input: unknown): { ok: true; design: EndCardDesign } | { ok: false; error: string } {
    const d = normalizeDesign(input as Partial<EndCardDesign>);
    for (const k of CARD_ELEMENTS) {
        const a = d.anims[k];
        d.anims[k] = { ...a, at: num(a.at, 0, d.duration, 0), speed: num(a.speed, 0.05, 3, 0.35) };
    }
    d.hidden = d.hidden.filter((k) => CARD_ELEMENTS.includes(k));
    d.extras = d.extras.slice(0, MAX_EXTRAS).map((x) => ({
        ...x,
        text: cut(x.text, 80), label: cut(x.label, 80), color: cut(x.color, 9),
        x: num(x.x, 0, 1, 0.5), y: num(x.y, 0, 1, 0.5), scale: num(x.scale, 0.2, 4, 1),
    }));
    d.sounds = d.sounds.slice(0, MAX_SOUNDS).map((s) => ({ ...s, name: cut(s.name, 60) ?? '', at: num(s.at, 0, d.duration, 0), volume: num(s.volume, 0, 1, 1) }));
    if (d.music) d.music = { ...d.music, name: cut(d.music.name, 60) ?? '', volume: num(d.music.volume, 0, 1, 0.8) };
    if (d.music && !d.music.uri && !MUSIC_BEDS.some((m) => m.id === d.music!.id)) d.music = null;
    d.sounds = d.sounds.filter((s) => s.uri || SOUND_EFFECTS.some((fx) => fx.id === s.fx));
    // A clip from anywhere but our storage (the phone keeps its own on the phone) can't play here: it isn't kept.
    const v = d.bg.video;
    d.bg.video = v && typeof v.uri === 'string' && v.uri.startsWith('https://') && fileOk(v.uri) && fileOk(v.from)
        ? { uri: v.uri, motion: cut(v.motion, 300) ?? '', ...(v.from ? { from: v.from } : {}) }
        : null;
    const files = [d.art ?? undefined, d.music?.uri, ...d.sounds.map((s) => s.uri), ...d.extras.map((x) => x.uri)];
    if (!files.every(fileOk)) return { ok: false, error: 'A picture or sound on the card isn’t one of ours. Add it again from the editor.' };
    if (JSON.stringify(d).length > MAX_BYTES) return { ok: false, error: 'The end card has too much on it to save. Remove a few texts or sounds.' };
    return { ok: true, design: d };
}
