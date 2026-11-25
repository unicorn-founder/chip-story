// src/app/(studio)/tournaments/data.ts
//
// The reads only the Tournaments pages need, beside lib/data/events.ts: an
// event's chips (event_chips), its timeline moments (event_moments), and how
// many chips each scanned stack counted (stack_snapshots.chip_counts, which
// lib/events.ts leaves out of its select). Through the user's session, or the
// demo fixtures in demo mode. The stills made from an event are in
// lib/data/stills.ts, since Home and Reels read them too.
//
// event_moments may not be migrated yet; like the phone (services/moments.ts),
// a failed read then means none rather than a broken page.

import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { DEMO_EVENT_CHIPS, DEMO_MOMENTS, isDemo } from '@/lib/demo';
import { chipsIn, type EventChip, type Moment } from '@/components/tournaments/lib';

export async function getEventChips(eventId: string): Promise<EventChip[]> {
    if (isDemo()) return DEMO_EVENT_CHIPS.filter((c) => c.event_id === eventId);
    const supabase = await createClient();
    const { data, error } = await supabase
        .from('event_chips')
        .select('id, value, color, color_name, photo_url')
        .eq('event_id', eventId)
        .order('value', { ascending: true });
    if (error) {
        console.error('[web] event chips read failed', error);
        return [];
    }
    return (data ?? []).map((c) => ({ ...c, value: Number(c.value) })) as EventChip[];
}

/** Moments of the given events, oldest first. */
export async function getMoments(eventIds: string[]): Promise<Moment[]> {
    if (eventIds.length === 0) return [];
    if (isDemo()) return DEMO_MOMENTS.filter((m) => eventIds.includes(m.event_id));
    const supabase = await createClient();
    const { data, error } = await supabase
        .from('event_moments')
        .select('id, event_id, kind, photo_url, body, created_at')
        .in('event_id', eventIds)
        .order('created_at', { ascending: true });
    if (error) return [];
    return (data ?? []) as Moment[];
}

/** Snapshot id → chips counted, for the event's scanned stacks. */
export async function getChipsCounted(eventId: string): Promise<Record<string, number>> {
    if (isDemo()) return {};
    const supabase = await createClient();
    const { data, error } = await supabase
        .from('stack_snapshots')
        .select('id, chip_counts')
        .eq('event_id', eventId)
        .not('chip_counts', 'is', null);
    if (error) return {};
    return Object.fromEntries((data ?? []).map((r) => [r.id as string, chipsIn(r.chip_counts as { count: number }[] | null)]));
}
