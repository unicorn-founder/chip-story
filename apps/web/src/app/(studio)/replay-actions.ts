'use server';

// src/app/(studio)/replay-actions.ts
//
// "Tell the hand" on the Studio home: the hand the backend read from the
// player's words (hand/replay) becomes a reel with no clip, a table replay
// (lib/reel/replay.ts), and the editor opens on it. Through the user's
// session (RLS): the row is theirs.

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { isDemo, DEMO_REPLAY_ID } from '@/lib/demo';
import { isTold, newReplay, replayReelDoc, replayTitle } from '@/lib/reel/replay-doc';
import { replayLength, type ToldHand } from '@/lib/reel/replay';

export async function createReplayReel(told: ToldHand, eventId: string | null = null): Promise<{ id: string | null; error: string | null }> {
    if (isDemo()) return { id: DEMO_REPLAY_ID, error: null };
    if (!isTold(told)) return { id: null, error: 'That hand didn’t come through. Try again.' };
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { id: null, error: 'You’re signed out. Sign in again.' };
    let replay;
    try {
        replay = newReplay({ ...told, text: told.text.slice(0, 2000) });
    } catch (e) {
        console.error('[web] replay from told hand failed', e);
        return { id: null, error: 'We couldn’t play that hand through. Add who acted and how.' };
    }
    const doc = replayReelDoc(replay);
    const { data, error } = await supabase.from('reel_drafts').insert({
        title: replayTitle(replay),
        status: 'ready',
        event_id: eventId,
        clip_duration_s: Math.round(replayLength(replay) * 100) / 100,
        read: null,
        doc,
    }).select('id').single();
    if (error || !data) {
        console.error('[web] create replay reel failed', error);
        return { id: null, error: 'We couldn’t save the replay. Try again.' };
    }
    revalidatePath('/', 'layout');
    return { id: data.id as string, error: null };
}
