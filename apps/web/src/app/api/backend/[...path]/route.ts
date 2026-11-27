// src/app/api/backend/[...path]/route.ts
//
// The browser's way to the backend (api.chipsstory.com). The backend sends no
// CORS headers, so a page on app.pokercreator.ai can't call it directly; this
// route calls it server to server with the signed-in user's Supabase token,
// exactly as the mobile app does, and streams the answer back unchanged (the
// read and the stack scan answer in NDJSON as they go).
//
// Only the routes the web app uses are allowed through. Every one of them
// checks the token itself and meters its own usage (apps/backend lib/usage.ts).
// Every call says it comes from the web (x-pc-client: web): the backend holds a
// Free web account to the web's Free limits, and answers `usage` with them.
//
// A guest (app/try) gets only what trying the studio needs: a hand read, a
// told hand, Ask, and their usage. Anything else answers 403 with `account: true` and words
// that offer a free account; the backend turns guests away from those routes
// too (apps/backend app/lib/user-auth.ts), this just says it kindly.
//
// Each call also counts as a studio event (lib/analytics.ts) with how it went.
// A streamed answer (a read, an export) counts as "ok" once the backend takes
// it on; it can still fail in the stream.

import { type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { backendUrl } from '@/lib/backend';
import { trackServer } from '@/lib/analytics-server';
import type { CallResult } from '@/lib/analytics';

export const runtime = 'nodejs';
// A read takes up to a few minutes; the stream has to stay open that long.
export const maxDuration = 300;

// hand/replay reads a told hand for a table replay: it meters as an Ask message
// on the backend and counts no studio event of its own.
// voice keeps or deletes the creator's own voice; voice/speak makes a voice-over in it (a drawing), voice/captions
// times a voice-over's words and voice/script writes one from the hand (each an Ask message).
const ALLOWED = new Set(['runout/read', 'hand/chat', 'hand/replay', 'hand/image', 'hand/animate', 'brand/chat', 'kits', 'chips/scan', 'reel/render', 'usage', 'voice', 'voice/speak', 'voice/captions', 'voice/script']);

/** What a guest may call. */
const GUEST_ROUTES = new Set(['runout/read', 'hand/replay', 'hand/chat', 'usage']);

function trackCall(route: string, result: CallResult, request: Request) {
    switch (route) {
        case 'runout/read': return trackServer('Hand Read', { result }, request);
        case 'reel/render': return trackServer('Reel Export', { result }, request);
        case 'hand/chat': return trackServer('Ask Sent', { result, where: 'reel' }, request);
        case 'brand/chat': return trackServer('Ask Sent', { result, where: 'end card' }, request);
        case 'hand/image': return trackServer('Drawing Made', { result, kind: 'picture' }, request);
        case 'hand/animate': return trackServer('Drawing Made', { result, kind: 'animation' }, request);
        case 'voice/speak': return trackServer('Drawing Made', { result, kind: 'voice-over' }, request);
        case 'kits': return trackServer('Style Created', { result }, request);
        case 'chips/scan': return trackServer('Stack Scanned', { result }, request);
    }
}

export async function POST(request: NextRequest, ctx: RouteContext<'/api/backend/[...path]'>) {
    const { path } = await ctx.params;
    const route = path.join('/');
    if (!ALLOWED.has(route)) return Response.json({ error: 'Not found' }, { status: 404 });

    const supabase = await createClient();
    const { data: { session } } = await supabase.auth.getSession();
    // getSession reads the cookie; getUser revalidates it before we vouch for it.
    const { data: { user } } = await supabase.auth.getUser();
    if (!session || !user) return Response.json({ error: 'Signed out' }, { status: 401 });
    if (user.is_anonymous && !GUEST_ROUTES.has(route)) {
        return Response.json({ error: 'Create a free account to use this. What you’ve made comes with you.', account: true, plan: 'guest' }, { status: 403 });
    }

    const upstream = await fetch(`${backendUrl()}/api/${route}${request.nextUrl.search}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, 'x-pc-client': 'web' },
        body: await request.text(),
        signal: request.signal,
    }).catch((e: unknown) => e as Error);

    if (upstream instanceof Error) {
        console.error(`[backend proxy] ${route}:`, upstream);
        if (!request.signal.aborted) trackCall(route, 'error', request);
        return Response.json({ error: 'Couldn’t reach the server. Try again in a moment.' }, { status: 502 });
    }
    trackCall(route, upstream.ok ? 'ok' : upstream.status === 429 ? 'limit' : 'error', request);
    return new Response(upstream.body, {
        status: upstream.status,
        headers: { 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json', 'Cache-Control': 'no-store' },
    });
}
