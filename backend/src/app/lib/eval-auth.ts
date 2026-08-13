// app/lib/eval-auth.ts
//
// Shared-secret gate for /eval and /api/eval/*. Separate header and env var
// from the /review tooling so the two can be handed out independently, but
// falls back to REVIEW_SECRET so the harness works before EVAL_SECRET is set
// anywhere.
import { NextRequest } from 'next/server';

export function evalSecret(): string | null {
    return process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET ?? null;
}

export function evalAuthed(req: NextRequest): boolean {
    const secret = evalSecret();
    return !!secret && req.headers.get('x-eval-key') === secret;
}
