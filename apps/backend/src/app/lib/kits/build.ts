// app/lib/kits/build.ts
//
// Draws a whole kit from the user's description, into its `reel_kits` row:
// the style brief (prompts.ts), then the mascot, then the other nine pieces at
// once with the mascot as their reference (draw.ts), each cut out (cutout.ts)
// and measured (measure.ts) — a piece that can't be measured is drawn once
// more. Every finished piece is uploaded to storage and written to the row
// straight away, so the app shows the kit filling in.
//
// Alongside the pieces, the kit's sound pack (sounds.ts): its own pop, whoosh,
// card reveals, impact, riser and stings. A pack that fails leaves the kit
// without it; the app then plays its built-in sounds.
//
// Pieces live at chip-photos/kits/{userId}/{kitId}/{piece}-{version}.png, sounds
// at sound-{slot}-{version}.wav: a redrawn piece gets a new file, so nothing
// caches the old one.

import { getSupabaseAdmin } from '@/app/lib/supabase';
import { decode, keyOut, splitStickers, toPng, trim, type Rgba } from '@/app/lib/kits/cutout';
import { KitRefused, drawImage } from '@/app/lib/kits/draw';
import { MeasureFailed, measureBoard, measureBubble, measureCutaway, measureNameplate } from '@/app/lib/kits/measure';
import { PIECES, chatStickerPrompt, endCardArtPrompt, piecePrompt, picturePrompt, stickerPrompt, writeBrief, type Brief, type PieceSpec } from '@/app/lib/kits/prompts';
import { drawSoundPack } from '@/app/lib/kits/sounds';
import type { KitPiece, KitPieces, KitSound, KitSticker, SoundSlot } from '@/app/lib/kits/types';

const BUCKET = 'chip-photos';
/** Every piece, and the sound pack as one more step. */
const TOTAL = PIECES.length + 1;
/** The sticker sheet's four, in reading order: the mascot cheering, a heartbreak, two extras. */
const STICKERS: Pick<KitSticker, 'name' | 'role'>[] = [{ name: 'joy', role: 'win' }, { name: 'heartbreak', role: 'lose' }, { name: 'extra-1' }, { name: 'extra-2' }];

interface Job { kitId: string; userId: string }

async function upload(job: Job, name: string, file: Buffer, type: 'png' | 'wav' = 'png'): Promise<string> {
    const path = `kits/${job.userId}/${job.kitId}/${name}-${Date.now().toString(36)}.${type}`;
    const storage = getSupabaseAdmin().storage.from(BUCKET);
    const { error } = await storage.upload(path, file, { contentType: type === 'png' ? 'image/png' : 'audio/wav', upsert: false });
    if (error) throw new Error(`Could not store ${name}: ${error.message}`);
    return storage.getPublicUrl(path).data.publicUrl;
}

async function piece(job: Job, name: string, img: Rgba): Promise<KitPiece> {
    return { url: await upload(job, name, await toPng(img)), w: img.w, h: img.h };
}

/** One piece drawn, cut out, measured and stored; drawn once more if it can't be measured. */
async function drawPiece(job: Job, spec: PieceSpec, brief: Brief, mascot: Buffer | undefined, spend: (usd: number) => void): Promise<Partial<KitPieces>> {
    for (let attempt = 1; ; attempt++) {
        const { png, cost } = await drawImage(piecePrompt(spec, brief), spec.aspect, mascot);
        spend(cost);
        try {
            const img = spec.keyed ? trim(keyOut(await decode(png))) : await decode(png);
            return await place(job, spec.id, img);
        } catch (e) {
            if (e instanceof MeasureFailed && attempt < 2) { console.warn('[kits] redrawing', e.message); continue; }
            throw e;
        }
    }
}

/** A cut-out piece measured and stored under its key in the kit. */
async function place(job: Job, id: PieceSpec['id'], img: Rgba): Promise<Partial<KitPieces>> {
    switch (id) {
        case 'board': return { board: { ...(await piece(job, id, img)), slots: measureBoard(img) } };
        case 'nameplate': return { nameplate: { ...(await piece(job, id, img)), ...measureNameplate(img) } };
        case 'check': case 'bet': case 'allin': return { [id]: { ...(await piece(job, id, img)), text: measureBubble(img) } };
        case 'cutaway': return { cutaway: { ...(await piece(job, id, img)), ...measureCutaway(img) } };
        case 'stickers': {
            const parts = splitStickers(img);
            if (parts.length < 2) throw new MeasureFailed('stickers', `found ${parts.length} stickers`);
            return { stickers: await Promise.all(parts.map(async (p, i) => ({ ...STICKERS[i], ...(await piece(job, `sticker-${STICKERS[i].name}`, trim(p))) }))) };
        }
        default: return { [id]: await piece(job, id, img) };
    }
}

/**
 * Draws the kit into its row, which the route made with status 'drawing'.
 * Resolves with what it cost; never throws — a failure is written to the row.
 */
export async function buildKit(job: Job, description: string): Promise<{ ok: boolean; cost: number }> {
    const admin = getSupabaseAdmin();
    let cost = 0;
    const spend = (usd: number) => { cost += usd; };
    const pieces: Partial<KitPieces> = {};
    // Row writes go one after another, so a late write never undoes an earlier piece.
    let writes = Promise.resolve();
    const save = (patch: Record<string, unknown>) => {
        writes = writes.then(async () => {
            const { error } = await admin.from('reel_kits').update({ ...patch, cost_usd: cost, updated_at: new Date().toISOString() }).eq('id', job.kitId);
            if (error) console.error('[kits] could not save', error.message);
        });
        return writes;
    };
    try {
        const { brief, cost: briefCost } = await writeBrief(description);
        spend(briefCost);
        await save({ name: brief.name.slice(0, 32), palette: brief.palette, brief });

        const [mascotSpec, ...rest] = PIECES;
        const { png: mascotPng, cost: mascotCost } = await drawImage(piecePrompt(mascotSpec, brief), mascotSpec.aspect);
        spend(mascotCost);
        const mascot = trim(keyOut(await decode(mascotPng)));
        Object.assign(pieces, await place(job, 'mascot', mascot));
        let done = 1;
        await save({ pieces, progress: { done, total: TOTAL } });

        await Promise.all([
            ...rest.map(async (spec) => {
                Object.assign(pieces, await drawPiece(job, spec, brief, mascotPng, spend));
                done += 1;
                await save({ pieces, progress: { done, total: TOTAL } });
            }),
            drawSounds(job, brief, spend, (sounds) => { pieces.sounds = sounds; return save({ pieces }); }).then(async () => {
                done += 1;
                await save({ pieces, progress: { done, total: TOTAL } });
            }),
        ]);
        await save({ status: 'ready', pieces, progress: { done: TOTAL, total: TOTAL } });
        return { ok: true, cost };
    } catch (e) {
        const message = e instanceof KitRefused || e instanceof MeasureFailed
            ? (e instanceof KitRefused ? e.message : 'Some pieces came out in a way we couldn’t use. Try again, or describe it a little differently.')
            : 'Drawing the style failed. Try again in a moment.';
        console.error('[kits] build failed', e instanceof Error ? e.message : e);
        await save({ status: 'failed', error: message, pieces });
        return { ok: false, cost };
    }
}

/**
 * The kit's sound pack, drawn and stored; `onSounds` gets the sounds so far
 * each time one lands. Never throws: a sound that fails is left out.
 */
export async function drawSounds(
    job: Job, brief: Pick<Brief, 'name' | 'style' | 'sound'>, spend: (usd: number) => void,
    onSounds: (sounds: Partial<Record<SoundSlot, KitSound>>) => Promise<void>,
    { keep = {}, only }: { keep?: Partial<Record<SoundSlot, KitSound>>; only?: SoundSlot[] } = {},
): Promise<Partial<Record<SoundSlot, KitSound>>> {
    const sounds: Partial<Record<SoundSlot, KitSound>> = { ...keep };
    await drawSoundPack(brief, spend, async (slot, { wav, length }) => {
        sounds[slot] = { url: await upload(job, `sound-${slot}`, wav, 'wav'), length };
        await onSounds({ ...sounds });
    }, only).catch((e) => console.warn('[kits] sound pack failed', e instanceof Error ? e.message : e));
    return sounds;
}

/** Fetches a stored piece (the mascot, as the reference for a redraw or a sticker). */
async function fetchPiece(url: string): Promise<Buffer> {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Could not fetch the mascot (${res.status}).`);
    return Buffer.from(await res.arrayBuffer());
}

/** Draws one piece of a ready kit again, keeping the rest. */
export async function redrawPiece(job: Job, brief: Brief, pieces: KitPieces, id: Exclude<PieceSpec['id'], 'mascot'>): Promise<{ pieces: KitPieces; cost: number }> {
    let cost = 0;
    const spec = PIECES.find((p) => p.id === id)!;
    const mascot = await fetchPiece(pieces.mascot.url);
    const next = { ...pieces, ...(await drawPiece(job, spec, brief, mascot, (usd) => { cost += usd; })) } as KitPieces;
    return { pieces: next, cost };
}

/** A single sticker in the kit's style, for Ask. */
export async function drawSticker(job: Job, brief: Brief, pieces: KitPieces, description: string): Promise<{ sticker: KitPiece; cost: number }> {
    const mascot = await fetchPiece(pieces.mascot.url);
    const { png, cost } = await drawImage(stickerPrompt(brief, description), '1:1', mascot);
    const img = trim(keyOut(await decode(png)));
    return { sticker: await piece(job, 'sticker-drawn', img), cost };
}

/**
 * A sticker or picture for the hand chat ("add a crying chip sticker"), in no
 * kit's style — with a kit, drawSticker matches it instead — or an end card's
 * background. A sticker is cut out like a kit's; a picture or background keeps
 * its frame. Stored with the user's kit
 * pieces, under chat/.
 */
/** The table replay's own pieces (apps/web lib/reel/replay.ts): a felt to tile, a card back, a room behind the table. */
const TABLE_ART: Record<'felt' | 'cardback' | 'room', { aspect: string; prompt: (d: string) => string }> = {
    felt: { aspect: '1:1', prompt: (d) => `A seamless, top-down poker table felt texture: ${d}. Flat and evenly lit, the cloth fills the whole frame edge to edge, a subtle pattern at most. No table edge, no cards, no chips, no people, no text or letters.` },
    cardback: { aspect: '2:3', prompt: (d) => `The back of a playing card: ${d}. Flat, straight-on, symmetrical, a thin white border around the design, the card filling the frame. No text, no letters, no numbers, no existing brand or character.` },
    room: { aspect: '9:16', prompt: (d) => `An atmospheric backdrop behind a poker table, seen softly out of focus: ${d}. Dark and moody enough for white text on top, light falling towards the middle. No table, no people, no cards, no text or letters.` },
};

export async function drawChatImage(userId: string, description: string, look: 'sticker' | 'picture' | 'background' | 'felt' | 'cardback' | 'room'): Promise<{ image: KitPiece; cost: number }> {
    const job = { kitId: 'chat', userId };
    if (look === 'felt' || look === 'cardback' || look === 'room') {
        const art = TABLE_ART[look];
        const { png, cost } = await drawImage(art.prompt(description), art.aspect);
        return { image: await piece(job, `table-${look}`, await decode(png)), cost };
    }
    if (look === 'background') {
        const { png, cost } = await drawImage(endCardArtPrompt(description), '9:16');
        return { image: await piece(job, 'end-card', await decode(png)), cost };
    }
    if (look === 'sticker') {
        const { png, cost } = await drawImage(chatStickerPrompt(description), '1:1');
        return { image: await piece(job, 'sticker', trim(keyOut(await decode(png)))), cost };
    }
    const { png, cost } = await drawImage(picturePrompt(description), '4:5');
    return { image: await piece(job, 'picture', await decode(png)), cost };
}
