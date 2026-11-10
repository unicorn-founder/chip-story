'use server';

// src/app/(studio)/brand/actions.ts
//
// The one write to creator_profiles: the brand kit autosaves through it, and
// Settings saves notifications, the reel language and the currency through it.
// An upsert on user_id with only the columns given, so a first save makes the
// row (the rest take their defaults) and later saves touch nothing else.
//
// Goes through the user's session; RLS keeps it to their own row. Every value
// is checked here too, since a Server Action can be called with anything.

import { createClient } from '@/lib/supabase/server';
import { isDemo } from '@/lib/demo';
import { CURRENCIES } from '@/lib/format';
import { END_CARDS, type EndCardLayout } from '@/lib/data/profile';
import { cleanHandle, normalizeHex, type ProfilePatch, type SaveResult } from '@/components/brand/brand';
import { checkDesign } from '@/lib/reel/end-card-check';

const NOTIFY_KINDS = ['ready', 'check', 'posting', 'billing', 'tips'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const unit = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);

/** Only our own storage: the avatar is drawn into every reel. */
function avatarOk(url: string): boolean {
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
    return !!base && url.startsWith(`${base}/storage/v1/object/public/chip-photos/avatars/`);
}

export async function saveProfile(patch: ProfilePatch): Promise<SaveResult> {
    if (isDemo()) return { ok: false, error: 'Demo mode doesn’t save changes.' };
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: 'You’re signed out. Sign in again to save.' };

    const row: Record<string, unknown> = {};
    if (patch.handle !== undefined) row.handle = cleanHandle(text(patch.handle, 40)) || null;
    if (patch.platforms !== undefined) row.platforms = text(patch.platforms, 60) || null;
    if (patch.cta !== undefined) row.cta = text(patch.cta, 60);
    if (patch.avatarUrl !== undefined) {
        if (patch.avatarUrl !== null && !avatarOk(patch.avatarUrl)) return { ok: false, error: 'That photo can’t be used.' };
        row.avatar_url = patch.avatarUrl;
    }
    for (const [key, column] of [['primary', 'primary_color'], ['secondary', 'secondary_color']] as const) {
        if (patch[key] === undefined) continue;
        const hex = normalizeHex(String(patch[key]));
        if (!hex) return { ok: false, error: 'Colours need to be a hex value like #5D3BE7.' };
        row[column] = hex;
    }
    if (patch.endCard !== undefined) {
        if (!END_CARDS.includes(patch.endCard as EndCardLayout)) return { ok: false, error: 'Pick one of the end cards.' };
        row.end_card = patch.endCard;
    }
    if (patch.endCardOn !== undefined) row.end_card_on = !!patch.endCardOn;
    if (patch.badgeOn !== undefined) row.badge_on = !!patch.badgeOn;
    if (patch.density !== undefined) row.density = unit(patch.density) ?? 0.5;
    if (patch.sounds !== undefined) row.sounds = unit(patch.sounds) ?? 0.5;
    if (patch.kitId !== undefined) {
        if (patch.kitId !== null) {
            if (!UUID.test(patch.kitId)) return { ok: false, error: 'That style can’t be used.' };
            // RLS shows only the user's own kits, so this also checks whose it is.
            const { data: kit } = await supabase.from('reel_kits').select('status').eq('id', patch.kitId).maybeSingle();
            if (!kit || kit.status !== 'ready') return { ok: false, error: 'That style isn’t ready yet.' };
        }
        row.kit_id = patch.kitId;
    }
    if (patch.reelLang !== undefined) {
        if (patch.reelLang !== 'en') return { ok: false, error: 'Reels are in English for now.' };
        row.reel_lang = patch.reelLang;
    }
    if (patch.currency !== undefined) {
        if (!CURRENCIES.includes(patch.currency)) return { ok: false, error: 'Pick one of the currencies.' };
        row.currency = patch.currency;
    }
    if (patch.notify !== undefined) {
        const notify: Record<string, { email: boolean; phone: boolean }> = {};
        for (const kind of NOTIFY_KINDS) {
            const v = patch.notify?.[kind];
            if (v) notify[kind] = { email: !!v.email, phone: !!v.phone };
        }
        // Trial and billing reminders can't be turned off.
        notify.billing = { email: true, phone: true };
        row.notify = notify;
    }
    if (patch.endCardDesign !== undefined) {
        if (patch.endCardDesign === null) row.end_card_design = null;
        else {
            const checked = checkDesign(patch.endCardDesign);
            if (!checked.ok) return { ok: false, error: checked.error };
            row.end_card_design = checked.design;
        }
    }
    if (!Object.keys(row).length) return { ok: true };

    const { error } = await supabase
        .from('creator_profiles')
        .upsert({ ...row, user_id: user.id, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) {
        const missingTable = error.code === '42P01' || error.code === 'PGRST205';
        // The end card's column comes with its own migration (20261111090000_end_card_design.sql).
        const missingColumn = error.code === '42703' || error.code === 'PGRST204';
        console.error('[web] save creator profile failed', error);
        if (missingColumn && 'end_card_design' in row) return { ok: false, error: 'The end card can’t be saved yet: its database column isn’t there. Apply the end card migration.', missingTable: true };
        return { ok: false, error: missingTable ? 'Your brand kit can’t be saved yet.' : 'Couldn’t save your changes. Try again.', missingTable };
    }
    return { ok: true };
}
