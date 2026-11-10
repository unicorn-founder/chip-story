// src/app/(editor)/reels/[id]/ready/page.tsx
//
// Ready to post (Figma 233:512): the export, its file facts, Download, a share
// link, and a caption per platform. Signed URLs come from here, on the
// server: one to play (an hour), one to download with a filename, and a
// share link that works for seven days. A reel that was never exported has
// nothing to show and goes back to the editor.

import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getReel, listReels, signedUrl } from '@/lib/data/reels';
import { getProfile } from '@/lib/data/profile';
import { createClient } from '@/lib/supabase/server';
import { isDemo } from '@/lib/demo';
import { allFlags } from '@/lib/flags';
import { captionsFor } from '@/lib/reel/hand';
import { reelLength } from '@/lib/reel/render';
import { ReadyView } from '@/components/editor/ReadyView';

export const metadata: Metadata = { title: 'Ready to post' };

const WEEK = 7 * 24 * 3600;

/** Monday 00:00 UTC of this week, as an ISO string. */
function weekStart(): string {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString();
}

function fileName(title: string, ext: string): string {
    const slug = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return `${slug || 'reel'}.${ext}`;
}

export default async function ReadyPage(props: PageProps<'/reels/[id]/ready'>) {
    const { id } = await props.params;
    const draft = await getReel(id);
    if (!draft) notFound();
    if (!draft.exportPath) redirect(`/reels/${id}/edit`);
    const path = draft.exportPath;
    const ext = (path.split('.').pop() ?? 'mp4').toLowerCase();

    let playUrl: string | null = null, downloadUrl: string | null = null, shareUrl: string | null = null, size: number | null = null;
    if (!isDemo()) {
        const supabase = await createClient();
        const bucket = supabase.storage.from('reel-exports');
        [playUrl, shareUrl, downloadUrl, size] = await Promise.all([
            signedUrl('reel-exports', path, 3600),
            signedUrl('reel-exports', path, WEEK),
            bucket.createSignedUrl(path, 3600, { download: fileName(draft.title, ext) }).then((r) => r.data?.signedUrl ?? null),
            bucket.info(path).then((r) => r.data?.size ?? null).catch(() => null),
        ]);
    }

    const since = weekStart();
    const [{ reels }, profile] = await Promise.all([listReels({ limit: 200 }), getProfile()]);
    const thisWeek = reels.filter((r) => r.exportedAt && r.exportedAt >= since).length;
    const written = captionsFor(draft);
    const flags = allFlags();

    return (
        <ReadyView
            reelId={draft.id}
            title={draft.title}
            playUrl={playUrl}
            downloadUrl={downloadUrl}
            shareUrl={shareUrl}
            format={ext === 'webm' ? 'WebM' : 'MP4'}
            duration={reelLength(draft, draft.clipDuration ?? 20, profile)}
            size={size}
            watermark={draft.doc.watermark}
            featureOk={draft.doc.featureOk ?? false}
            captions={{ tiktok: draft.captions.tiktok ?? written.tiktok, youtube: draft.captions.youtube ?? written.youtube, instagram: draft.captions.instagram ?? written.instagram }}
            posts={draft.posts}
            directPosting={flags.directPosting}
            sendToPhone={flags.sendToPhone}
            weekCount={Math.max(1, thisWeek)}
            demo={isDemo()}
        />
    );
}
