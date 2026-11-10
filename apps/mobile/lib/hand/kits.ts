// lib/hand/kits.ts
//
// Style kits: a whole look for a hand reel drawn as art — a board plate with
// five card slots, a player plate with two card slots, a name bar and an equity
// bar, three callout bubbles (check, bet, all in), a card back, a cutaway card,
// stickers and an end card. The backend draws a kit from the user's description
// (apps/backend/src/app/lib/kits) and measures where cards and text go, as
// fractions of each piece; the reel draws every card, name, amount and equity in
// code on top (components/hand/kit-overlay.tsx), never as art.
//
// Chipmon ships with the app (assets/kits/chipmon) as the built-in example.
// The user's own kits are rows of `reel_kits` on the App project, their pieces
// PNGs in storage; they're copied into the app's documents once, so the preview
// and the export never wait on the network.
//
// A kit also has its own sound effects, one per moment auto sounds use (a pop,
// a whoosh, two card reveals, an impact, a riser, a win and a lose sting;
// lib/hand/autosound.ts), as WAVs (m4a for Chipmon). Kits drawn before sound
// packs have none, and auto sounds use the built-in ones.

import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { Asset } from 'expo-asset';
import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import { t } from '@/lib/i18n';
import { rebaseFiles } from '@/lib/hand/store';

/** A box inside a piece, as fractions of its width and height. */
export interface Box { x: number; y: number; w: number; h: number }

export interface KitPiece { url: string; w: number; h: number }
export type KitSticker = KitPiece & { name: string; role?: 'win' | 'lose' };
export type KitSoundSlot = 'pop' | 'whoosh' | 'card' | 'card-2' | 'impact' | 'riser' | 'win' | 'lose';
/** A sound in storage (a file name for Chipmon) and how long it plays, in seconds. */
export interface KitSound { url: string; length: number }

/** The kit as the backend stores it (`reel_kits`); apps/backend/src/app/lib/kits/types.ts is the same shape. */
export interface KitDef {
    id: string;
    name: string;
    prompt: string;
    status: 'drawing' | 'ready' | 'failed';
    progress: { done: number; total: number };
    palette: string[];
    pieces: {
        mascot: KitPiece;
        board: KitPiece & { slots: Box[] };
        nameplate: KitPiece & { slots: Box[]; name: Box; bar: Box };
        check: KitPiece & { text: Box };
        bet: KitPiece & { text: Box };
        allin: KitPiece & { text: Box };
        cardBack: KitPiece;
        cutaway: KitPiece & { title: Box; art: Box; body: Box };
        stickers: KitSticker[];
        endcard: KitPiece;
        sounds?: Partial<Record<KitSoundSlot, KitSound>>;
    };
}

export type PieceKey = Exclude<keyof KitDef['pieces'], 'stickers' | 'sounds'>;
export type BubbleKind = 'check' | 'bet' | 'allin';
/** What an Image can draw: a bundled asset or a file. */
export type PieceSource = number | { uri: string };

/** A kit ready to draw: its pieces resolved to images on the phone. */
export interface Kit extends KitDef {
    source: (key: PieceKey) => PieceSource;
    stickerSource: (name: string) => PieceSource | null;
    /** Where the kit's sound for `slot` is on the phone, or null without one; ensureKitSounds puts it there. */
    soundFile: (slot: KitSoundSlot) => string | null;
}

// ── Geometry ─────────────────────────────────────────────────────────

/** Widths at scale 1 on the 360-wide reel canvas: what the layout, the drawing and the editor's handles use. */
export const KIT_W = { board: 848 / 3, plate: 560 / 3, bubble: 540 / 3 } as const;
/** Between two stacked plates. */
export const PLATE_GAP = 10 / 3;

const heightOf = (kit: KitDef, piece: 'board' | 'nameplate' | BubbleKind, w: number) => (w * kit.pieces[piece].h) / kit.pieces[piece].w;
export const plateHeight = (kit: KitDef) => heightOf(kit, 'nameplate', KIT_W.plate);
/** The players' stacked plates' height at scale 1. */
export const platesHeight = (kit: KitDef, rows: number) => rows * plateHeight(kit) + Math.max(0, rows - 1) * PLATE_GAP;
export const boardHeight = (kit: KitDef) => heightOf(kit, 'board', KIT_W.board);
export const bubbleHeight = (kit: KitDef, kind: BubbleKind) => heightOf(kit, kind, KIT_W.bubble);

// ── Built in ─────────────────────────────────────────────────────────

const CHIPMON_DEF = require('@/assets/kits/chipmon/kit.json') as Omit<KitDef, 'pieces'> & { pieces: Record<string, unknown> };
const CHIPMON_FILES: Record<PieceKey, number> = {
    mascot: require('@/assets/kits/chipmon/mascot.png'),
    board: require('@/assets/kits/chipmon/board.png'),
    nameplate: require('@/assets/kits/chipmon/nameplate.png'),
    check: require('@/assets/kits/chipmon/check.png'),
    bet: require('@/assets/kits/chipmon/bet.png'),
    allin: require('@/assets/kits/chipmon/allin.png'),
    cardBack: require('@/assets/kits/chipmon/cardBack.png'),
    cutaway: require('@/assets/kits/chipmon/cutaway.png'),
    endcard: require('@/assets/kits/chipmon/endcard.png'),
};
const CHIPMON_STICKERS: Record<string, number> = {
    joy: require('@/assets/kits/chipmon/sticker-joy.png'),
    heartbreak: require('@/assets/kits/chipmon/sticker-heartbreak.png'),
    orb: require('@/assets/kits/chipmon/sticker-orb.png'),
    sparkle: require('@/assets/kits/chipmon/sticker-sparkle.png'),
};

const CHIPMON_SOUNDS: Record<KitSoundSlot, number> = {
    pop: require('@/assets/kits/chipmon/sound-pop.m4a'),
    whoosh: require('@/assets/kits/chipmon/sound-whoosh.m4a'),
    card: require('@/assets/kits/chipmon/sound-card.m4a'),
    'card-2': require('@/assets/kits/chipmon/sound-card-2.m4a'),
    impact: require('@/assets/kits/chipmon/sound-impact.m4a'),
    riser: require('@/assets/kits/chipmon/sound-riser.m4a'),
    win: require('@/assets/kits/chipmon/sound-win.m4a'),
    lose: require('@/assets/kits/chipmon/sound-lose.m4a'),
};

export const CHIPMON_ID = 'builtin:chipmon';

const KITS_DIR = `${FileSystem.documentDirectory}kits/`;
/** A kit's folder in documents; built-in ids have a colon, which stays out of paths. */
const kitDir = (id: string) => `${KITS_DIR}${id.replace(/[^\w-]/g, '-')}/`;

const CHIPMON: Kit = {
    ...(CHIPMON_DEF as unknown as KitDef),
    source: (key) => CHIPMON_FILES[key],
    stickerSource: (name) => CHIPMON_STICKERS[name] ?? null,
    soundFile: (slot) => (CHIPMON_DEF.pieces as KitDef['pieces']).sounds?.[slot] ? `${kitDir(CHIPMON_ID)}sound-${slot}.m4a` : null,
};

export const BUILT_IN_KITS: Kit[] = [CHIPMON];

// ── The user's own ───────────────────────────────────────────────────

const CACHE_KEY = 'reel_kits_v1';
/** A piece's file in documents, named as stored: a redrawn piece is a new file, so it's fetched again. */
const pieceFile = (id: string, url: string) => `${kitDir(id)}${url.split('/').pop()?.split('?')[0] ?? 'piece.png'}`;

/** A kit of the user's, drawn from the files copied into documents. */
function local(def: KitDef): Kit {
    return {
        ...def,
        source: (key) => ({ uri: pieceFile(def.id, def.pieces[key].url) }),
        stickerSource: (name) => {
            const s = def.pieces.stickers.find((x) => x.name === name);
            return s ? { uri: pieceFile(def.id, s.url) } : null;
        },
        soundFile: (slot) => {
            const s = def.pieces.sounds?.[slot];
            return s ? pieceFile(def.id, s.url) : null;
        },
    };
}

let mine: Kit[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** The kits saved on the phone, restored at launch. */
export const kitsRestored: Promise<void> = AsyncStorage.getItem(CACHE_KEY).then((raw) => {
    // Their files live in the app's container, which moves on every update.
    if (raw) mine = (JSON.parse(rebaseFiles(raw)) as KitDef[]).map(local);
    emit();
}).catch(() => {});

function save() {
    void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(mine.map(({ source: _s, stickerSource: _t, soundFile: _f, ...def }) => def))).catch(() => {});
}

/** Copies a kit's pieces into documents; resolves once every file is there. */
async function download(def: KitDef): Promise<void> {
    await FileSystem.makeDirectoryAsync(kitDir(def.id), { intermediates: true });
    const urls = [
        ...(Object.keys(def.pieces) as (keyof KitDef['pieces'])[]).filter((k): k is PieceKey => k !== 'stickers' && k !== 'sounds').map((k) => def.pieces[k].url),
        ...def.pieces.stickers.map((s) => s.url),
        ...Object.values(def.pieces.sounds ?? {}).map((s) => s.url),
    ];
    await Promise.all(urls.map(async (url) => {
        const to = pieceFile(def.id, url);
        const there = await FileSystem.getInfoAsync(to);
        if (!there.exists) await FileSystem.downloadAsync(url, to);
    }));
}

/**
 * Fetches the user's kits and brings their pieces onto the phone. Kits still
 * being drawn are listed (with their progress) but not downloaded yet. Fails
 * quietly offline or before the kits table exists: the cached list stays.
 */
export async function refreshKits(): Promise<void> {
    const { data, error } = await supabase.from('reel_kits').select('id, name, prompt, status, progress, palette, pieces').order('created_at', { ascending: false });
    if (error || !data) return;
    const defs = data as KitDef[];
    await Promise.all(defs.filter((d) => d.status === 'ready').map((d) => download(d).catch(() => {})));
    mine = defs.map(local);
    save();
    emit();
}

/**
 * Makes sure the kit's sounds are on the phone before they play or go into an
 * export: the user's kits came down with their pieces; Chipmon's are copied
 * out of the app once.
 */
export async function ensureKitSounds(kit: Kit | null): Promise<void> {
    if (kit?.id !== CHIPMON_ID) return;
    await FileSystem.makeDirectoryAsync(kitDir(CHIPMON_ID), { intermediates: true });
    await Promise.all((Object.keys(CHIPMON_SOUNDS) as KitSoundSlot[]).map(async (slot) => {
        const to = kit.soundFile(slot);
        if (!to || (await FileSystem.getInfoAsync(to)).exists) return;
        const asset = Asset.fromModule(CHIPMON_SOUNDS[slot]);
        await asset.downloadAsync();
        if (asset.localUri) await FileSystem.copyAsync({ from: asset.localUri, to });
    }));
}

/** The kit's sounds as auto sounds use them: each slot's file and length. */
export function kitSounds(kit: Kit | null): { name: string; sounds: Partial<Record<KitSoundSlot, { uri: string; length: number }>> } | undefined {
    const defs = kit?.pieces.sounds;
    if (!kit || !defs) return undefined;
    const sounds: Partial<Record<KitSoundSlot, { uri: string; length: number }>> = {};
    for (const slot of Object.keys(defs) as KitSoundSlot[]) {
        const uri = kit.soundFile(slot);
        if (uri) sounds[slot] = { uri, length: defs[slot]!.length };
    }
    return { name: kit.name, sounds };
}

export function allKits(): Kit[] {
    return [...mine, ...BUILT_IN_KITS];
}

export function kitById(id: string | null | undefined): Kit | null {
    if (!id) return null;
    return allKits().find((k) => k.id === id && k.status === 'ready') ?? null;
}

/** How often the list is fetched again while a kit is being drawn (about a minute in all). */
const DRAWING_POLL_MS = 5000;

export function useKits(): Kit[] {
    const list = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => mine, () => mine);
    useEffect(() => { void refreshKits(); }, []);
    // Follows a kit being drawn until it is ready or failed.
    const drawing = list.some((k) => k.status === 'drawing');
    useEffect(() => {
        if (!drawing) return;
        const timer = setInterval(() => { void refreshKits(); }, DRAWING_POLL_MS);
        return () => clearInterval(timer);
    }, [drawing]);
    return [...list, ...BUILT_IN_KITS];
}

/**
 * Starts drawing a style kit from the user's description (/api/kits): answers
 * with its id at once, and the kit is listed as drawing until it's ready, about
 * a minute later (the user also gets a push). Counts as one of the month's new
 * styles; a refusal says why.
 */
export async function createKit(prompt: string): Promise<string> {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${API_BASE_URL}/api/kits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ prompt }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.kitId) throw new Error(body?.error ?? t.hand.style.createFailed);
    await refreshKits();
    return body.kitId as string;
}

export function useKit(id: string | null | undefined): Kit | null {
    useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => mine, () => mine);
    return kitById(id);
}
