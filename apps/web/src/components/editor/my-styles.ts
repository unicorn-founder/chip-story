'use client';

// src/components/editor/my-styles.ts
//
// The styles a creator saved ("mine:" ids), in reel_styles
// (supabase/app/migrations/20261117120000_sync.sql) so the phone shows the same
// ones (apps/mobile/lib/hand/style.ts). Read and written with the browser
// client through the user's session; RLS keeps it to their own rows. Deleting
// one sets deleted_at, so a phone that was offline learns of it.
//
// Until now they lived in this browser's localStorage. The first load with a
// session moves those into the table and forgets them. Without a session (demo
// mode) or before the migration is applied, localStorage it stays.

import { useSyncExternalStore } from 'react';
import { createClient } from '@/lib/supabase/browser';
import { normalizeStyle, type ReelStyle } from '@/lib/reel/style';

const LOCAL_KEY = 'pc.reel.styles';

type Backend = 'pending' | 'table' | 'local';

let list: ReelStyle[] = [];
let backend: Backend = 'pending';
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function parse(raw: unknown): ReelStyle[] {
    return Array.isArray(raw)
        ? raw.filter((x): x is ReelStyle => !!x && typeof x === 'object' && typeof (x as ReelStyle).id === 'string' && (x as ReelStyle).id.startsWith('mine:')).map(normalizeStyle)
        : [];
}

function readLocal(): ReelStyle[] {
    try { return parse(JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]')); } catch { return []; }
}

function writeLocal(next: ReelStyle[]) {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(next)); } catch { /* private mode: this visit only */ }
}

/** PostgREST's answers for a table that isn't there (not migrated yet). */
const isMissingTable = (e: { code?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205');

async function load() {
    const local = readLocal();
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { backend = 'local'; list = local; emit(); return; }
    const { data, error } = await supabase.from('reel_styles').select('id, style').is('deleted_at', null).order('created_at');
    if (error) {
        if (!isMissingTable(error)) console.warn('[styles] load failed', error);
        backend = 'local'; list = local; emit(); return;
    }
    backend = 'table';
    list = parse((data ?? []).map((r) => ({ ...(r.style as ReelStyle), id: r.id as string })));
    emit();
    const moving = local.filter((s) => !list.some((x) => x.id === s.id));
    if (moving.length) {
        const { error: moveError } = await supabase.from('reel_styles').upsert(moving.map((s) => ({ id: s.id, style: s, user_id: session.user.id })), { onConflict: 'user_id,id' });
        if (moveError) { console.warn('[styles] moving this browser’s styles failed', moveError); return; }
        list = [...list, ...moving];
        emit();
    }
    try { localStorage.removeItem(LOCAL_KEY); } catch { /* nothing kept */ }
}

function subscribe(l: () => void) {
    listeners.add(l);
    if (!loading) loading = load().catch((e) => { console.warn('[styles] load failed', e); backend = 'local'; list = readLocal(); emit(); });
    return () => { listeners.delete(l); };
}

const snapshot = () => list;
const empty: ReelStyle[] = [];

/** The creator's saved styles, oldest first. */
export function useMyStyles(): ReelStyle[] {
    return useSyncExternalStore(subscribe, snapshot, () => empty);
}

/** Saves a style (a new one, or one with the same id again). */
export function saveMyStyle(style: ReelStyle) {
    list = [...list.filter((x) => x.id !== style.id), style];
    emit();
    if (backend !== 'table') { writeLocal(list); return; }
    void createClient().from('reel_styles').upsert({ id: style.id, style, deleted_at: null }, { onConflict: 'user_id,id' })
        .then(({ error }) => { if (error) console.warn('[styles] save failed', error); });
}

/** Deletes a saved style; a reel already in it keeps its own copy. */
export function deleteMyStyle(id: string) {
    list = list.filter((x) => x.id !== id);
    emit();
    if (backend !== 'table') { writeLocal(list); return; }
    void createClient().from('reel_styles').update({ deleted_at: new Date().toISOString() }).eq('id', id)
        .then(({ error }) => { if (error) console.warn('[styles] delete failed', error); });
}
