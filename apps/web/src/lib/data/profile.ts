// src/lib/data/profile.ts
//
// The creator profile every reel is signed with (creator_profiles), the user's
// style kits (reel_kits, drawn by the backend's /api/kits), and how much of
// this month's AI allowance they've used (ai_usage). All read through the
// user's session; the backend alone writes reel_kits and ai_usage.

import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { DEMO_END_CARD, isDemo } from '@/lib/demo';
import type { EndCardDesign } from '@/lib/reel/end-card';
import { readPieces, type KitDef } from '@/lib/reel/kit';

export const END_CARDS = ['spotlight', 'black', 'brand', 'gradient', 'card', 'lower', 'poster', 'split', 'neon'] as const;
export type EndCardLayout = (typeof END_CARDS)[number];

export interface CreatorProfile {
    handle: string;
    avatarUrl: string | null;
    platforms: string;
    cta: string;
    primary: string;
    secondary: string;
    endCard: EndCardLayout;
    endCardOn: boolean;
    badgeOn: boolean;
    kitId: string | null;
    density: number;
    sounds: number;
    reelLang: string;
    currency: string;
    notify: Record<string, { email: boolean; phone: boolean }>;
    /** How the end card moves and sounds (lib/reel/end-card.ts); null until the end card editor saves one. */
    endCardDesign: EndCardDesign | null;
    /** False until the row exists (the user never saved their brand kit). */
    saved: boolean;
}

export const DEFAULT_PROFILE: CreatorProfile = {
    handle: '', avatarUrl: null, platforms: '', cta: 'Follow for more poker', primary: '#5D3BE7', secondary: '#F26B1D',
    endCard: 'neon', endCardOn: true, badgeOn: true, kitId: null, density: 0.5, sounds: 0.5, reelLang: 'en', currency: 'USD', notify: {}, endCardDesign: null, saved: false,
};

const isMissingTable = (e: { code?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205');

export async function getProfile(): Promise<CreatorProfile> {
    if (isDemo()) return { ...DEFAULT_PROFILE, handle: 'felix', platforms: 'Twitch · YouTube', endCardDesign: DEMO_END_CARD, saved: true };
    const supabase = await createClient();
    const { data, error } = await supabase.from('creator_profiles').select('*').maybeSingle();
    if (isMissingTable(error) || !data) return DEFAULT_PROFILE;
    if (error) throw error;
    return {
        handle: data.handle ?? '', avatarUrl: data.avatar_url, platforms: data.platforms ?? '', cta: data.cta ?? DEFAULT_PROFILE.cta,
        primary: data.primary_color ?? DEFAULT_PROFILE.primary, secondary: data.secondary_color ?? DEFAULT_PROFILE.secondary,
        endCard: data.end_card, endCardOn: data.end_card_on, badgeOn: data.badge_on, kitId: data.kit_id, density: data.density, sounds: data.sounds,
        reelLang: data.reel_lang, currency: data.currency, notify: data.notify ?? {},
        // Read with select('*'), so it's simply absent until the end card migration is applied.
        endCardDesign: data.end_card_design ?? null, saved: true,
    };
}

export interface Kit {
    id: string;
    name: string;
    prompt: string;
    status: 'drawing' | 'ready' | 'failed';
    progress: { done: number; total: number } | null;
    /** Piece name → public PNG URL, once drawn. */
    pieces: Record<string, string>;
    /** The pieces with their boxes, the stickers and the sounds, and the palette: what the reel is drawn in (lib/reel/kit.ts); unset on a kit made in this visit until it's read again. */
    def?: KitDef;
    error: string | null;
    createdAt: string;
}

export async function listKits(): Promise<Kit[]> {
    if (isDemo()) return [{ id: 'demo-kit', name: 'Chipmon', prompt: 'Cute trading card game vibe, holo foil, and a mascot that’s a poker chip', status: 'ready', progress: { done: 9, total: 9 }, pieces: {}, def: { id: 'demo-kit', name: 'Chipmon', palette: [], pieces: {} }, error: null, createdAt: new Date().toISOString() }];
    const supabase = await createClient();
    const { data, error } = await supabase.from('reel_kits').select('id, name, prompt, status, progress, pieces, palette, error, created_at').order('created_at', { ascending: false });
    if (error) return [];
    return (data ?? []).map((k) => ({
        id: k.id, name: k.name ?? 'Your style', prompt: k.prompt ?? '', status: k.status, progress: k.progress, error: k.error, createdAt: k.created_at,
        def: { id: k.id, name: k.name ?? 'Your style', palette: Array.isArray(k.palette) ? k.palette : [], pieces: readPieces(k.pieces) },
        pieces: Object.fromEntries(Object.entries((k.pieces ?? {}) as Record<string, unknown>).map(([name, v]) => [name, typeof v === 'string' ? v : ((v as { url?: string })?.url ?? '')]).filter(([, url]) => url)),
    }));
}

/** Monthly allowances, as the backend enforces them (apps/backend lib/usage.ts). */
export const ALLOWANCE = { style: 3, drawing: 30 } as const;

/** Uses of `kind` since the start of this month (UTC), like the backend counts them. */
export async function usedThisMonth(kind: 'style' | 'drawing'): Promise<number> {
    if (isDemo()) return kind === 'style' ? 1 : 4;
    const supabase = await createClient();
    const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
    const { count } = await supabase.from('ai_usage').select('id', { count: 'exact', head: true }).eq('kind', kind).gte('created_at', start.toISOString());
    return count ?? 0;
}
