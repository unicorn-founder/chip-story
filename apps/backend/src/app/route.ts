// app/route.ts
//
// Root of the API host (api.chipsstory.com). The marketing site moved to its
// own app, so `/` here would otherwise be a bare 404 — which reads like an
// outage to anyone who pastes the hostname into a browser. A small index that
// names the service and points at the docs is friendlier and costs nothing.

import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

const PORTAL_URL = process.env.NEXT_PUBLIC_PORTAL_URL ?? 'https://portal.chipsstory.com';

export function GET() {
    return NextResponse.json(
        {
            service: 'chips-story-api',
            versions: ['v1'],
            endpoints: {
                count: 'POST /api/v1/count',
            },
            documentation: `${PORTAL_URL}/docs`,
            portal: PORTAL_URL,
        },
        {
            // Static enough to cache at the edge; nothing here is per-caller.
            headers: { 'Cache-Control': 'public, max-age=300' },
        }
    );
}
