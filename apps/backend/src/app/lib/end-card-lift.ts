// app/lib/end-card-lift.ts
//
// Lifts one element out of an end card's background so it can move on its
// own: the player boxes it on the card ("the mascot, bottom right") and Nano
// Banana makes two edits of the art at once — the element redrawn alone on the
// magenta key and cut out (app/lib/kits/cutout), and the art with the element
// painted out. The app puts the cut-out back where it was, as a layer it can
// animate, move and size, over the cleaned background. Characters stay
// original (app/lib/kits/prompts ORIGINAL).

import sharp from 'sharp';
import { generateText } from 'ai';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { gatewayCost } from '@/app/lib/gateway-cost';
import { KitRefused } from '@/app/lib/kits/draw';
import { BACKGROUND, NO_TEXT, ORIGINAL } from '@/app/lib/kits/prompts';
import { decode, keyOut, toPng, trim } from '@/app/lib/kits/cutout';

const IMAGE_MODEL = process.env.KIT_IMAGE_MODEL ?? 'google/gemini-3.1-flash-image';
const BUCKET = 'chip-photos';
/** Around the box, so a loosely drawn box still holds all of the element. */
const PAD = 0.12;
const RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9'];

/** A box on the art, as fractions of its width and height. */
export interface Box { x: number; y: number; w: number; h: number }

const nearestRatio = (w: number, h: number) => RATIOS.reduce((best, r) => {
    const [a, b] = r.split(':').map(Number);
    const [c, d] = best.split(':').map(Number);
    return Math.abs(Math.log(a / b / (w / h))) < Math.abs(Math.log(c / d / (w / h))) ? r : best;
});

/** One image edit: the picture(s) and what to do; the PNG and what it cost. */
async function edit(images: Buffer[], prompt: string, aspect: string): Promise<{ png: Buffer; cost: number }> {
    const res = await generateText({
        model: IMAGE_MODEL,
        abortSignal: AbortSignal.timeout(90_000),
        messages: [{ role: 'user', content: [...images.map((image) => ({ type: 'image' as const, image, mediaType: 'image/png' as const })), { type: 'text' as const, text: prompt }] }],
        providerOptions: { google: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect, imageSize: '1K' } } },
    });
    const img = res.files.find((f) => f.mediaType?.startsWith('image/'));
    if (!img) throw new KitRefused(res.text.slice(0, 300));
    return { png: Buffer.from(img.uint8Array), cost: gatewayCost(res.providerMetadata) };
}

async function store(userId: string, name: string, png: Buffer): Promise<string> {
    const path = `end-cards/${userId}/${name}-${Date.now().toString(36)}.png`;
    const storage = getSupabaseAdmin().storage.from(BUCKET);
    const { error } = await storage.upload(path, png, { contentType: 'image/png', upsert: false });
    if (error) throw new Error(`Could not store ${name}: ${error.message}`);
    return storage.getPublicUrl(path).data.publicUrl;
}

/** Where a box sits on the picture, in words a model follows. */
function where(b: Box): string {
    const col = b.x + b.w / 2 < 0.36 ? 'left' : b.x + b.w / 2 > 0.64 ? 'right' : 'centre';
    const row = b.y + b.h / 2 < 0.36 ? 'top' : b.y + b.h / 2 > 0.64 ? 'bottom' : 'middle';
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    return `in the ${row} ${col} of the picture, inside the area from ${pct(b.x)} to ${pct(b.x + b.w)} across and ${pct(b.y)} to ${pct(b.y + b.h)} down`;
}

export async function liftElement(userId: string, art: Buffer, box: Box, label: string): Promise<{
    layer: { url: string; w: number; h: number }; background: { url: string; w: number; h: number }; cost: number;
}> {
    const png = await sharp(art).png().toBuffer();
    const meta = await sharp(png).metadata();
    const W = meta.width ?? 0, H = meta.height ?? 0;
    if (!W || !H) throw new Error('Could not read the background.');
    const x0 = Math.max(0, Math.floor((box.x - box.w * PAD) * W)), y0 = Math.max(0, Math.floor((box.y - box.h * PAD) * H));
    const x1 = Math.min(W, Math.ceil((box.x + box.w * (1 + PAD)) * W)), y1 = Math.min(H, Math.ceil((box.y + box.h * (1 + PAD)) * H));
    const cut = await sharp(png).extract({ left: x0, top: y0, width: Math.max(8, x1 - x0), height: Math.max(8, y1 - y0) }).png().toBuffer();
    const what = label.trim() || 'the main character or object';

    const [element, cleaned] = await Promise.all([
        edit([cut],
            `This is a crop of a larger illustration. Redraw only ${what} in it exactly as it appears here: the same pose, proportions, colours, outline and art style. `
            + `Draw it complete and whole, finishing any part the crop cut off, alone and centred, with nothing else from the picture. ${ORIGINAL}\n\n${NO_TEXT}\n\n${BACKGROUND}`,
            nearestRatio(x1 - x0, y1 - y0)),
        edit([png],
            `Remove ${what} ${where(box)}, and fill where it was with the background around it, so it looks as if it had never been there. `
            + `Change nothing else: the same framing, composition, colours, light and art style everywhere else. ${ORIGINAL}\n\n${NO_TEXT}`,
            nearestRatio(W, H)),
    ]);
    const cutOut = trim(keyOut(await decode(element.png)));
    const bg = await decode(cleaned.png);
    const [layerUrl, bgUrl] = await Promise.all([store(userId, 'lifted', await toPng(cutOut)), store(userId, 'background', cleaned.png)]);
    return { layer: { url: layerUrl, w: cutOut.w, h: cutOut.h }, background: { url: bgUrl, w: bg.w, h: bg.h }, cost: element.cost + cleaned.cost };
}
