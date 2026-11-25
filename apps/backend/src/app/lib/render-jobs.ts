// app/lib/render-jobs.ts
//
// A render the app may stop listening to. iOS drops the phone's connection
// soon after it leaves the foreground, so /api/reel/render carries a `job`
// through without it: where it stands is kept in reel-exports, in
// {uid}/render-jobs/{job}.json, for the app to collect when it's back
// (GET /api/reel/render?job=), and the video goes beside it as {job}.mp4. A
// cancel is a third file, {job}.cancel, which the render looks for every couple
// of seconds, so it reaches whichever instance is rendering. All of it under
// the user's own folder, where the app may read and delete (the bucket's
// policies); the bucket takes JSON for these since
// supabase/app/migrations/20261125120000_reel_exports_render_jobs.sql. A
// user's job files older than a day go as their next job starts, an uncollected
// video too.

import { getSupabaseAdmin } from '@/app/lib/supabase';

export const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type JobState =
    | { state: 'running'; progress: number; at: number }
    | { state: 'done'; path: string; seconds: number; bytes: number; at: number }
    | { state: 'error'; error: string; at: number }
    | { state: 'cancelled'; at: number };

/** What a cancelled job throws, so the route can tell it from a failure. */
export class RenderCancelled extends Error {
    constructor() { super('The render was cancelled.'); }
}

/** A running job unheard of for this long was killed outright (out of time or memory): it says so itself every two seconds. */
const STALE_MS = 30_000;
const DAY_MS = 86_400_000;

const bucket = () => getSupabaseAdmin().storage.from('reel-exports');
const dirOf = (userId: string) => `${userId}/render-jobs`;

/** Where job `job`'s state, video or cancel mark lives in reel-exports. */
export function jobFile(userId: string, job: string, ext: 'json' | 'mp4' | 'cancel'): string {
    return `${dirOf(userId)}/${job}.${ext}`;
}

/** Keeps where the job stands. A failure to store is logged, never thrown: the render matters more. */
export async function writeJob(userId: string, job: string, s: JobState): Promise<void> {
    const { error } = await bucket().upload(jobFile(userId, job, 'json'), JSON.stringify(s), { upsert: true, contentType: 'application/json', cacheControl: '0' });
    if (error) console.error('[render-jobs] could not keep the job', error.message);
}

/** Where the job stands, a silent one as failed; null for a job this server never heard of. */
export async function readJob(userId: string, job: string): Promise<JobState | null> {
    const { data, error } = await bucket().download(jobFile(userId, job, 'json'));
    if (error || !data) return null;
    try {
        const s = JSON.parse(await data.text()) as JobState;
        return s.state === 'running' && Date.now() - s.at > STALE_MS ? { state: 'error', error: 'The render stopped.', at: s.at } : s;
    } catch {
        return null;
    }
}

/** Marks the job cancelled: the render stops at its next look (within two seconds) or as it starts. */
export async function cancelJob(userId: string, job: string): Promise<void> {
    const { error } = await bucket().upload(jobFile(userId, job, 'cancel'), JSON.stringify({ cancelled: true, at: Date.now() }), { upsert: true, contentType: 'application/json', cacheControl: '0' });
    if (error) throw new Error(`Couldn’t cancel the render: ${error.message}`);
}

/** Whether the job was cancelled. A failed lookup says no: a render is never stopped by mistake. */
export async function wasCancelled(userId: string, job: string): Promise<boolean> {
    const { data } = await bucket().list(dirOf(userId), { search: `${job}.cancel`, limit: 1 });
    return !!data?.some((f) => f.name === `${job}.cancel`);
}

/** Removes the user's job files older than a day. Logged, never thrown. */
export async function sweepJobs(userId: string): Promise<void> {
    const { data, error } = await bucket().list(dirOf(userId), { limit: 1000 });
    if (error) { console.error('[render-jobs] could not list old jobs', error.message); return; }
    const old = (data ?? [])
        .filter((f) => f.id && Date.now() - Date.parse(f.updated_at ?? f.created_at ?? '') > DAY_MS)
        .map((f) => `${dirOf(userId)}/${f.name}`);
    if (!old.length) return;
    const { error: removeError } = await bucket().remove(old);
    if (removeError) console.error('[render-jobs] could not remove old jobs', removeError.message);
}
