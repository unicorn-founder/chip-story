'use server';

// src/app/(editor)/end-card/actions.ts
//
// The end card editor's Save (components/endcard/EndCardEditor.tsx). For every
// reel the design goes on the brand with its look — layout, button, line,
// colours — through Brand kit's own save (app/(studio)/brand/actions.ts
// saveProfile), which checks the design and says plainly when the database
// column isn't there yet. For just this reel the design is checked the same
// way (lib/reel/end-card-check.ts) and written into that reel's doc
// (ReelDoc.endCardDesign) through the user's session, so RLS keeps it to their
// own reels; the look still goes to the brand, since it's the brand's. Demo
// mode never saves.

import { createClient, getUser } from '@/lib/supabase/server';
import { isDemo } from '@/lib/demo';
import { getReel } from '@/lib/data/reels';
import { checkDesign } from '@/lib/reel/end-card-check';
import type { EndCardDesign } from '@/lib/reel/end-card';
import type { ReelDoc } from '@/lib/reel/types';
import type { CardLook } from '@/components/endcard/model';
import type { SaveResult } from '@/components/brand/brand';
import { saveProfile } from '@/app/(studio)/brand/actions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only the look's own fields, whatever else came along. */
function lookOf(look: Partial<CardLook>): Partial<CardLook> {
    const out: Partial<CardLook> = {};
    if (look.endCard !== undefined) out.endCard = look.endCard;
    if (look.cta !== undefined) out.cta = look.cta;
    if (look.platforms !== undefined) out.platforms = look.platforms;
    if (look.primary !== undefined) out.primary = look.primary;
    if (look.secondary !== undefined) out.secondary = look.secondary;
    return out;
}

export async function saveEndCard(input: { scope: 'every' | 'reel'; reelId?: string | null; design: EndCardDesign; look?: Partial<CardLook> | null }): Promise<SaveResult> {
    if (isDemo()) return { ok: false, error: 'Demo mode doesn’t save changes.' };
    const look = input.look ? lookOf(input.look) : {};

    if (input.scope === 'every') return saveProfile({ ...look, endCardDesign: input.design });

    const id = input.reelId ?? '';
    if (!UUID.test(id)) return { ok: false, error: 'That reel can’t be found.' };
    const user = await getUser();
    if (!user) return { ok: false, error: 'You’re signed out. Sign in again to save.' };
    const checked = checkDesign(input.design);
    if (!checked.ok) return { ok: false, error: checked.error };

    const supabase = await createClient();
    // The reel as the web edits it: a phone reel converted (lib/reel/from-mobile.ts), which this save makes the web's.
    const draft = await getReel(id);
    if (!draft) return { ok: false, error: 'This reel is gone, or isn’t yours.' };
    const doc: ReelDoc = { ...draft.doc, endCardDesign: checked.design };
    const adopt = draft.origin === 'phone' ? { doc_format: 'web-1', read: draft.read } : {};
    const { data, error } = await supabase.from('reel_drafts').update({ doc, ...adopt, updated_at: new Date().toISOString(), updated_by: 'web' }).eq('id', id).select('id');
    if (error || !data?.length) {
        if (error) console.error('[web] save reel end card failed', error);
        return { ok: false, error: 'Couldn’t save the card on this reel. Try again.' };
    }
    // The layout, button, line and colours are the brand's either way.
    if (Object.keys(look).length) {
        const res = await saveProfile(look);
        if (!res.ok) return { ok: false, error: `The card is on this reel, but your brand’s look didn’t save: ${res.error}` };
    }
    return { ok: true };
}
