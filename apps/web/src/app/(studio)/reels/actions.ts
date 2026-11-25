'use server';

// src/app/(studio)/reels/actions.ts
//
// The Reels library's writes, as Server Actions through the user's session
// (RLS lets a user touch only their own rows): duplicate, move to a
// tournament, delete, and short-lived download links for exported reels. Each
// returns { error } for the page to toast, and revalidates the Studio so the
// home, the library and the sidebar's search all show the change.
//
// Deleting a reel deletes its row and its exported file in reel-exports. The
// clip stays in hand-clips: users can't delete there (only the service role
// can, and the delete-account function clears the folder), and the clip is
// what a support request or a re-read needs.
//
// The library also holds the images made from tournaments (event_stills, the
// stills bucket; lib/stills.ts): they can be downloaded and deleted, and
// deleting one deletes its row, the PNG and its thumbnail.

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { isDemo } from '@/lib/demo';
import { STILLS_BUCKET, thumbPath } from '@/lib/stills';

export type ActionResult = { error: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEMO: ActionResult = { error: 'Demo mode doesn’t save changes.' };

function ids(value: unknown): string[] {
    return Array.isArray(value) ? [...new Set(value.filter((x): x is string => typeof x === 'string' && UUID.test(x)))].slice(0, 200) : [];
}

async function signedIn() {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    return user ? supabase : null;
}

const done = (): ActionResult => {
    revalidatePath('/', 'layout');
    return { error: null };
};

/** Copies reels as new drafts: same clip, read and layout; not exported, not posted. */
export async function duplicateReels(reelIds: string[]): Promise<ActionResult> {
    if (isDemo()) return DEMO;
    const list = ids(reelIds);
    if (!list.length) return { error: 'Choose a reel first.' };
    const supabase = await signedIn();
    if (!supabase) return { error: 'You’re signed out. Sign in again.' };
    const { data, error } = await supabase
        .from('reel_drafts')
        .select('title, status, event_id, clip_path, clip_duration_s, clip_width, clip_height, read, read_error, doc, doc_format, captions')
        .in('id', list);
    if (error) return { error: `Couldn’t copy: ${error.message}` };
    // A reel still being read can't be copied: its read lands on the original's id.
    const copies = (data ?? []).filter((r) => r.status !== 'uploading' && r.status !== 'reading').map((r) => ({ ...r, title: `${r.title} (copy)` }));
    if (!copies.length) return { error: 'Wait for the read to finish, then copy it.' };
    const { error: insertError } = await supabase.from('reel_drafts').insert(copies);
    if (insertError) return { error: `Couldn’t copy: ${insertError.message}` };
    return done();
}

/** Files reels under a tournament, or under none. */
export async function moveReels(reelIds: string[], eventId: string | null): Promise<ActionResult> {
    if (isDemo()) return DEMO;
    const list = ids(reelIds);
    if (!list.length) return { error: 'Choose a reel first.' };
    if (eventId !== null && !UUID.test(eventId)) return { error: 'Choose a tournament.' };
    const supabase = await signedIn();
    if (!supabase) return { error: 'You’re signed out. Sign in again.' };
    const { error } = await supabase.from('reel_drafts').update({ event_id: eventId, updated_at: new Date().toISOString() }).in('id', list);
    if (error) return { error: `Couldn’t move: ${error.message}` };
    return done();
}

export async function deleteReels(reelIds: string[]): Promise<ActionResult> {
    if (isDemo()) return DEMO;
    const list = ids(reelIds);
    if (!list.length) return { error: 'Choose a reel first.' };
    const supabase = await signedIn();
    if (!supabase) return { error: 'You’re signed out. Sign in again.' };
    const { data } = await supabase.from('reel_drafts').select('export_path').in('id', list);
    // A tombstone, not a delete: the phone learns of it on its next sync and deletes its copy.
    const { error } = await supabase.from('reel_drafts').update({ deleted_at: new Date().toISOString(), export_path: null }).in('id', list);
    if (error) return { error: `Couldn’t delete: ${error.message}` };
    const exports = (data ?? []).map((r) => r.export_path as string | null).filter((p): p is string => !!p);
    // An export left behind costs storage, not correctness: never fail the delete over it.
    if (exports.length) await supabase.storage.from('reel-exports').remove(exports).catch(() => null);
    return done();
}

export type DownloadLinks = { error: string | null; links: { id: string; url: string }[]; skipped: number };

/** Signed links (10 minutes) that download each exported reel under its title. */
export async function downloadLinks(reelIds: string[]): Promise<DownloadLinks> {
    if (isDemo()) return { ...DEMO, links: [], skipped: 0 };
    const list = ids(reelIds);
    const supabase = await signedIn();
    if (!supabase) return { error: 'You’re signed out. Sign in again.', links: [], skipped: 0 };
    const { data, error } = await supabase.from('reel_drafts').select('id, title, export_path').in('id', list);
    if (error) return { error: `Couldn’t get the downloads: ${error.message}`, links: [], skipped: 0 };
    const exported = (data ?? []).filter((r) => r.export_path);
    const links = await Promise.all(exported.map(async (r) => {
        const path = r.export_path as string;
        const ext = /\.(\w+)$/.exec(path)?.[1] ?? 'mp4';
        const name = `${String(r.title).replace(/[^\w\s-]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'reel'}.${ext}`;
        const { data: signed } = await supabase.storage.from('reel-exports').createSignedUrl(path, 600, { download: name });
        return signed?.signedUrl ? { id: r.id as string, url: signed.signedUrl } : null;
    }));
    const ok = links.filter((l): l is { id: string; url: string } => !!l);
    return { error: ok.length || !list.length ? null : 'None of those reels is exported yet.', links: ok, skipped: list.length - ok.length };
}

export async function deleteStills(stillIds: string[]): Promise<ActionResult> {
    if (isDemo()) return DEMO;
    const list = ids(stillIds);
    if (!list.length) return { error: 'Choose an image first.' };
    const supabase = await signedIn();
    if (!supabase) return { error: 'You’re signed out. Sign in again.' };
    const { data, error: readError } = await supabase.from('event_stills').select('path').in('id', list);
    if (readError) return { error: `Couldn’t delete: ${readError.message}` };
    const { error } = await supabase.from('event_stills').delete().in('id', list);
    if (error) return { error: `Couldn’t delete: ${error.message}` };
    const files = (data ?? []).flatMap((r) => (r.path ? [r.path as string, thumbPath(r.path as string)] : []));
    // Like an export: a file left behind costs storage, not correctness.
    if (files.length) await supabase.storage.from(STILLS_BUCKET).remove(files).catch(() => null);
    return done();
}

const fileSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'tournament';

/** Signed links (10 minutes) that download each image under its tournament's name. */
export async function stillLinks(stillIds: string[]): Promise<DownloadLinks> {
    if (isDemo()) return { ...DEMO, links: [], skipped: 0 };
    const list = ids(stillIds);
    const supabase = await signedIn();
    if (!supabase) return { error: 'You’re signed out. Sign in again.', links: [], skipped: 0 };
    const { data, error } = await supabase.from('event_stills').select('id, kind, path, events ( name )').in('id', list);
    if (error) return { error: `Couldn’t get the downloads: ${error.message}`, links: [], skipped: 0 };
    const links = await Promise.all((data ?? []).filter((r) => r.path).map(async (r) => {
        const event = (Array.isArray(r.events) ? r.events[0] : r.events) as { name?: string } | null;
        const name = `${fileSlug(event?.name ?? '')}-${r.kind === 'stack_story' ? 'stack-story' : 'stack-update'}-${String(r.id).slice(0, 4)}.png`;
        const { data: signed } = await supabase.storage.from(STILLS_BUCKET).createSignedUrl(r.path as string, 600, { download: name });
        return signed?.signedUrl ? { id: r.id as string, url: signed.signedUrl } : null;
    }));
    const ok = links.filter((l): l is { id: string; url: string } => !!l);
    return { error: ok.length || !list.length ? null : 'Couldn’t find those images.', links: ok, skipped: list.length - ok.length };
}
