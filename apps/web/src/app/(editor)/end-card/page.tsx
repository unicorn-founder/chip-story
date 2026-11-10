// src/app/(editor)/end-card/page.tsx
//
// The end card editor (Figma "Web app — Studio (draft)" → End card editor,
// 272:5058; opening it, 277:5702). Brand kit opens it for every reel; a reel's
// End card tool opens it with ?reel=<id>&scope=every|reel, and then it shows
// that reel's last frame behind the card and asks where the change goes. The
// server reads the creator profile, the ready style kits, and from a reel the
// draft and a signed URL for its clip; everything after that is the client
// editor (components/endcard/EndCardEditor.tsx), which saves through ./actions.ts.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getProfile, listKits } from '@/lib/data/profile';
import { getReel, signedUrl } from '@/lib/data/reels';
import { getViewer } from '@/lib/session';
import { isDemo } from '@/lib/demo';
import { designFor, normalizeDesign } from '@/lib/reel/end-card';
import { EndCardEditor } from '@/components/endcard/EndCardEditor';

export const metadata: Metadata = { title: 'End card' };

export default async function EndCardPage(props: PageProps<'/end-card'>) {
    const sp = await props.searchParams;
    const reelId = typeof sp.reel === 'string' && sp.reel ? sp.reel : null;
    const [profile, kits, viewer, draft] = await Promise.all([getProfile(), listKits(), getViewer(), reelId ? getReel(reelId) : Promise.resolve(null)]);
    if (!viewer || (reelId && !draft)) notFound();
    // Long enough for an editing session.
    const clipUrl = draft ? await signedUrl('hand-clips', draft.clipPath, 6 * 3600) : null;
    // From a reel that has its own copy, "just this reel" is where it opens.
    const own = draft?.doc.endCardDesign ?? null;
    const scope = draft && (sp.scope === 'reel' || (sp.scope !== 'every' && own)) ? 'reel' : 'every';

    return (
        <EndCardEditor
            brand={{ handle: profile.handle, avatarUrl: profile.avatarUrl, kitId: profile.kitId }}
            look={{ endCard: profile.endCard, cta: profile.cta, platforms: profile.platforms, primary: profile.primary, secondary: profile.secondary }}
            brandDesign={normalizeDesign(profile.endCardDesign)}
            reelDesign={draft ? designFor(profile, own) : null}
            reel={draft ? { id: draft.id, title: draft.title, clipUrl, clipDuration: draft.clipDuration } : null}
            initialScope={scope}
            kits={kits.filter((k) => k.status === 'ready')}
            viewerId={viewer.id}
            demo={isDemo()}
        />
    );
}
