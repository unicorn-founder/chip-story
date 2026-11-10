// src/app/(editor)/reels/[id]/post/[platform]/route.ts
//
// Ready to post's Send to TikTok, Upload as a Short and Connect Instagram, for
// when the directPosting flag (lib/flags.ts) is on. Posting needs a developer
// app and OAuth with each platform, which don't exist yet, so this answers 501
// Not Implemented — honestly, rather than pretending the reel went anywhere.
// With the flag off the route doesn't exist.
//
//   POST { action: 'send' | 'upload' | 'connect' } → 501 { error }

import { isEnabled } from '@/lib/flags';
import { getUser } from '@/lib/supabase/server';
import { PLATFORM_NAME, type Platform } from '@/components/ui/primitives';

const PLATFORMS: Platform[] = ['tiktok', 'youtube', 'instagram'];

export async function POST(_request: Request, ctx: RouteContext<'/reels/[id]/post/[platform]'>) {
    const { platform } = await ctx.params;
    if (!isEnabled('directPosting') || !PLATFORMS.includes(platform as Platform)) return Response.json({ error: 'Not found' }, { status: 404 });
    if (!(await getUser())) return Response.json({ error: 'Signed out' }, { status: 401 });
    return Response.json(
        { error: `Posting to ${PLATFORM_NAME[platform as Platform]} from the web isn’t ready yet. Download the reel and upload it in the app.` },
        { status: 501 },
    );
}
