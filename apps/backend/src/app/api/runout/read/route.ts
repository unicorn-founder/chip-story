// app/api/runout/read/route.ts
//
// Reads an all-in runout for the runout reel: hole cards, board, the moment
// each street turns face up, and exact equity per street. The app renders the
// overlay and composites the video on-device; this route never sees the video,
// only a frame mosaic the client built from it (see app/lib/runout/read-runout).
//
//   POST { mosaicUrl, fps, cols, frameCount, jobId?, notify?, lang? }
//   `notify`: the app has a push token and wants a push when the read is done
//   (lib/push.ts) — it can't post its own once iOS has suspended it.
//   `lang`: the app's language, which that push is written in (en, de, es,
//   it, fr or pt; English for anything else).
//   With the eval key, also { model, overviewModel, zoomModel, zoom, effort,
//   verifyCrops } to A/B the reader without a restart.
//
// Hands: `near`, `far`, and `others` for each further face-up hand (a
// three-way all-in); equity covers all of them, in that order.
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
//
// A signed-in user's read is recorded in ai_usage (kind 'reel') as it starts
// and its gateway cost filled in when it ends, failed reads included; a 429
// once the plan's limit is reached (app/lib/usage.ts: Free gets FREE_READS per
// account; Pro LIMIT_REELS_PER_MONTH, 20 a month). Eval-key reads
// aren't recorded. A read the user cancels (/api/runout/cancel) stops within a
// couple of seconds, gets its use back and sends no push (app/lib/runout/cancel).

import { NextRequest, after } from 'next/server';
import { getSupabaseAdmin } from '@/app/lib/supabase';
import { evalAuthed } from '@/app/lib/eval-auth';
import { newReadUsage, readRunout } from '@/app/lib/runout/read-runout';
import { runoutMulti, CardCode } from '@/app/lib/runout/equity';
import { pushToUser } from '@/app/lib/push';
import { clientOf, planOf } from '@/app/lib/plan';
import { costUsage, limitResponse, refundUsage, takeUsage } from '@/app/lib/usage';
import { ReadCancelled, wasCancelled, watchCancel } from '@/app/lib/runout/cancel';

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

/** The push when a read is done, in each language the app speaks (as its own local notification says it). */
const PUSH = {
    en: {
        ready: { title: 'Your hand reel is ready', body: 'The cards are read. Check them and post it.' },
        failed: { title: 'We couldn’t read that clip', body: 'Open Poker Creator to try again or fill in the cards.' },
    },
    de: {
        ready: { title: 'Dein Hand-Reel ist fertig', body: 'Die Karten sind gelesen. Prüf sie und poste es.' },
        failed: { title: 'Wir konnten den Clip nicht lesen', body: 'Öffne Poker Creator, um es noch mal zu versuchen oder die Karten einzutragen.' },
    },
    es: {
        ready: { title: 'Tu reel de la mano está listo', body: 'Ya leímos las cartas. Revísalas y publícalo.' },
        failed: { title: 'No pudimos leer ese clip', body: 'Abre Poker Creator para intentarlo de nuevo o rellenar las cartas.' },
    },
    it: {
        ready: { title: 'Il tuo reel della mano è pronto', body: 'Le carte sono state lette. Controllale e pubblicalo.' },
        failed: { title: 'Non siamo riusciti a leggere quel clip', body: 'Apri Poker Creator per riprovare o inserire le carte.' },
    },
    fr: {
        ready: { title: 'Ton reel de la main est prêt', body: 'Les cartes sont lues. Vérifie-les et publie-le.' },
        failed: { title: 'Impossible de lire ce clip', body: 'Ouvre Poker Creator pour réessayer ou saisir les cartes.' },
    },
    pt: {
        ready: { title: 'Seu reel da mão está pronto', body: 'As cartas foram lidas. Confira e poste.' },
        failed: { title: 'Não conseguimos ler esse clipe', body: 'Abra o Poker Creator para tentar de novo ou preencher as cartas.' },
    },
} as const;

type PushLang = keyof typeof PUSH;
const PUSH_LANGS = Object.keys(PUSH) as PushLang[];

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
    const lang: PushLang = PUSH_LANGS.includes(body.lang) ? body.lang : 'en';

    // Bookkeeping never stops a read: if usage can't be recorded, it's logged and the read goes ahead.
    const use = userId ? await takeUsage(userId, 'reel', await planOf(req, userId), clientOf(req)).catch((e) => { console.error('[runout/read] could not record usage', e); return null; }) : null;
    if (use && !use.ok) return limitResponse(use, 'hand reels this month');
    const usage = newReadUsage();

    // When the read is done, tell the user's devices: by then the app may be
    // suspended or closed. Runs after the response, which ends early when the
    // app goes away mid-read; it waits for the outcome either way. A cancelled
    // read (null) tells nobody.
    let settle: (ok: boolean | null) => void = () => {};
    const outcome = new Promise<boolean | null>((resolve) => { settle = resolve; });
    if (body.notify === true && userId && jobId) {
        after(async () => {
            const ok = await outcome;
            if (ok === null) return;
            await pushToUser(userId, { ...PUSH[lang][ok ? 'ready' : 'failed'], data: { url: '/hand/reading', draftId: jobId } });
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
            const stop = new AbortController();
            let unwatch = () => {};
            let cancelled = false;
            let failed = false;
            try {
                // Cancelled before it got here: the cancel can overtake the request.
                if (jobId && await wasCancelled(jobId)) throw new ReadCancelled();
                // Started: the app may never get an answer to this request (suspended while waiting).
                await keep(jobId, userId, {});
                if (jobId && userId) unwatch = watchCancel(jobId, stop);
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
                    verifyCrops: typeof body.verifyCrops === 'boolean' ? body.verifyCrops : undefined,
                    usage,
                    signal: stop.signal,
                } : { usage, signal: stop.signal };
                const read = await readRunout(mosaic, { fps, cols, frameCount }, (phase, detail) => {
                    if (phase === 'overview') send({ phase: 'overview', frames: detail?.frames });
                    if (phase === 'zoom') send({ phase: 'zoom', crops: detail?.crops });
                }, opts);

                const known = (cs: (CardCode | null)[]): cs is CardCode[] => cs.every((c) => c !== null);
                // Every face-up hand: near, far, then the others. A further hand
                // with a card missing leaves equity to the app, like near or far.
                const hands = [read.near, read.far, ...read.others.map((x) => x.cards)];
                const cards = [...hands.flat(), ...read.board];
                let equity = null;
                if (hands.every(known) && known(read.board) && new Set(cards).size === cards.length) {
                    // Index 0 = near, 1 = far, 2+ = others. The app maps near to "me" by default.
                    const r = runoutMulti(hands as CardCode[][], read.board);
                    const name = (i: number) => (i === 0 ? 'near' : i === 1 ? 'far' : 'other');
                    equity = {
                        streets: r.streets.map((s) => ({
                            street: s.street, near: s.display[0], far: s.display[1], others: s.display.slice(2),
                            exact: { near: s.pct[0], far: s.pct[1], others: s.pct.slice(2) },
                        })),
                        // 'other' when a further hand wins alone; `winners` says which.
                        winner: r.winners.length > 1 ? 'split' : name(r.winners[0]),
                        winners: r.winners,
                        nearHand: r.names[0],
                        farHand: r.names[1],
                        otherHands: r.names.slice(2),
                    };
                }

                const result = { phase: 'result', ...read, equity };
                // Cancelled as it finished: the mark stays, the result is dropped.
                if (stop.signal.aborted) throw new ReadCancelled();
                await keep(jobId, userId, { result });
                send(result);
                close();
                settle(true);
            } catch (e) {
                if (e instanceof ReadCancelled || stop.signal.aborted) {
                    // The row keeps its cancelled mark; the app has stopped listening.
                    cancelled = true;
                    close();
                    settle(null);
                    return;
                }
                console.error('[runout/read]', e);
                failed = true;
                const message = e instanceof Error ? e.message : 'Unknown error';
                await keep(jobId, userId, { error: message });
                send({ phase: 'error', error: message });
                close();
                settle(false);
            } finally {
                unwatch();
                if (use?.ok) await (cancelled ? refundUsage(use.id, 'cancelled') : costUsage(use.id, usage.costUsd, failed ? 'error' : 'ok'));
            }
        },
        // The app went away mid-read: stop streaming, keep reading.
        cancel() { /* start() carries on and keeps the outcome */ },
    });

    return new Response(stream, {
        headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform' },
    });
}
