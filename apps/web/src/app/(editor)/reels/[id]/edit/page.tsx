// src/app/(editor)/reels/[id]/edit/page.tsx
//
// The reel editor (Figma "Web app — Studio (draft)" → Editor, 231:360). The
// server reads the draft, the creator profile the reel is signed with (and the
// style kit its end card is drawn in, when the card names one) and a signed
// URL for the clip; everything after that is the client editor
// (components/editor/Editor.tsx), which saves back through ../../../actions.ts.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getReel, signedUrl } from '@/lib/data/reels';
import { getProfile, listKits } from '@/lib/data/profile';
import { designFor } from '@/lib/reel/end-card';
import { getViewer } from '@/lib/session';
import { isDemo } from '@/lib/demo';
import { Editor, type EditorProfile } from '@/components/editor/Editor';

export async function generateMetadata(props: PageProps<'/reels/[id]/edit'>): Promise<Metadata> {
    const { id } = await props.params;
    const draft = await getReel(id);
    return { title: draft ? draft.title : 'Editor' };
}

export default async function EditPage(props: PageProps<'/reels/[id]/edit'>) {
    const { id } = await props.params;
    const [draft, profile, viewer] = await Promise.all([getReel(id), getProfile(), getViewer()]);
    if (!draft || !viewer) notFound();
    // Long enough for an editing session; the editor asks for a fresh one if the clip stops loading.
    const clipUrl = await signedUrl('hand-clips', draft.clipPath, 6 * 3600);
    // The end card's style kit, for its art and pieces: the one the card this reel ends on names.
    const kitId = designFor(profile, draft.doc.endCardDesign).kitId;
    const kit = kitId ? (await listKits()).find((k) => k.id === kitId) : undefined;
    const p: EditorProfile = {
        handle: profile.handle, platforms: profile.platforms, cta: profile.cta, primary: profile.primary, secondary: profile.secondary,
        endCard: profile.endCard, endCardOn: profile.endCardOn, badgeOn: profile.badgeOn, saved: profile.saved,
        avatarUrl: profile.avatarUrl, endCardDesign: profile.endCardDesign, kit: kit ? { id: kit.id, pieces: kit.pieces } : null,
    };
    return <Editor draft={draft} profile={p} clipUrl={clipUrl} viewerId={viewer.id} demo={isDemo()} />;
}
