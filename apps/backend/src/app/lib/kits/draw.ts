// app/lib/kits/draw.ts
//
// One image from Nano Banana 2 (Gemini's flash image model) through the AI
// Gateway, as generateText with an image out: the prompt, optionally the
// kit's mascot as the reference every other piece matches. About $0.068 per
// 1K image (gateway pricing, 2026-11).
//
// A model that declines (some characters, some subjects) answers with text and
// no image; that is a KitRefused, which the kit reports to the user as such
// rather than as a failure of ours. Other errors — a gateway 402 when credit
// runs out among them — are thrown as they are.

import { generateText } from 'ai';
import { gatewayCost } from '@/app/lib/gateway-cost';

const IMAGE_MODEL = process.env.KIT_IMAGE_MODEL ?? 'google/gemini-3.1-flash-image';
const TIMEOUT_MS = 90_000;

export class KitRefused extends Error {
    constructor(public readonly said: string) {
        super('The image model wouldn’t draw that. Try describing the look instead.');
        this.name = 'KitRefused';
    }
}

export async function drawImage(prompt: string, aspect: string, reference?: Buffer): Promise<{ png: Buffer; cost: number }> {
    const content = [
        ...(reference ? [
            { type: 'text' as const, text: 'Reference for the STYLE only — match its outline weight, colours, materials and shading. Do not draw this character unless the request below asks for it.' },
            { type: 'image' as const, image: reference, mediaType: 'image/png' as const },
        ] : []),
        { type: 'text' as const, text: prompt },
    ];
    const res = await generateText({
        model: IMAGE_MODEL,
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        messages: [{ role: 'user', content }],
        providerOptions: { google: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect, imageSize: '1K' } } },
    });
    const img = res.files.find((f) => f.mediaType?.startsWith('image/'));
    if (!img) throw new KitRefused(res.text.slice(0, 300));
    return { png: Buffer.from(img.uint8Array), cost: gatewayCost(res.providerMetadata) };
}
