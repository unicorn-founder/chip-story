// src/app/(editor)/reels/[id]/ready/page.tsx
//
// Your reel is ready (Figma 233:512): the export, its file facts and Download.
// Signed URLs come from here, on the server: one to play and one to download
// with a filename, each good for an hour. A reel that was never exported has
// nothing to show and goes back to the editor.

import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getReel, signedUrl } from '@/lib/data/reels';
import { getProfile } from '@/lib/data/profile';
import { createClient } from '@/lib/supabase/server';
import { getViewerPro } from '@/lib/session';
import { isDemo } from '@/lib/demo';
import { reelLength } from '@/lib/reel/render';
import { ReadyView } from '@/components/editor/ReadyView';

export const metadata: Metadata = { title: 'Your reel is ready' };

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

    let playUrl: string | null = null, downloadUrl: string | null = null, size: number | null = null;
    if (!isDemo()) {
        const supabase = await createClient();
        const bucket = supabase.storage.from('reel-exports');
        [playUrl, downloadUrl, size] = await Promise.all([
            signedUrl('reel-exports', path, 3600),
            bucket.createSignedUrl(path, 3600, { download: fileName(draft.title, ext) }).then((r) => r.data?.signedUrl ?? null),
            bucket.info(path).then((r) => r.data?.size ?? null).catch(() => null),
        ]);
    }

    const [profile, pro] = await Promise.all([getProfile(), getViewerPro()]);

    return (
        <ReadyView
            reelId={draft.id}
            title={draft.title}
            playUrl={playUrl}
            downloadUrl={downloadUrl}
            format={ext === 'webm' ? 'WebM' : 'MP4'}
            duration={reelLength(draft, draft.clipDuration ?? 20, profile)}
            size={size}
            watermark={pro ? draft.doc.watermark : true}
            featureOk={draft.doc.featureOk ?? false}
            demo={isDemo()}
            pro={pro}
        />
    );
}
