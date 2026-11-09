// components/event/chip-sets.ts
//
// "Reuse chip sets you already photographed" (Figma 58:843) and "Or repeat a
// recent one" (58:691). There is no chip-set table: a set is the chips of an
// earlier event, and events whose chips match (same values and colour names)
// count as one set "used in N events". Sets from the same location rank first.

import { t } from '@/lib/i18n';
import { supabase } from '@/services/supabase';
import type { GameType } from '@/services/events';
import type { ChipDraft, SavedChip } from '@/components/event/chip-capture';

export interface PastEvent {
    id: string;
    name: string;
    location: string | null;
    currency: string;
    buy_in: number | null;
    starting_stack: number | null;
    field_size: number | null;
    game_type: GameType;
    created_at: string;
    event_chips: SavedChip[];
}

export interface ChipSet {
    key: string;
    name: string;
    chips: SavedChip[];
    eventIds: string[];
    location: string | null;
}

/** The user's recent events with their chips, newest first. */
export async function fetchPastEvents(): Promise<PastEvent[]> {
    const { data, error } = await supabase
        .from('events')
        .select('id, name, location, currency, buy_in, starting_stack, field_size, game_type, created_at, event_chips(id, value, color, color_name, photo_url)')
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(40);
    if (error) throw error;
    return (data ?? []) as unknown as PastEvent[];
}

/** "King's Resort, Rozvadov" → "king's resort". */
const place = (location: string | null | undefined) => location?.split(',')[0].trim().toLowerCase() || null;

export function chipSetsFrom(events: PastEvent[], location?: string | null, excludeEventId?: string): ChipSet[] {
    const sets = new Map<string, ChipSet & { last: number }>();
    for (const e of events) {
        if (e.id === excludeEventId || e.event_chips.length === 0) continue;
        const chips = [...e.event_chips].sort((a, b) => a.value - b.value);
        const key = chips.map((c) => `${c.value}:${(c.color_name ?? '').toLowerCase()}`).join('|');
        const found = sets.get(key);
        if (found) {
            found.eventIds.push(e.id);
            continue;
        }
        const where = e.location?.split(',')[0].trim();
        sets.set(key, {
            key,
            name: t.events.chipSets.name(where || e.name),
            chips,
            eventIds: [e.id],
            location: e.location,
            last: new Date(e.created_at).getTime(),
        });
    }
    const here = place(location);
    return [...sets.values()]
        .sort((a, b) =>
            Number(here !== null && place(b.location) === here) - Number(here !== null && place(a.location) === here)
            || b.eventIds.length - a.eventIds.length
            || b.last - a.last)
        .map(({ last: _last, ...set }) => set);
}

/** Drafts of a reused set's chips get this id prefix, so applying another set swaps them out. */
export const REUSED_PREFIX = 'reuse-';

export function chipDraftsFromSet(set: ChipSet): ChipDraft[] {
    return set.chips.map((c) => ({
        id: `${REUSED_PREFIX}${c.id}`,
        uri: c.photo_url ?? '',
        value: c.value,
        color: c.color,
        colorName: c.color_name,
        analyzing: false,
        error: null,
    }));
}
