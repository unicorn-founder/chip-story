// lib/replay/profile.ts
//
// The brand a web-format reel is drawn in (the renderer's RenderProfile): the
// account's creator_profiles row, read as the web studio reads it (apps/web
// lib/data/profile.ts getProfile), so a replay on the phone, on the web and in
// the export carries the same handle, colours, badge and end card. Offline, or
// before the row exists, the phone's own brand (lib/hand/creator.ts) stands in.

import { supabase } from '@/services/supabase';
import { getCreator } from '@/lib/hand/creator';
import type { RenderProfile } from '@/lib/replay/web/render';
import type { EndCardDesign } from '@/lib/replay/web/end-card';
import type { EndCardLayout } from '@/lib/replay/web/web-types';

const LAYOUTS: EndCardLayout[] = ['spotlight', 'black', 'brand', 'gradient', 'card', 'lower', 'poster', 'split', 'neon'];

/** The phone's brand as a render profile: right away, without the network (local files can't be drawn, so no avatar or art). */
export function localProfile(): RenderProfile {
    const c = getCreator();
    return {
        handle: c?.handle ?? '', platforms: c?.platforms ?? '', cta: c?.cta ?? 'Follow for more poker',
        primary: c?.primary ?? '#5D3BE7', secondary: c?.secondary ?? '#F26B1D',
        endCard: LAYOUTS.includes(c?.outro as EndCardLayout) ? (c!.outro as EndCardLayout) : 'neon',
        badgeOn: true, avatarUrl: null, endCardDesign: null,
        density: c?.density, sounds: c?.sounds,
    };
}

/** The account's brand as the web draws it, with its end card's style kit; the phone's own when it can't be read. */
export async function renderProfile(): Promise<RenderProfile> {
    const fallback = localProfile();
    const { data, error } = await supabase.from('creator_profiles').select('*').maybeSingle();
    if (error || !data) return fallback;
    const design = (data.end_card_design ?? null) as EndCardDesign | null;
    let kit: RenderProfile['kit'] = null;
    if (design?.kitId) {
        const { data: k } = await supabase.from('reel_kits').select('id, pieces').eq('id', design.kitId).maybeSingle();
        if (k) {
            const pieces: Record<string, string> = {};
            for (const [name, v] of Object.entries((k.pieces ?? {}) as Record<string, unknown>)) {
                const url = typeof v === 'string' ? v : Array.isArray(v) ? (v[0] as { url?: string } | undefined)?.url : (v as { url?: string } | null)?.url;
                if (url) pieces[name] = url;
            }
            kit = { id: String(k.id), pieces };
        }
    }
    return {
        handle: data.handle ?? fallback.handle, avatarUrl: data.avatar_url ?? null, platforms: data.platforms ?? '', cta: data.cta ?? fallback.cta,
        primary: data.primary_color ?? fallback.primary, secondary: data.secondary_color ?? fallback.secondary,
        endCard: LAYOUTS.includes(data.end_card) ? data.end_card : fallback.endCard, badgeOn: data.badge_on ?? true,
        endCardDesign: design, kit, density: data.density ?? undefined, sounds: data.sounds ?? undefined,
    };
}
