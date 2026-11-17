// src/lib/data/reels.ts
//
// Hand reels in reel_drafts (supabase/app/migrations/20261110120000_web_studio.sql),
// read through the user's session (RLS: own rows). Until that migration is
// applied the table doesn't exist: the reads below then report `missing` so a
// page can say so instead of crashing. Deleted reels stay as tombstones
// (deleted_at, 20261117120000_sync.sql) so the phone learns of them; they are
// never shown. Reels made on the phone (doc_format 'mobile-1') are listed
// from their corrected hand (lib/reel/from-mobile.ts).

import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { DEMO_REELS, isDemo } from '@/lib/demo';
import { firstDoc } from '@/lib/reel/hand';
import { phoneDoc, phoneRead } from '@/lib/reel/from-mobile';
import type { ReelDoc, ReelDraft } from '@/lib/reel/types';

type Row = Record<string, unknown>;

export function rowToDraft(r: Row): ReelDraft {
    const phone = r.doc_format === 'mobile-1';
    const duration = Number(r.clip_duration_s ?? 20);
    const doc = r.doc as Partial<ReelDoc> | null;
    const read = phone ? phoneRead((r.doc ?? {}) as Parameters<typeof phoneRead>[0], r.read as ReelDraft['read']) : ((r.read as ReelDraft['read']) ?? null);
    return {
        id: r.id as string,
        ...(phone ? { origin: 'phone' as const } : {}),
        title: (r.title as string) ?? 'Untitled hand',
        status: r.status as ReelDraft['status'],
        eventId: (r.event_id as string | null) ?? null,
        clipPath: (r.clip_path as string | null) ?? null,
        clipDuration: r.clip_duration_s == null ? null : Number(r.clip_duration_s),
        clipWidth: (r.clip_width as number | null) ?? null,
        clipHeight: (r.clip_height as number | null) ?? null,
        read,
        readError: (r.read_error as string | null) ?? null,
        doc: phone && read ? phoneDoc((r.doc ?? {}) as Parameters<typeof phoneDoc>[0], read, duration) : doc && doc.v === 1 ? (doc as ReelDoc) : firstDoc(read, duration),
        captions: (r.captions as ReelDraft['captions']) ?? {},
        exportPath: (r.export_path as string | null) ?? null,
        exportedAt: (r.exported_at as string | null) ?? null,
        posts: (r.posts as ReelDraft['posts']) ?? {},
        createdAt: r.created_at as string,
        updatedAt: r.updated_at as string,
    };
}

/** PostgREST's answers for a table that isn't there (not migrated yet). */
const isMissingTable = (e: { code?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205');

export type ReelsResult = { reels: ReelDraft[]; missing: boolean };

export async function listReels(opts: { eventId?: string; limit?: number } = {}): Promise<ReelsResult> {
    if (isDemo()) return { reels: DEMO_REELS.filter((r) => !opts.eventId || r.eventId === opts.eventId).slice(0, opts.limit ?? 100), missing: false };
    const supabase = await createClient();
    let q = supabase.from('reel_drafts').select('*').is('deleted_at', null).order('updated_at', { ascending: false }).limit(opts.limit ?? 200);
    if (opts.eventId) q = q.eq('event_id', opts.eventId);
    const { data, error } = await q;
    if (isMissingTable(error)) return { reels: [], missing: true };
    if (error) throw error;
    return { reels: (data ?? []).map(rowToDraft), missing: false };
}

export async function getReel(id: string): Promise<ReelDraft | null> {
    if (isDemo()) return DEMO_REELS.find((r) => r.id === id) ?? null;
    const supabase = await createClient();
    const { data, error } = await supabase.from('reel_drafts').select('*').eq('id', id).is('deleted_at', null).maybeSingle();
    if (isMissingTable(error)) return null;
    if (error) throw error;
    return data ? rowToDraft(data) : null;
}

/** A short-lived URL for a private file (the clip or an export). */
export async function signedUrl(bucket: 'hand-clips' | 'reel-exports', path: string | null, seconds = 3600): Promise<string | null> {
    if (!path || isDemo()) return null;
    const supabase = await createClient();
    const { data } = await supabase.storage.from(bucket).createSignedUrl(path, seconds);
    return data?.signedUrl ?? null;
}
