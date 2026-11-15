// app/lib/runout/cancel.ts
//
// Stopping a hand read the user cancelled (the X on the app's reading screen).
// /api/runout/cancel marks the read's row in runout_reads, the table the app
// collects outcomes from, with CANCELLED in `error`. The read route checks the
// row every couple of seconds: once it's marked it aborts the model call in
// flight, makes no further call, gives the use back and sends no push. The mark
// lives in `error` so no migration is needed; the app has dropped the draft by
// then and collects nothing, and /review shows the read as cancelled.

import { getSupabaseAdmin } from '@/app/lib/supabase';

export const CANCELLED = 'cancelled';

/** What a cancelled read throws, so the route can tell it from a failure. */
export class ReadCancelled extends Error {
    constructor() { super('The read was cancelled.'); }
}

/** Whether read `jobId` was cancelled. A failed lookup says no: a read is never stopped by mistake. */
export async function wasCancelled(jobId: string): Promise<boolean> {
    const { data } = await getSupabaseAdmin().from('runout_reads').select('error').eq('job_id', jobId).maybeSingle();
    return data?.error === CANCELLED;
}

/** Aborts `stop` once read `jobId` is cancelled, checking every two seconds until the returned function is called. */
export function watchCancel(jobId: string, stop: AbortController): () => void {
    const timer = setInterval(() => {
        void wasCancelled(jobId).then((c) => { if (c && !stop.signal.aborted) stop.abort(new ReadCancelled()); }, () => {});
    }, 2000);
    return () => clearInterval(timer);
}
