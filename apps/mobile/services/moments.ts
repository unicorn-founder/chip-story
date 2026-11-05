// services/moments.ts
//
// Event moments: the photos and notes on an event's timeline, added from the +
// sheet (app/add-moment.tsx). Rows live in event_moments
// (supabase/app/migrations/20261105180000_event_moments.sql); photos go to the
// chip-photos bucket next to the event's scan photos.
//
// Until that migration is applied the table doesn't exist: reads then return no
// moments rather than failing, so the timeline still shows stacks and reels.

import { supabase } from '@/services/supabase';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_MOMENTS } from '@/services/screenshot-fixtures';

export interface Moment {
    id: string;
    event_id: string;
    kind: 'photo' | 'note';
    photo_url: string | null;
    /** A note's text, or a photo's caption. */
    body: string | null;
    created_at: string;
}

const COLUMNS = 'id, event_id, kind, photo_url, body, created_at';

/** Moments of the given events, oldest first. */
export async function fetchMoments(eventIds: string[]): Promise<Moment[]> {
    if (SCREENSHOT_MODE) return DEMO_MOMENTS.filter((m) => eventIds.includes(m.event_id));
    if (eventIds.length === 0) return [];
    const { data, error } = await supabase
        .from('event_moments')
        .select(COLUMNS)
        .in('event_id', eventIds)
        .order('created_at', { ascending: true });
    if (error) return [];
    return (data ?? []) as Moment[];
}

function newId(): string {
    // RFC 4122 v4 from Math.random: the id only names the photo's file and row.
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
        const r = (Math.random() * 16) | 0;
        return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
}

export async function addPhotoMoment(eventId: string, uri: string, caption: string | null): Promise<void> {
    const id = newId();
    const bytes = new Uint8Array(await (await fetch(uri)).arrayBuffer());
    const path = `${eventId}/moments/${id}.jpg`;
    const upload = await supabase.storage.from('chip-photos').upload(path, bytes, { contentType: 'image/jpeg', upsert: true });
    if (upload.error) throw upload.error;
    const { data } = supabase.storage.from('chip-photos').getPublicUrl(path);
    const { error } = await supabase.from('event_moments').insert({
        id, event_id: eventId, kind: 'photo', photo_url: data.publicUrl, body: caption?.trim() || null,
    });
    if (error) throw error;
}

export async function addNoteMoment(eventId: string, body: string): Promise<void> {
    const { error } = await supabase.from('event_moments').insert({ event_id: eventId, kind: 'note', body: body.trim() });
    if (error) throw error;
}

export async function deleteMoment(id: string): Promise<void> {
    const { error } = await supabase.from('event_moments').delete().eq('id', id);
    if (error) throw error;
}
