// lib/sync/brand.ts
//
// The creator profile (lib/hand/creator.ts) and saved styles (lib/hand/
// style.ts) shared with the web studio through the account's creator_profiles
// row and reel_styles rows (supabase/app/migrations/20261110120000_web_studio.sql,
// 20261117120000_sync.sql). Supabase is the source of truth; the phone keeps
// its AsyncStorage copy as a working copy, so everything works offline and
// syncs when it can: at start-up, whenever the app comes back to the front,
// and shortly after each change made on the phone.
//
// The profile is last-write-wins on the row's updated_at, which the database
// sets. A phone that changed its copy offline while the web changed the row
// keeps whichever change came later. The first sync on a phone is different:
// if the phone and the row both have a brand and they differ, nothing is
// overwritten; the user is asked which to keep (components/sync/
// brand-clash-sheet.tsx), and the other is kept on the phone as a backup.
//
// Styles sync per style: the phone pushes its pending saves and deletes, then
// pulls every row changed since the last pull. A delete is a tombstone
// (deleted_at), so a phone that was offline learns of it.
//
// Files (the avatar, the end card's art, pictures, music) are files on the
// phone and URLs in the row; lib/sync/media.ts moves them between the two.

import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/services/supabase';
import {
    applySyncedCreator, cleanHandle, creatorRestored, creatorSync, getCreator, onCreatorEdited, setCreatorSync,
    type CreatorProfile, type OutroTemplate,
} from '@/lib/hand/creator';
import { normalizeDesign, type EndCardDesign } from '@/lib/hand/end-card-design';
import { applySyncedStyles, myStyles, onStylesEdited, setStylesSync, stylesRestored, stylesSync, type ReelStyle } from '@/lib/hand/style';
import { toLocal, toRemote } from '@/lib/sync/media';

const BACKUP_KEY = 'creator_profile_backup_v1';
/** Longer than this since the last pull, and style tombstones may have been purged (after 30 days). */
const STALE_MS = 25 * 24 * 3600 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OUTROS: OutroTemplate[] = ['spotlight', 'black', 'brand', 'gradient', 'card', 'lower', 'poster', 'split', 'neon'];

type Row = Record<string, unknown> & { updated_at: string };
/** The design as the row keeps it: the web adds the drawn background, which the phone keeps on the profile. */
type RowDesign = EndCardDesign & { art?: string | null };

/** PostgREST's answers for a table that isn't there (not migrated yet). */
const isMissingTable = (e: { code?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205');

// ── Files in the end card design ──────────────────────────────────────

async function mapDesign(d: EndCardDesign, f: (uri: string) => Promise<string>): Promise<EndCardDesign> {
    const one = async <T extends { uri?: string }>(x: T): Promise<T> => (x.uri ? { ...x, uri: await f(x.uri) } : x);
    return {
        ...d,
        extras: await Promise.all(d.extras.map(one)),
        music: d.music ? await one(d.music) : null,
        sounds: await Promise.all(d.sounds.map(one)),
        bg: { ...d.bg, video: d.bg.video ? { ...d.bg.video, uri: await f(d.bg.video.uri) } : null },
    };
}

/** A URL as a file, or the URL itself when it can't be downloaded now (an image still shows from it). */
const local = (url: string) => toLocal(url).catch(() => url);

// ── Profile ↔ row ─────────────────────────────────────────────────────

/** The phone's profile as the row's columns, its files uploaded. */
async function toRow(p: CreatorProfile | null, userId: string): Promise<Record<string, unknown>> {
    // Removed on the phone: the row loses who the creator is; the web's own switches stay.
    if (!p) return { user_id: userId, handle: null, avatar_url: null };
    const art = await toRemote(p.art ?? null, 'creator', userId);
    const design = p.endCard ? await mapDesign(normalizeDesign(p.endCard), (u) => toRemote(u, 'creator', userId)) : null;
    return {
        user_id: userId,
        handle: cleanHandle(p.handle) || null,
        avatar_url: await toRemote(p.avatar, 'avatars', userId),
        platforms: p.platforms || null,
        cta: p.cta,
        primary_color: p.primary,
        secondary_color: p.secondary,
        end_card: p.outro,
        end_card_design: design || art ? { ...(design ?? normalizeDesign(null)), art } satisfies RowDesign : null,
        // The built-in kit isn't a row of reel_kits; the web then draws in the style.
        kit_id: p.kitId && UUID.test(p.kitId) ? p.kitId : null,
        density: p.density ?? 0.5,
        sounds: p.sounds ?? 0.5,
        // The web's switches, only once the phone has them (it has no switch of its own to change them yet).
        ...(p.endCardOn !== undefined ? { end_card_on: p.endCardOn } : {}),
        ...(p.badgeOn !== undefined ? { badge_on: p.badgeOn } : {}),
    };
}

/**
 * The row as a profile. `files` downloads its files for the phone to draw with;
 * without, they stay URLs (for showing the web's brand next to the phone's).
 * A row without a handle is no profile: the phone signs reels only with one.
 */
async function fromRow(row: Row, files: boolean): Promise<CreatorProfile | null> {
    const handle = typeof row.handle === 'string' ? cleanHandle(row.handle) : '';
    if (!handle) return null;
    const get = files ? local : async (u: string) => u;
    const design = (row.end_card_design ?? null) as RowDesign | null;
    const { art, ...rest } = design ?? {};
    const mine = getCreator();
    const kitId = typeof row.kit_id === 'string' ? row.kit_id : null;
    return {
        handle,
        avatar: typeof row.avatar_url === 'string' ? await get(row.avatar_url) : null,
        platforms: (row.platforms as string | null) ?? '',
        cta: (row.cta as string | null) ?? '',
        primary: (row.primary_color as string | null) ?? null,
        secondary: (row.secondary_color as string | null) ?? null,
        outro: OUTROS.includes(row.end_card as OutroTemplate) ? (row.end_card as OutroTemplate) : 'spotlight',
        art: art ? await get(art) : null,
        endCard: design ? await mapDesign(normalizeDesign(rest), get) : undefined,
        // No kit on the web keeps the phone's built-in one, which the web can't hold.
        kitId: kitId ?? (mine?.kitId && !UUID.test(mine.kitId) ? mine.kitId : null),
        density: typeof row.density === 'number' ? row.density : undefined,
        sounds: typeof row.sounds === 'number' ? row.sounds : undefined,
        endCardOn: typeof row.end_card_on === 'boolean' ? row.end_card_on : undefined,
        badgeOn: typeof row.badge_on === 'boolean' ? row.badge_on : undefined,
    };
}

/** The design without its files, to compare two of them. */
function designShape(d: EndCardDesign | undefined): string {
    if (!d) return '';
    const n = normalizeDesign(d);
    return JSON.stringify({ ...n, extras: n.extras.map(({ uri: _u, ...x }) => x), music: n.music && { ...n.music, uri: undefined }, sounds: n.sounds.map(({ uri: _u, ...x }) => x), bg: { ...n.bg, video: !!n.bg.video } });
}

/** The same brand, files aside: then the first sync needs no question. */
function sameBrand(a: CreatorProfile, b: CreatorProfile): boolean {
    const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
    return norm(a.handle) === norm(b.handle) && norm(a.platforms) === norm(b.platforms) && norm(a.cta) === norm(b.cta)
        && norm(a.primary) === norm(b.primary) && norm(a.secondary) === norm(b.secondary) && a.outro === b.outro
        && (!a.endCard || !b.endCard || designShape(a.endCard) === designShape(b.endCard));
}

// ── The question on the first sync ────────────────────────────────────

export interface BrandClash { phone: CreatorProfile; web: CreatorProfile; row: Row; userId: string }

let clash: BrandClash | null = null;
const clashListeners = new Set<() => void>();
function setClash(next: BrandClash | null) {
    clash = next;
    clashListeners.forEach((l) => l());
}

/** The phone's and the web's brand when they differ on the first sync, until the user picks one. */
export function useBrandClash(): BrandClash | null {
    return useSyncExternalStore((l) => { clashListeners.add(l); return () => { clashListeners.delete(l); }; }, () => clash, () => clash);
}

/** Keeps one brand everywhere; the other stays on the phone as a backup. */
export async function resolveBrandClash(keep: 'phone' | 'web'): Promise<void> {
    const c = clash;
    if (!c) return;
    await AsyncStorage.setItem(BACKUP_KEY, JSON.stringify({ at: new Date().toISOString(), profile: keep === 'phone' ? c.web : c.phone })).catch(() => {});
    if (keep === 'phone') await push(c.userId);
    else await pull(c.row, c.userId);
    setClash(null);
}

// ── Profile sync ──────────────────────────────────────────────────────

async function push(userId: string) {
    const dirtyAt = creatorSync().dirtyAt;
    const row = await toRow(getCreator(), userId);
    // The database sets updated_at (20261117120000_sync.sql); this is only for before that migration.
    const { data, error } = await supabase.from('creator_profiles').upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }).select('updated_at').single();
    if (error) throw error;
    // Changed again while this went up: that change still has to go.
    setCreatorSync({ syncedAt: data.updated_at as string, userId, dirtyAt: creatorSync().dirtyAt === dirtyAt ? null : creatorSync().dirtyAt });
}

async function pull(row: Row, userId: string) {
    applySyncedCreator(await fromRow(row, true));
    setCreatorSync({ syncedAt: row.updated_at, userId, dirtyAt: null });
}

async function syncCreator(userId: string) {
    if (clash) return;
    const st = creatorSync();
    const first = !st.syncedAt || st.userId !== userId;
    const { data: row, error } = await supabase.from('creator_profiles').select('*').maybeSingle<Row>();
    if (isMissingTable(error)) return;
    if (error) throw error;
    const phone = getCreator();

    if (!row) {
        if (phone) await push(userId);
        else setCreatorSync({ userId });
        return;
    }
    if (first) {
        const web = await fromRow(row, false);
        if (!phone) return pull(row, userId);
        if (!web) return push(userId);
        if (sameBrand(phone, web)) {
            // The same brand: the phone fills in what the row lacks (its files, an end card design).
            setCreatorSync({ syncedAt: row.updated_at, userId, dirtyAt: Date.now() });
            return push(userId);
        }
        setClash({ phone, web, row, userId });
        return;
    }
    if (row.updated_at !== st.syncedAt) {
        // Changed on the web since the last sync: the later change wins.
        if (st.dirtyAt && st.dirtyAt > Date.parse(row.updated_at)) await push(userId);
        else await pull(row, userId);
    } else if (st.dirtyAt) {
        await push(userId);
    }
}

// ── Styles sync ───────────────────────────────────────────────────────

async function syncStyles(userId: string) {
    // Another account's styles on this phone: all of them go up to this one too.
    if (stylesSync().userId !== userId) {
        setStylesSync({ userId, pulledAt: null, pending: { ...Object.fromEntries(myStyles().map((x) => [x.id, 'save' as const])), ...stylesSync().pending } });
    }
    const pending = stylesSync().pending;
    const done: string[] = [];
    for (const [id, what] of Object.entries(pending)) {
        const style = myStyles().find((x) => x.id === id);
        const { error } = what === 'delete' || !style
            ? await supabase.from('reel_styles').update({ deleted_at: new Date().toISOString() }).eq('id', id)
            : await supabase.from('reel_styles').upsert({ id, style, user_id: userId, deleted_at: null }, { onConflict: 'user_id,id' });
        if (isMissingTable(error)) return;
        if (error) throw error;
        done.push(id);
    }
    // Saved again while these went up: those still have to go.
    const left = { ...stylesSync().pending };
    for (const id of done) if (left[id] === pending[id]) delete left[id];
    setStylesSync({ pending: left });

    // Not synced for longer than tombstones are kept (30 days): everything again, and what's gone goes here too.
    const stale = !!stylesSync().pulledAt && Date.now() - Date.parse(stylesSync().pulledAt!) > STALE_MS;
    let q = supabase.from('reel_styles').select('id, style, deleted_at, updated_at').order('updated_at');
    const since = stale ? null : stylesSync().pulledAt;
    if (since) q = q.gt('updated_at', since);
    const { data, error } = await q;
    if (isMissingTable(error)) return;
    if (error) throw error;
    const waiting = stylesSync().pending;
    if (stale) {
        const there = new Set((data ?? []).filter((r) => !r.deleted_at).map((r) => r.id as string));
        applySyncedStyles([], myStyles().map((x) => x.id).filter((id) => !there.has(id) && !waiting[id]));
    }
    if (!data?.length) return;
    const fresh = data.filter((r) => !waiting[r.id as string]);
    applySyncedStyles(
        fresh.filter((r) => !r.deleted_at).map((r) => ({ ...(r.style as ReelStyle), id: r.id as string })),
        fresh.filter((r) => r.deleted_at).map((r) => r.id as string),
    );
    setStylesSync({ pulledAt: data[data.length - 1].updated_at as string });
}

// ── Running it ────────────────────────────────────────────────────────

let running: Promise<void> | null = null;
let again = false;

async function run() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    await Promise.all([creatorRestored, stylesRestored]);
    const userId = session.user.id;
    await syncCreator(userId).catch((e) => console.warn('[sync] profile', e));
    await syncStyles(userId).catch((e) => console.warn('[sync] styles', e));
}

/** Brings the profile and styles in line with the account. Safe to call any time; calls during a run queue one more. */
export function syncBrand(): Promise<void> {
    if (running) { again = true; return running; }
    running = run().finally(() => {
        running = null;
        if (again) { again = false; void syncBrand(); }
    });
    return running;
}

let soon: ReturnType<typeof setTimeout> | undefined;
function syncSoon() {
    clearTimeout(soon);
    soon = setTimeout(() => void syncBrand(), 1500);
}
// One listener each even across a development reload of this file: the stores outlive it.
const g = globalThis as { __brandSyncOff?: () => void };
g.__brandSyncOff?.();
const offCreator = onCreatorEdited(syncSoon);
const offStyles = onStylesEdited(syncSoon);
g.__brandSyncOff = () => { offCreator(); offStyles(); };
