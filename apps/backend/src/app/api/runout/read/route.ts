// app/api/runout/read/route.ts
//
// Reads an all-in runout for the runout reel: hole cards, board, the moment
// each street turns face up, and exact equity per street. The app renders the
// overlay and composites the video on-device; this route never sees the video,
// only a frame mosaic the client built from it (see app/lib/runout/read-runout).
//
//   POST { mosaicUrl, fps, cols, frameCount, jobId?, notify? }
//   `notify`: the app has a push token and wants a push when the read is done
//   (lib/push.ts) — it can't post its own once iOS has suspended it.
//   With the eval key, also { model, overviewModel, zoomModel, zoom, effort } to
//   A/B the reader without a restart.
//
// Streams NDJSON, like /api/chips/scan:
//   { phase:"frames", frameCount }
//   { phase:"overview", frames }                 after the first model call
//   { phase:"result", near, far, board, sure, reveals, equity, flags, ... }
//   { phase:"error", error }
//
// `equity` is null until all nine cards are known. When the user corrects a
// card on the confirm screen the app recomputes equity itself — equity.ts has
// no dependencies for exactly that reason — rather than calling back here.
//
// Auth: the app's Supabase session (Authorization: Bearer <access_token>), or
// the eval secret in x-eval-key for scripts/runout-read.mjs.

import { NextRequest, after } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { readRunout } from '@/app/lib/runout/read-runout';
import { runout, CardCode } from '@/app/lib/runout/equity';
import { pushToUser } from '@/app/lib/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Three sequential vision calls of up to 90s each (read-runout's CALL_TIMEOUT_MS),
// unlike the scan route's concurrent per-stack reads. 300 is the most Vercel
// allows on every plan with fluid compute; a read that needs longer has failed
// anyway.
export const maxDuration = 300;

const FETCH_TIMEOUT_MS = 15_000;
/** A 6 fps, 480px-wide mosaic of a 30s clip is ~5MB at JPEG q80. */
const MAX_MOSAIC_BYTES = 20 * 1024 * 1024;
const MAX_FRAMES = 300;

function assertAllowedUrl(rawUrl: string): URL {
    let url: URL;
    try { url = new URL(rawUrl); } catch { throw new Error('Invalid mosaicUrl.'); }
    if (url.protocol !== 'https:') throw new Error('mosaicUrl must use https.');
    const projectUrl = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
    const allowedHost = projectUrl ? new URL(projectUrl).host : null;
    if (allowedHost) { if (url.host !== allowedHost) throw new Error('mosaicUrl host not allowed.'); }
    else if (!url.host.endsWith('.supabase.co')) throw new Error('mosaicUrl host not allowed.');
    if (!url.pathname.startsWith('/storage/v1/object/')) throw new Error('mosaicUrl must point to a Supabase Storage object.');
    return url;
}

async function fetchMosaic(url: URL): Promise<Buffer> {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Failed to fetch mosaic (${res.status}).`);
    if (!(res.headers.get('content-type') ?? '').startsWith('image/')) throw new Error('mosaicUrl did not return an image.');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > MAX_MOSAIC_BYTES) throw new Error('Mosaic exceeds maximum size.');
    return buf;
}

/** The signed-in user's id, or null when the bearer token is missing or invalid. */
async function signedInUser(req: NextRequest): Promise<string | null> {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
    if (!m) return null;
    const { data, error } = await getSupabaseAdmin().auth.getUser(m[1]);
    return !error && data.user ? data.user.id : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Keeps a read's outcome for the app to collect (table runout_reads): iOS
 * suspends the app soon after it leaves the foreground, which drops the stream
 * while the read carries on here. Called with no outcome as the read starts, a
 * row with neither result nor error tells the app this server has the read even
 * if it never saw an answer. A failure to store is logged, never thrown.
 */
async function keep(jobId: string | null, userId: string | null, outcome: { result?: unknown; error?: string }) {
    if (!jobId || !userId) return;
    const { error } = await getSupabaseAdmin().from('runout_reads').upsert({
        job_id: jobId, user_id: userId, result: outcome.result ?? null, error: outcome.error ?? null,
    });
    if (error) console.error('[runout/read] could not keep the read', error.message);
}

export async function POST(req: NextRequest) {
    const evalCaller = evalAuthed(req);
    const userId = evalCaller ? null : await signedInUser(req);
    if (!evalCaller && !userId) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await req.json().catch(() => ({}));
    const { mosaicUrl } = body;
    const jobId = typeof body.jobId === 'string' && UUID.test(body.jobId) ? body.jobId : null;
    const fps = Number(body.fps), cols = Number(body.cols), frameCount = Number(body.frameCount);

    // When the read is done, tell the user's devices: by then the app may be
    // suspended or closed. Runs after the response, which ends early when the
    // app goes away mid-read; it waits for the outcome either way.
    let settle: (ok: boolean) => void = () => {};
    const outcome = new Promise<boolean>((resolve) => { settle = resolve; });
    if (body.notify === true && userId && jobId) {
        after(async () => {
            const ok = await outcome;
            await pushToUser(userId, ok
                ? { title: 'Your hand reel is ready', body: 'The cards are read. Check them and post it.', data: { url: '/hand/reading', draftId: jobId } }
                : { title: 'We couldn’t read that clip', body: 'Open Poker Creator to try again or fill in the cards.', data: { url: '/hand/reading', draftId: jobId } });
        });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
            // The app may be gone (suspended in the background): the read still
            // finishes and is kept, it just stops streaming.
            let open = true;
            const send = (o: unknown) => {
                if (!open) return;
                try { controller.enqueue(encoder.encode(JSON.stringify(o) + '\n')); } catch { open = false; }
            };
            const close = () => { if (open) { open = false; try { controller.close(); } catch { /* already closed */ } } };
            // Started: the app may never get an answer to this request (suspended while waiting).
            await keep(jobId, userId, {});
            try {
                if (!mosaicUrl) throw new Error('mosaicUrl is required.');
                if (!(fps > 0 && fps <= 30)) throw new Error('fps must be between 0 and 30.');
                if (!Number.isInteger(cols) || cols < 1) throw new Error('cols must be a positive integer.');
                if (!Number.isInteger(frameCount) || frameCount < 2 || frameCount > MAX_FRAMES) {
                    throw new Error(`frameCount must be an integer between 2 and ${MAX_FRAMES}.`);
                }

                const mosaic = await fetchMosaic(assertAllowedUrl(mosaicUrl));
                send({ phase: 'frames', frameCount });

                // Model and zoom overrides are for the eval scripts only; app users get the defaults.
                const opts = evalCaller ? {
                    model: typeof body.model === 'string' ? body.model : undefined,
                    overviewModel: typeof body.overviewModel === 'string' ? body.overviewModel : undefined,
                    zoomModel: typeof body.zoomModel === 'string' ? body.zoomModel : undefined,
                    zoom: typeof body.zoom === 'boolean' ? body.zoom : undefined,
                    effort: ['low', 'medium', 'high'].includes(body.effort) ? body.effort : undefined,
                } : {};
                const read = await readRunout(mosaic, { fps, cols, frameCount }, (phase, detail) => {
                    if (phase === 'overview') send({ phase: 'overview', frames: detail?.frames });
                    if (phase === 'zoom') send({ phase: 'zoom', crops: detail?.crops });
                }, opts);

                const known = (cs: (CardCode | null)[]): cs is CardCode[] => cs.every((c) => c !== null);
                const distinct = new Set([...read.near, ...read.far, ...read.board]).size === 9;
                let equity = null;
                if (known(read.near) && known(read.far) && known(read.board) && distinct) {
                    // near = a, far = b. The app maps near to "me" by default.
                    const r = runout(read.near, read.far, read.board);
                    equity = {
                        streets: r.streets.map((s) => ({
                            street: s.street, near: s.display[0], far: s.display[1],
                            exact: { near: s.equity.a, far: s.equity.b },
                        })),
                        winner: r.winner === 'a' ? 'near' : r.winner === 'b' ? 'far' : 'split',
                        nearHand: r.handA,
                        farHand: r.handB,
                    };
                }

                const result = { phase: 'result', ...read, equity };
                await keep(jobId, userId, { result });
                send(result);
                close();
                settle(true);
            } catch (e) {
                console.error('[runout/read]', e);
                const message = e instanceof Error ? e.message : 'Unknown error';
                await keep(jobId, userId, { error: message });
                send({ phase: 'error', error: message });
                close();
                settle(false);
            }
        },
        // The app went away mid-read: stop streaming, keep reading.
        cancel() { /* start() carries on and keeps the outcome */ },
    });

    return new Response(stream, {
        headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' },
    });
}
