// app/lib/end-card-animate.ts
//
// Brings an end card's background to life: the still art becomes a short
// silent clip with an image-to-video model through the AI Gateway (Kling by
// default), moving as the player described ("the dragon breathes fire, embers
// drift"). The app plays it under the card and the export lays it under the
// captured card (apps/mobile/lib/hand/video composite). Kept close to the
// still: the camera holds, the art style stays, the calm middle stays calm so
// the avatar and handle read, and every character stays an original one.

import { experimental_generateVideo as generateVideo } from 'ai';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { gatewayCost } from '@/app/lib/gateway-cost';
import { ORIGINAL } from '@/app/lib/kits/prompts';

const ANIMATE_MODEL = process.env.END_CARD_ANIMATE_MODEL ?? 'klingai/kling-v2.6-i2v';
const BUCKET = 'chip-photos';
/** Seconds drawn: an end card runs 2–6 s and the clip loops under a longer one. */
const SECONDS = 5;

export function animatePrompt(motion: string): string {
    return `Animate this still background of the end card of a short vertical poker video: ${motion}. `
        + 'Keep the framing, composition and art style exactly as they are; the camera stays still. '
        + 'Lively but smooth motion that ends close to the first frame, so the clip loops. '
        + 'Only what is already in the picture moves: add nothing new, no objects, screens, cards, phones, interfaces, people or animals that are not there. '
        + 'The empty middle of the picture stays empty and calm, with only light and particles passing through it. If the picture has any interface in it (a profile picture, a name, a button), paint it out in the first moment and never show it again. '
        + `${ORIGINAL} No text, letters or logos anywhere.`;
}

/** The art animated and stored; its public URL and what it cost. */
export async function animateArt(userId: string, image: Buffer, motion: string): Promise<{ url: string; seconds: number; cost: number }> {
    const res = await generateVideo({
        model: ANIMATE_MODEL,
        prompt: { image, text: animatePrompt(motion) },
        duration: SECONDS,
        abortSignal: AbortSignal.timeout(280_000),
        maxRetries: 1,
    });
    const path = `end-cards/${userId}/bg-${Date.now().toString(36)}.mp4`;
    const storage = getSupabaseAdmin().storage.from(BUCKET);
    const { error } = await storage.upload(path, Buffer.from(res.video.uint8Array), { contentType: 'video/mp4', upsert: false });
    if (error) throw new Error(`Could not store the clip: ${error.message}`);
    return { url: storage.getPublicUrl(path).data.publicUrl, seconds: SECONDS, cost: gatewayCost(res.providerMetadata) };
}
