// app/api/reel/render/route.ts
//
// Exports a hand reel as MP4 (app/lib/reel-export), for the web editor and for
// the phone's table replays (the table alone, which the app lays its reel over).
//
//   POST { reelId, draft, profile, clipUrl, job?, notify?, lang? }  →  NDJSON, one line each:
//     { stage: 'prepare' | 'encode' | 'save' }
//     { progress: 0.42 }                       while encoding
//     { beat: { step, frame, frames, s, mb } } every second: if the function
//                                              is killed outright, the last one says where
//     { done: true, path, seconds, bytes }     stored in reel-exports
//     { error }                                and the stream ends
//
//   GET ?job=     →  where job `job` stands (app/lib/render-jobs JobState), 404 if unknown
//   DELETE ?job=  →  cancels job `job`: it stops within two seconds and gives its use back
//
// `draft` is the reel as the editor renders it (read, doc, clipDuration) and
// `profile` the brand it's drawn in, end card and kit included; the clip,
// pictures and sounds must be in our storage (or the web app's /audio). The
// web app records the stored path on the draft itself (markExported).
//
// Without `job`, closing the request stops the render (the web editor). With a
// `job` (a UUID the app makes) the render carries on without the request: iOS
// drops the app's connection soon after it goes to the background, and the
// render finishes anyway, keeps where it stands for GET to collect and stores
// its video in the job's folder (app/lib/render-jobs) instead of
// {uid}/{reelId}.mp4. Only DELETE stops it. With `notify`, a render that
// finishes after the app went away pushes to the user's devices (lib/push.ts),
// in `lang` (en, de, es, it, fr or pt; English for anything else).
//
// Before it starts the render takes one `export` use for the caller's plan and
// client (app/lib/usage.ts, app/lib/plan.ts): out of free exports, it answers a
// 429 JSON with `upgrade: true` instead of the stream. A free user's reel always
// carries the watermark, whatever the draft says. A render that fails or is
// stopped gives its use back.
//
// Auth: the app's Supabase session, or the eval secret with x-user-id.

import { NextRequest, after } from 'next/server';
import { readFileSync } from 'node:fs';
import { requestUser } from '@/app/lib/user-auth';
import { clientOf, planOf } from '@/app/lib/plan';
import { pushToUser } from '@/app/lib/push';
import { finishUsage, limitResponse, refundUsage, takeUsage } from '@/app/lib/usage';
import { ExportFailed, ExportRefused, exportReel, type ExportInput, type ExportStatus } from '@/app/lib/reel-export';
import { JOB_ID, RenderCancelled, cancelJob, jobFile, readJob, sweepJobs, wasCancelled, writeJob } from '@/app/lib/render-jobs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MAX_BODY = 400_000;

/** The push for a table drawn after the app went away: the app finishes the reel once it's open again. */
const PUSH = {
    en: { title: 'Your table is drawn', body: 'Open Poker Creator to finish the reel.' },
    de: { title: 'Dein Tisch ist fertig', body: 'Öffne Poker Creator, um das Reel fertigzustellen.' },
    es: { title: 'Tu mesa está lista', body: 'Abre Poker Creator para terminar el reel.' },
    it: { title: 'Il tuo tavolo è pronto', body: 'Apri Poker Creator per finire il reel.' },
    fr: { title: 'Ta table est prête', body: 'Ouvre Poker Creator pour terminer le reel.' },
    pt: { title: 'Sua mesa está pronta', body: 'Abra o Poker Creator para terminar o reel.' },
} as const;
type PushLang = keyof typeof PUSH;
const PUSH_LANGS = Object.keys(PUSH) as PushLang[];

/** Memory in use on the machine, ffmpeg's included, in MB (Linux only; null elsewhere). */
function machineMb(): number | null {
    try {
        const m = readFileSync('/proc/meminfo', 'utf8');
        const kb = (k: string) => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(m)?.[1] ?? NaN);
        const used = kb('MemTotal') - kb('MemAvailable');
        return Number.isFinite(used) ? Math.round(used / 1024) : null;
    } catch { return null; }
}

/** The caller and the job named in `?job=`, or the response refusing them. */
async function jobOf(req: NextRequest): Promise<{ userId: string; job: string } | Response> {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const job = req.nextUrl.searchParams.get('job');
    if (!job || !JOB_ID.test(job)) return Response.json({ error: 'job is required.' }, { status: 400 });
    return { userId, job };
}

export async function GET(req: NextRequest) {
    const who = await jobOf(req);
    if (who instanceof Response) return who;
    const s = await readJob(who.userId, who.job);
    return s
        ? Response.json(s, { headers: { 'Cache-Control': 'no-store' } })
        : Response.json({ error: 'No such render.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE(req: NextRequest) {
    const who = await jobOf(req);
    if (who instanceof Response) return who;
    try {
        await cancelJob(who.userId, who.job);
    } catch (e) {
        return Response.json({ error: e instanceof Error ? e.message : 'Could not cancel.' }, { status: 500 });
    }
    return Response.json({ ok: true });
}

export async function POST(req: NextRequest) {
    const userId = await requestUser(req);
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    const text = await req.text();
    if (text.length > MAX_BODY) return Response.json({ error: 'The reel is too large to send.' }, { status: 413 });
    let body: Partial<ExportInput> & { job?: unknown; notify?: unknown; lang?: unknown };
    try { body = JSON.parse(text); } catch { return Response.json({ error: 'Expected JSON.' }, { status: 400 }); }
    const { reelId, draft, profile } = body;
    if (typeof reelId !== 'string' || !/^[\w-]{1,64}$/.test(reelId)) return Response.json({ error: 'reelId is required.' }, { status: 400 });
    if (!draft?.doc || !Array.isArray(draft.doc.layers) || !profile) return Response.json({ error: 'draft and profile are required.' }, { status: 400 });
    const clipUrl = typeof body.clipUrl === 'string' ? body.clipUrl : null;
    const job = typeof body.job === 'string' && JOB_ID.test(body.job) ? body.job : null;
    const notify = body.notify === true;
    const lang: PushLang = PUSH_LANGS.includes(body.lang as PushLang) ? body.lang as PushLang : 'en';

    const plan = await planOf(req, userId);
    // Bookkeeping never stops an export: if usage can't be recorded, it's logged and the render goes ahead (watermarked when free).
    const use = await takeUsage(userId, 'export', plan, clientOf(req)).catch((e) => { console.error('[reel/render] could not record usage', e); return null; });
    if (use && !use.ok) return limitResponse(use, 'exports');
    if (plan === 'free') draft.doc.watermark = true;

    // Without a job, the request going away stops the render; with one, only a cancel does.
    const stop = new AbortController();
    if (!job) {
        if (req.signal.aborted) stop.abort();
        else req.signal.addEventListener('abort', () => stop.abort(), { once: true });
    }

    const enc = new TextEncoder();
    let work: Promise<void> = Promise.resolve();
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            work = (async () => {
                let open = true;
                const send = (o: object) => { if (open) { try { controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`)); } catch { open = false; } } };
                const status: ExportStatus = { step: 'start', frame: 0, frames: 0 };
                const began = Date.now();
                const beat = setInterval(() => send({ beat: { ...status, s: Math.round((Date.now() - began) / 1000), mb: Math.round(process.memoryUsage().rss / 1048576), machine: machineMb() } }), 1000);
                // A job says where it stands every two seconds and looks for a cancel as often, one at a time.
                let progress = 0;
                let ticking: Promise<void> = Promise.resolve();
                const tick = job ? setInterval(() => {
                    ticking = ticking.then(async () => {
                        if (await wasCancelled(userId, job)) { if (!stop.signal.aborted) stop.abort(); return; }
                        await writeJob(userId, job, { state: 'running', progress, at: Date.now() });
                    }).catch(() => {});
                }, 2000) : null;
                /** Stops the job's ticks and waits out the one in flight, so nothing lands after its outcome. */
                const settle = async () => { if (tick) { clearInterval(tick); await ticking; } };
                try {
                    if (job) {
                        // The cancel can overtake the request.
                        if (await wasCancelled(userId, job)) throw new RenderCancelled();
                        await writeJob(userId, job, { state: 'running', progress: 0, at: Date.now() });
                        void sweepJobs(userId).catch(() => {});
                    }
                    const out = await exportReel(
                        { userId, reelId, draft, profile, clipUrl, ...(job ? { path: jobFile(userId, job, 'mp4') } : {}) },
                        (stage) => send({ stage }),
                        (p) => { progress = p; send({ progress: Math.round(p * 1000) / 1000 }); },
                        stop.signal,
                        status,
                    );
                    await settle();
                    if (job) await writeJob(userId, job, { state: 'done', ...out, at: Date.now() });
                    send({ done: true, ...out });
                    if (use?.ok) finishUsage(use.id);
                    // The app went away mid-render: by now it may be suspended or closed.
                    if (job && notify && (!open || req.signal.aborted)) await pushToUser(userId, PUSH[lang]);
                } catch (e) {
                    await settle();
                    const stopped = e instanceof RenderCancelled || stop.signal.aborted;
                    if (!stopped) console.error('[reel/render]', e);
                    // A reel that never got made doesn't use up an export.
                    if (use?.ok) await refundUsage(use.id, stopped ? 'cancelled' : 'error');
                    // A named step goes back too, so a report says what broke without the logs (it carries no secrets: ffmpeg's last words and a /tmp path at most).
                    const error = e instanceof ExportRefused ? e.message : `The render stopped (${e instanceof ExportFailed ? e.message : e instanceof Error ? e.message.slice(0, 160) : 'unknown'}). Try again in a moment.`;
                    if (job) await writeJob(userId, job, stopped ? { state: 'cancelled', at: Date.now() } : { state: 'error', error, at: Date.now() });
                    send({ error });
                } finally {
                    clearInterval(beat);
                    open = false;
                    try { controller.close(); } catch { /* already closed */ }
                }
            })();
        },
        // The caller went away: without a job req.signal has stopped the render; with one it carries on (work).
        cancel() { /* nothing to do here */ },
    });
    // A job outlives its request: the function stays up until the render is done (at most maxDuration).
    if (job) after(() => work);
    return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
}
