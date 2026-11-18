// app/api/reel/render/route.ts
//
// Exports a hand reel as MP4 (app/lib/reel-export), for the web editor.
//
//   POST { reelId, draft, profile, clipUrl }  →  NDJSON, one line each:
//     { stage: 'prepare' | 'encode' | 'save' }
//     { progress: 0.42 }                       while encoding
//     { beat: { step, frame, frames, s, mb } } every second: if the function
//                                              is killed outright, the last one says where
//     { done: true, path, seconds, bytes }     stored in reel-exports
//     { error }                                and the stream ends
//
// `draft` is the reel as the editor renders it (read, doc, clipDuration) and
// `profile` the brand it's drawn in, end card and kit included; the clip,
// pictures and sounds must be in our storage (or the web app's /audio). The
// web app records the stored path on the draft itself (markExported).
// Closing the request stops the render.
//
// Before it starts the render takes one `export` use for the caller's plan and
// client (app/lib/usage.ts, app/lib/plan.ts): out of free exports, it answers a
// 429 JSON with `upgrade: true` instead of the stream. A free user's reel always
// carries the watermark, whatever the draft says. A render that fails or is
// stopped gives its use back.
//
// Auth: the app's Supabase session, or the eval secret with x-user-id.

import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { finishUsage, limitResponse, refundUsage, takeUsage } from '@/app/lib/usage';
import { ExportFailed, ExportRefused, exportReel, type ExportInput, type ExportStatus } from '@/app/lib/reel-export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MAX_BODY = 400_000;

/** Memory in use on the machine, ffmpeg's included, in MB (Linux only; null elsewhere). */
function machineMb(): number | null {
    try {
        const m = readFileSync('/proc/meminfo', 'utf8');
        const kb = (k: string) => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(m)?.[1] ?? NaN);
        const used = kb('MemTotal') - kb('MemAvailable');
        return Number.isFinite(used) ? Math.round(used / 1024) : null;
    } catch { return null; }
}

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const text = await req.text();
    if (text.length > MAX_BODY) return Response.json({ error: 'The reel is too large to send.' }, { status: 413 });
    let body: Partial<ExportInput>;
    try { body = JSON.parse(text); } catch { return Response.json({ error: 'Expected JSON.' }, { status: 400 }); }
    const { reelId, draft, profile } = body;
    if (typeof reelId !== 'string' || !/^[\w-]{1,64}$/.test(reelId)) return Response.json({ error: 'reelId is required.' }, { status: 400 });
    if (!draft?.doc || !Array.isArray(draft.doc.layers) || !profile) return Response.json({ error: 'draft and profile are required.' }, { status: 400 });
    const clipUrl = typeof body.clipUrl === 'string' ? body.clipUrl : null;

    const plan = await planOf(req, userId);
    // Bookkeeping never stops an export: if usage can't be recorded, it's logged and the render goes ahead (watermarked when free).
    const use = await takeUsage(userId, 'export', plan, clientOf(req)).catch((e) => { console.error('[reel/render] could not record usage', e); return null; });
    if (use && !use.ok) return limitResponse(use, 'exports');
    if (plan === 'free') draft.doc.watermark = true;

    const enc = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
            let open = true;
            const send = (o: object) => { if (open) { try { controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`)); } catch { open = false; } } };
            const status: ExportStatus = { step: 'start', frame: 0, frames: 0 };
            const began = Date.now();
            const beat = setInterval(() => send({ beat: { ...status, s: Math.round((Date.now() - began) / 1000), mb: Math.round(process.memoryUsage().rss / 1048576), machine: machineMb() } }), 1000);
            try {
                const out = await exportReel(
                    { userId, reelId, draft, profile, clipUrl },
                    (stage) => send({ stage }),
                    (progress) => send({ progress: Math.round(progress * 1000) / 1000 }),
                    req.signal,
                    status,
                );
                send({ done: true, ...out });
                if (use?.ok) finishUsage(use.id);
            } catch (e) {
                if (!req.signal.aborted) console.error('[reel/render]', e);
                // A reel that never got made doesn't use up an export.
                if (use?.ok) await refundUsage(use.id, 'error');
                // A named step goes back too, so a report says what broke without the logs (it carries no secrets: ffmpeg's last words and a /tmp path at most).
                send({ error: e instanceof ExportRefused ? e.message : `The render stopped (${e instanceof ExportFailed ? e.message : e instanceof Error ? e.message.slice(0, 160) : 'unknown'}). Try again in a moment.` });
            } finally {
                clearInterval(beat);
                open = false;
                try { controller.close(); } catch { /* already closed */ }
            }
        },
    });
    return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
}
