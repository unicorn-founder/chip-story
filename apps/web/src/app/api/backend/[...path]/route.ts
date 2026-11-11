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

import { type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { backendUrl } from '@/lib/backend';

export const runtime = 'nodejs';
// A read takes up to a few minutes; the stream has to stay open that long.
export const maxDuration = 300;

const ALLOWED = new Set(['runout/read', 'hand/chat', 'hand/image', 'hand/animate', 'brand/chat', 'kits', 'chips/scan', 'reel/render', 'usage']);

export async function POST(request: NextRequest, ctx: RouteContext<'/api/backend/[...path]'>) {
    const { path } = await ctx.params;
    const route = path.join('/');
    if (!ALLOWED.has(route)) return Response.json({ error: 'Not found' }, { status: 404 });

    const supabase = await createClient();
    const { data: { session } } = await supabase.auth.getSession();
    // getSession reads the cookie; getUser revalidates it before we vouch for it.
    const { data: { user } } = await supabase.auth.getUser();
    if (!session || !user) return Response.json({ error: 'Signed out' }, { status: 401 });

    const upstream = await fetch(`${backendUrl()}/api/${route}${request.nextUrl.search}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, 'x-pc-client': 'web' },
        body: await request.text(),
        signal: request.signal,
    }).catch((e: unknown) => e as Error);

    if (upstream instanceof Error) {
        console.error(`[backend proxy] ${route}:`, upstream);
        return Response.json({ error: 'Couldn’t reach the server. Try again in a moment.' }, { status: 502 });
    }
    return new Response(upstream.body, {
        status: upstream.status,
        headers: { 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json', 'Cache-Control': 'no-store' },
    });
}
