// src/lib/data/stills.ts
//
// The Stack stories and Stack updates made from tournaments (event_stills, see
// lib/stills.ts), read through the user's session (RLS: own rows). Until the
// migration is applied the table isn't there; a failed read then means none,
// so the pages that count them simply count reels alone. In demo mode, the
// fixtures in lib/demo.ts (without images).

import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { DEMO_STILLS, isDemo } from '@/lib/demo';
import { STILL_FORMAT, STILL_LABEL, STILLS_BUCKET, thumbPath, type LibraryStill, type Still } from '@/lib/stills';
import { formatNumber } from '@/lib/format';
import type { EventWithSnapshots } from '@/lib/events';

/** Stills newest first; of one event when `eventId` is given. */
export async function listStills(opts: { eventId?: string; limit?: number } = {}): Promise<Still[]> {
    if (isDemo()) return DEMO_STILLS.filter((s) => !opts.eventId || s.event_id === opts.eventId);
    const supabase = await createClient();
    let q = supabase
        .from('event_stills')
        .select('id, event_id, kind, snapshot_id, path, created_at')
        .order('created_at', { ascending: false })
        .limit(opts.limit ?? 500);
    if (opts.eventId) q = q.eq('event_id', opts.eventId);
    const { data, error } = await q;
    if (error) return [];
    return (data ?? []) as Still[];
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tournament';

/** The stills that have an image, with their titles and signed links. */
export async function libraryStills(stills: Still[], events: EventWithSnapshots[]): Promise<LibraryStill[]> {
    const kept = stills.filter((s) => s.path || isDemo());
    if (!kept.length) return [];
    const byEvent = new Map(events.map((e) => [e.id, e]));

    const signed = new Map<string, string>();
    if (!isDemo()) {
        const paths = kept.flatMap((s) => [s.path!, thumbPath(s.path!)]);
        const supabase = await createClient();
        const { data } = await supabase.storage.from(STILLS_BUCKET).createSignedUrls(paths, 3600);
        for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) signed.set(d.path, d.signedUrl);
    }

    return kept.flatMap((s) => {
        const e = byEvent.get(s.event_id);
        if (!e) return [];
        const snap = s.snapshot_id ? e.stack_snapshots.find((x) => x.id === s.snapshot_id) : null;
        const headline = snap ? formatNumber(snap.total_value) : null;
        const title = s.kind === 'stack_update' && headline ? `${STILL_LABEL[s.kind]} · ${headline}` : `${STILL_LABEL[s.kind]}, ${e.name}`;
        return [{
            id: s.id,
            eventId: s.event_id,
            kind: s.kind,
            format: STILL_FORMAT[s.kind],
            title,
            eventName: e.name,
            headline,
            createdAt: s.created_at,
            thumbUrl: s.path ? signed.get(thumbPath(s.path)) ?? signed.get(s.path) ?? null : null,
            url: s.path ? signed.get(s.path) ?? null : null,
            fileName: `${slug(e.name)}-${s.kind === 'stack_story' ? 'stack-story' : `stack-update${snap ? `-${snap.total_value}` : ''}`}.png`,
        }];
    });
}
