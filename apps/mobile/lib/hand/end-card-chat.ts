// lib/hand/end-card-chat.ts
//
// Designing the end card by chat, on the creator profile (lib/hand/creator):
// the template, the call to action, the line under the handle, the brand
// colours, a background drawn with Nano Banana — and how it moves and sounds:
// its length, animations, music, sound effects and extra texts
// (lib/hand/end-card-design). The hand chat in the
// editor sends these as an "end-card" operation; Profile → Your brand talks to
// /api/brand/chat directly (backend app/lib/end-card-chat). A change applies to
// the profile at once and can be undone.

import * as FileSystem from 'expo-file-system/legacy';
import { Asset } from 'expo-asset';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import { lang, t } from '@/lib/i18n';
import { cleanHandle, keepArt, newCreator, type CreatorProfile, type OutroTemplate } from '@/lib/hand/creator';
import { isHex } from '@/lib/hand/style';
import { endCardOf, overlayOf } from '@/components/hand/end-card';
import { BG_FX, BG_MOVES, CARD_ELEMENTS, MAX_LENGTH, MIN_LENGTH, normalizeDesign, type AnimIn, type AnimLoop, type AnimOut, type BgFx, type BgMove, type CardElement, type EndCardDesign } from '@/lib/hand/end-card-design';
import { MUSIC_BEDS, moodOf, musicBed } from '@/lib/hand/end-card-music';
import { SOUND_EFFECTS, soundEffect } from '@/lib/hand/sfx';
import { newLayerId } from '@/lib/hand/store';
import { allKits, kitById } from '@/lib/hand/kits';

/** One change to the end card, as the server sends it: only the fields that change. */
export interface EndCardChange {
    template?: OutroTemplate;
    cta?: string;
    line?: string;
    primary?: string;
    secondary?: string;
    /** A background to draw, in English; drawEndCardArt turns it into `artUri`. */
    art?: string;
    noArt?: boolean;
    handle?: string;
    /** The drawn background on the phone; set by drawEndCardArt, not the server. */
    artUri?: string;
    duration?: number;
    anims?: { element: CardElement | 'all'; in?: AnimIn; out?: AnimOut; loop?: AnimLoop; at?: number; speed?: number }[];
    music?: string;
    musicVolume?: number;
    sounds?: { fx: string; at: number }[];
    clearSounds?: boolean;
    texts?: { text: string; position: 'top' | 'middle' | 'bottom'; anim?: AnimIn; at?: number }[];
    clearTexts?: boolean;
    kit?: string;
    kitPieces?: string[];
    /** How dark the layer over the art is, 0–1; "default" goes back to the layout's own. */
    overlay?: number | 'default';
    /** The background's camera move, its effects (replacing what's there) and how strong. */
    bgMove?: BgMove;
    bgFx?: BgFx[];
    bgStrength?: number;
    /** How the art should come to life, in English; animateEndCardArt turns it into `bgClipUri`. "none" removes a clip. */
    bgAnimate?: string;
    /** The clip on the phone; set by animateEndCardArt, not the server. */
    bgClipUri?: string;
}

/** The card as the server is told about it. */
export function endCardNow(p: CreatorProfile | null, on?: boolean) {
    const c = p ?? newCreator();
    const d = normalizeDesign(c.endCard);
    return {
        handle: p?.handle || null, template: c.outro, cta: c.cta, line: c.platforms,
        primary: c.primary, secondary: c.secondary, art: !!c.art, ...(on === undefined ? {} : { on }),
        design: {
            duration: d.duration,
            anims: Object.fromEntries(CARD_ELEMENTS.map((k) => [k, d.anims[k]])),
            music: d.music?.name ?? null,
            sounds: d.sounds.map((x) => ({ name: x.name, at: x.at })),
            texts: d.extras.flatMap((x) => (x.text ? [x.text] : [])),
            kit: d.kitId ? kitById(d.kitId)?.name ?? null : null,
            overlay: overlayOf(c.outro, d),
            bg: { move: d.bg.move, fx: d.bg.fx, strength: d.bg.strength, animated: d.bg.video?.motion ?? null },
        },
        catalog: {
            music: MUSIC_BEDS.map((m) => ({ id: m.id, name: m.name, mood: moodOf(m.id) })),
            sounds: SOUND_EFFECTS.filter((fx) => !fx.variant).map((fx) => ({ id: fx.id, name: fx.name })),
            kits: allKits().filter((k) => k.status === 'ready').map((k) => ({ id: k.id, name: k.name, stickers: k.pieces.stickers.map((st) => st.name) })),
        },
    };
}

const POSITION_Y = { top: 0.17, middle: 0.5, bottom: 0.8 } as const;

/** The design with the change's motion and sound in. */
function applyDesign(d: EndCardDesign, ch: EndCardChange): EndCardDesign {
    let x = d;
    if (ch.duration !== undefined) x = { ...x, duration: Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, ch.duration)) };
    if (ch.overlay !== undefined) x = { ...x, overlay: ch.overlay === 'default' ? null : Math.max(0, Math.min(1, ch.overlay)) };
    if (ch.bgMove && BG_MOVES.includes(ch.bgMove)) x = { ...x, bg: { ...x.bg, move: ch.bgMove } };
    if (ch.bgFx) x = { ...x, bg: { ...x.bg, fx: ch.bgFx.filter((f) => BG_FX.includes(f)) } };
    if (ch.bgStrength !== undefined) x = { ...x, bg: { ...x.bg, strength: Math.max(0.1, Math.min(1, ch.bgStrength)) } };
    if (ch.bgAnimate === 'none') x = { ...x, bg: { ...x.bg, video: null } };
    else if (ch.bgClipUri) x = { ...x, bg: { ...x.bg, video: { uri: ch.bgClipUri, motion: ch.bgAnimate ?? '' } } };
    for (const a of ch.anims ?? []) {
        const keys = a.element === 'all' ? CARD_ELEMENTS : [a.element];
        const patch = Object.fromEntries(Object.entries({ in: a.in, out: a.out, loop: a.loop, at: a.at, speed: a.speed }).filter(([, v]) => v !== undefined));
        x = { ...x, anims: { ...x.anims, ...Object.fromEntries(keys.map((k) => [k, { ...x.anims[k], ...patch }])) } };
    }
    if (ch.music === 'none') x = { ...x, music: null };
    else if (ch.music) {
        const bed = musicBed(ch.music);
        if (bed) x = { ...x, music: { id: bed.id, name: bed.name, volume: x.music?.volume ?? 0.8, fadeOut: x.music?.fadeOut ?? true } };
    }
    if (ch.musicVolume !== undefined && x.music) x = { ...x, music: { ...x.music, volume: ch.musicVolume } };
    if (ch.clearSounds) x = { ...x, sounds: [] };
    for (const sd of ch.sounds ?? []) {
        const fx = soundEffect(sd.fx);
        if (fx) x = { ...x, sounds: [...x.sounds, { id: newLayerId(), fx: fx.id, name: fx.name, at: Math.min(sd.at, x.duration - 0.1), volume: 1 }] };
    }
    if (ch.kit === 'none') x = { ...x, kitId: null, extras: x.extras.filter((e) => !e.kitPiece) };
    else if (ch.kit && kitById(ch.kit)) x = { ...x, kitId: ch.kit, extras: x.extras.filter((e) => !e.kitPiece || e.kitPiece.kitId === ch.kit) };
    const kit = kitById(x.kitId);
    for (const [i, name] of (ch.kitPieces ?? []).entries()) {
        if (!kit) break;
        const st = kit.pieces.stickers.find((y) => y.name === name);
        if (name !== 'mascot' && !st) continue;
        const aspect = st ? st.w / st.h : kit.pieces.mascot.w / kit.pieces.mascot.h;
        x = { ...x, extras: [...x.extras, {
            id: newLayerId(), kind: 'image', kitPiece: st ? { kitId: kit.id, sticker: st.name } : { kitId: kit.id, piece: 'mascot' }, aspect, label: name,
            x: i % 2 ? 0.73 : 0.27, y: 0.78, scale: 0.7, anim: { in: 'pop', out: 'none', loop: 'none', at: 0.4 + i * 0.15, speed: 0.4 },
        }] };
    }
    if (ch.clearTexts) x = { ...x, extras: x.extras.filter((e) => e.kind !== 'text') };
    for (const tx of ch.texts ?? []) {
        x = { ...x, extras: [...x.extras, { id: newLayerId(), kind: 'text', text: tx.text, x: 0.5, y: POSITION_Y[tx.position], scale: 1, anim: { in: tx.anim ?? 'pop', out: 'none', loop: 'none', at: tx.at ?? 0.3, speed: 0.4 } }] };
    }
    return x;
}

const movesOrSounds = (ch: EndCardChange) => !!(ch.overlay !== undefined || ch.bgMove || ch.bgFx || ch.bgStrength !== undefined || ch.bgClipUri || ch.bgAnimate === 'none' || ch.kit || ch.kitPieces?.length || ch.duration !== undefined || ch.anims?.length || ch.music || ch.musicVolume !== undefined || ch.sounds?.length || ch.clearSounds || ch.texts?.length || ch.clearTexts);

/** The profile with the change in; a profile is started when there was none and the change gives a handle. */
export function applyEndCard(p: CreatorProfile | null, ch: EndCardChange): CreatorProfile | null {
    const handle = ch.handle ? cleanHandle(ch.handle) : '';
    if (!p && !handle) return null;
    let x: CreatorProfile = p ?? newCreator();
    if (handle) x = { ...x, handle };
    if (ch.template) x = { ...x, outro: ch.template };
    if (ch.cta !== undefined) x = { ...x, cta: ch.cta };
    if (ch.line !== undefined) x = { ...x, platforms: ch.line };
    if (ch.primary && isHex(ch.primary)) x = { ...x, primary: ch.primary.toUpperCase() };
    if (ch.secondary && isHex(ch.secondary)) x = { ...x, secondary: ch.secondary.toUpperCase() };
    if (ch.noArt) x = { ...x, art: null };
    if (ch.artUri) x = { ...x, art: ch.artUri };
    if (movesOrSounds(ch)) x = { ...x, endCard: applyDesign(normalizeDesign(x.endCard), ch) };
    return x;
}

/** True when the change does something applyEndCard can apply. */
export const changesAnything = (ch: EndCardChange) =>
    !!(ch.template || ch.cta !== undefined || ch.line !== undefined || ch.primary || ch.secondary || ch.noArt || ch.artUri || ch.handle || movesOrSounds(ch));

async function authHeaders(): Promise<Record<string, string>> {
    const { data: { session } } = await supabase.auth.getSession();
    return { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) };
}

const CLIP_DIR = `${FileSystem.documentDirectory}end-card-clips/`;

/** The art behind the card as a file to send: the drawn background, else the kit's end card art. */
async function artFile(p: CreatorProfile): Promise<string | null> {
    if (p.art) return p.art;
    const src = kitById(normalizeDesign(p.endCard).kitId)?.source('endcard');
    if (!src) return null;
    if (typeof src === 'number') {
        const asset = Asset.fromModule(src);
        await asset.downloadAsync();
        return asset.localUri ?? null;
    }
    if (src.uri.startsWith('file:')) return src.uri;
    const to = `${FileSystem.cacheDirectory}end-card-art-${Date.now().toString(36)}`;
    return (await FileSystem.downloadAsync(src.uri, to)).uri;
}

/**
 * Brings the card's background to life (apps/backend app/api/hand/animate): the
 * art and how it should move go to an image-to-video model, which takes one to
 * two minutes; the clip is kept on the phone. The change with `bgClipUri`.
 */
export async function animateEndCardArt(p: CreatorProfile, ch: EndCardChange): Promise<EndCardChange> {
    const motion = ch.bgAnimate?.trim();
    if (!motion || motion === 'none' || ch.bgClipUri) return ch;
    const file = await artFile(p);
    if (!file) throw new Error(t.hand.endCard.bg.needsArt);
    // Small enough to send; the clip comes back at this size.
    const img = await manipulateAsync(file, [{ resize: { width: 720 } }], { compress: 0.9, format: SaveFormat.JPEG, base64: true });
    const res = await fetch(`${API_BASE_URL}/api/hand/animate`, {
        method: 'POST', headers: await authHeaders(), body: JSON.stringify({ image: img.base64, motion }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.url) throw new Error(body?.error ?? t.hand.endCard.bg.failed);
    await FileSystem.makeDirectoryAsync(CLIP_DIR, { intermediates: true });
    const dest = `${CLIP_DIR}bg-${Date.now().toString(36)}.mp4`;
    await FileSystem.downloadAsync(body.url, dest);
    return { ...ch, bgClipUri: dest };
}

/**
 * Lifts one element out of the card's background (apps/backend app/api/hand/lift):
 * `box` as fractions of the card. Back come the element cut out and the art
 * without it, both kept on the phone; about fifteen seconds.
 */
export async function liftEndCardElement(p: CreatorProfile, box: { x: number; y: number; w: number; h: number }, label: string): Promise<{ layer: string; aspect: number; background: string }> {
    const file = await artFile(p);
    if (!file) throw new Error(t.hand.endCard.bg.needsArt);
    const img = await manipulateAsync(file, [{ resize: { width: 900 } }], { compress: 0.92, format: SaveFormat.JPEG, base64: true });
    const res = await fetch(`${API_BASE_URL}/api/hand/lift`, {
        method: 'POST', headers: await authHeaders(), body: JSON.stringify({ image: img.base64, box, label }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.layer?.url) throw new Error(body?.error ?? t.hand.endCard.lift.failed);
    const [layer, background] = await Promise.all([keepArt(body.layer.url), keepArt(body.background.url)]);
    return { layer, aspect: body.layer.w / body.layer.h, background };
}

/** Draws the background a change asks for (about fifteen seconds) and saves it; the change with `artUri`. */
export async function drawEndCardArt(ch: EndCardChange): Promise<EndCardChange> {
    if (!ch.art?.trim() || ch.artUri) return ch;
    const res = await fetch(`${API_BASE_URL}/api/hand/image`, {
        method: 'POST', headers: await authHeaders(), body: JSON.stringify({ description: ch.art, look: 'background' }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.url) throw new Error(body?.error ?? t.hand.chat.drawFailed);
    return { ...ch, artUri: await keepArt(body.url) };
}

export interface BrandTurn { role: 'user' | 'assistant'; text: string }

/** One message in Your brand's end card chat. */
export async function sendBrandChat(p: CreatorProfile | null, turns: BrandTurn[]): Promise<{ change: EndCardChange; reply: string; suggestions: string[] }> {
    const res = await fetch(`${API_BASE_URL}/api/brand/chat`, {
        method: 'POST', headers: await authHeaders(), body: JSON.stringify({ card: endCardNow(p), turns, lang }),
    });
    if (res.status === 401) throw new Error(t.reel.read.signInAgain);
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw new Error(body?.error ?? t.hand.chat.failed);
    return { change: body.change ?? {}, reply: body.reply ?? '', suggestions: body.suggestions ?? [] };
}

/** What a change did, as the chat's change rows. */
export function endCardRows(ch: EndCardChange): { title: string; detail: string }[] {
    const w = t.hand.chat.changes;
    const rows: { title: string; detail: string }[] = [];
    if (ch.handle) rows.push({ title: w.handle, detail: `@${cleanHandle(ch.handle)}` });
    if (ch.template) rows.push({ title: w.endCardLayout, detail: endCardOf(ch.template).name });
    if (ch.cta !== undefined) rows.push({ title: w.cta, detail: ch.cta ? `“${ch.cta}”` : w.off });
    if (ch.line !== undefined) rows.push({ title: w.line, detail: ch.line || w.off });
    if (ch.primary || ch.secondary) rows.push({ title: w.colours, detail: [ch.primary, ch.secondary].filter(Boolean).join(' · ') });
    if (ch.artUri) rows.push({ title: w.background, detail: ch.art ?? '' });
    if (ch.noArt) rows.push({ title: w.background, detail: w.off });
    const L = t.hand.endCard;
    if (ch.duration !== undefined) rows.push({ title: L.length, detail: `${ch.duration} s` });
    if (ch.overlay !== undefined) rows.push({ title: L.overlay, detail: ch.overlay === 'default' ? L.overlayReset : `${Math.round(ch.overlay * 100)}%` });
    if (ch.bgMove) rows.push({ title: L.bg.move, detail: L.bg.moves[ch.bgMove] });
    if (ch.bgFx) rows.push({ title: L.bg.fx, detail: ch.bgFx.map((f) => L.bg.fxs[f]).join(' · ') || w.off });
    if (ch.bgClipUri) rows.push({ title: L.bg.alive, detail: ch.bgAnimate ?? '' });
    if (ch.bgAnimate === 'none') rows.push({ title: L.bg.alive, detail: w.off });
    for (const a of ch.anims ?? []) {
        const what = a.element === 'all' ? L.everything : L.elements[a.element];
        const how = [a.in ? L.anims[a.in] : null, a.out === 'fade' ? `${L.tabs.out}: ${L.anims.fade}` : null, a.loop && a.loop !== 'none' ? L.anims[a.loop] : null, a.at !== undefined ? `${a.at} s` : null].filter(Boolean).join(' · ');
        rows.push({ title: `${w.animation} · ${what}`, detail: how });
    }
    if (ch.music) rows.push({ title: L.tabs.music, detail: ch.music === 'none' ? w.off : musicBed(ch.music)?.name ?? ch.music });
    for (const sd of ch.sounds ?? []) rows.push({ title: w.sound, detail: `${soundEffect(sd.fx)?.name ?? sd.fx} · ${sd.at} s` });
    for (const tx of ch.texts ?? []) rows.push({ title: w.text, detail: `“${tx.text}”` });
    if (ch.kit) rows.push({ title: w.kit, detail: ch.kit === 'none' ? w.noKit : kitById(ch.kit)?.name ?? ch.kit });
    for (const p of ch.kitPieces ?? []) rows.push({ title: w.sticker, detail: p === 'mascot' ? L.mascot : p });
    return rows;
}
