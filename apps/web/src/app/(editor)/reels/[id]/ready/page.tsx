// src/app/(editor)/reels/[id]/ready/page.tsx
//
// Your reel is ready (Figma 233:512): the export, its file facts and Download.
// Signed URLs come from here, on the server: one to play and one to download
// with a filename, each good for an hour. A reel that was never exported has
// nothing to show and goes back to the editor.
//
// It also reads, from the User-Agent, whether it's open on a phone and in
// which in-app browser (lib/in-app-browser.ts), so the save button is the one
// that works there on the first paint (components/editor/SaveVideo.tsx).
// Outside production ?inapp=tiktok (or tiktok-android, instagram…) stands in
// for the User-Agent, to check those screens in a desktop browser.

import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getReel, signedUrl } from '@/lib/data/reels';
import { getProfile } from '@/lib/data/profile';
import { createClient } from '@/lib/supabase/server';
import { getViewerPro } from '@/lib/session';
import { isDemo } from '@/lib/demo';
import { reelLength } from '@/lib/reel/render';
import { detectInApp } from '@/lib/in-app-browser';
import { ReadyView } from '@/components/editor/ReadyView';

export const metadata: Metadata = { title: 'Your reel is ready' };

function fileName(title: string, ext: string): string {
    const slug = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return `${slug || 'reel'}.${ext}`;
}

export default async function ReadyPage(props: PageProps<'/reels/[id]/ready'>) {
    const [{ id }, sp, head] = await Promise.all([props.params, props.searchParams, headers()]);
    const draft = await getReel(id);
    if (!draft) notFound();
    const ua = head.get('user-agent');
    const { app, android } = detectInApp(ua, typeof sp.inapp === 'string' ? sp.inapp : null);
    const mobile = /iPhone|iPad|iPod|Android|Mobile/i.test(ua ?? '') || app != null;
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
            fileName={fileName(draft.title, ext)}
            inApp={app}
            android={android}
            mobile={mobile}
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
