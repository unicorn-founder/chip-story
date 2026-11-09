// components/event/chip-capture.ts
//
// Photographing chip faces, shared by New event — 3 chips (Figma 58:843), Set
// up chips and Event — manage chips (59:911): the camera state behind the
// chip-face camera (59:781), the reference-chip analysis call and saving chips
// to event_chips. The camera stays open between shots so a whole set is
// photographed in one go; each read shows up in the camera and in the list.

import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { Camera, type CameraView } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import { formatNumber } from '@/components/cs/layout';
import { t } from '@/lib/i18n';
import { en } from '@/lib/i18n/events/en';

/** A chip being set up: a photo, what the analysis read from it, and whether it is already saved. */
export interface ChipDraft {
    id: string;
    /** Local file, the storage URL of a reused chip, or '' for none. */
    uri: string;
    value: number | null;
    color: string | null;
    colorName: string | null;
    analyzing: boolean;
    error: 'error' | 'inconclusive' | null;
    /** Already a row in event_chips; `id` is then the row id. */
    existing?: boolean;
}

/** An event_chips row. */
export interface SavedChip {
    id: string;
    value: number;
    color: string | null;
    color_name: string | null;
    photo_url: string | null;
}

/** What the camera shows under the ring after a shot. */
export type CameraStatus =
    | { kind: 'reading' }
    | { kind: 'read'; label: string }
    | { kind: 'unread' | 'multiple' | 'none' | 'failed' };

export function parseChipValue(text: string): number | null {
    const n = parseInt(text.replace(/\D/g, ''), 10);
    return isNaN(n) ? null : n;
}

/** Grouped for display ("25,000"), without rounding fractional values from the analysis. */
export function formatChipValue(value: number): string {
    return Number.isInteger(value) ? formatNumber(value) : String(value);
}

/**
 * A chip's colour name as shown: "Green" reads "Grün" in German. The stored
 * name stays English, since the count pipeline matches colour names in
 * English; a name we don't know (typed by hand) is shown as it is.
 */
export function colorLabel(name: string | null): string | null {
    if (!name) return name;
    const shown: Record<string, string> = t.events.chipColors;
    return shown[name.trim().toLowerCase()] ?? name;
}

/** The other way, for saving: a known colour typed in the app's language goes back to its English name ("Rot" → "Red"). */
export function colorData(typed: string | null): string | null {
    const text = typed?.trim();
    if (!text) return null;
    const shown: Record<string, string> = t.events.chipColors;
    const english: Record<string, string> = en.chipColors;
    const key = Object.keys(shown).find((k) => shown[k].toLowerCase() === text.toLowerCase());
    return key ? english[key] : text;
}

/** "Green · 1,000". */
export function chipLabel(chip: Pick<ChipDraft, 'colorName' | 'value'>): string {
    return [colorLabel(chip.colorName), chip.value != null ? formatChipValue(chip.value) : null].filter(Boolean).join(' · ');
}

/** Read, and either read cleanly or completed by hand. The same rule the old screens saved with. */
export function chipComplete(chip: ChipDraft): boolean {
    return !chip.analyzing && chip.value !== null && (chip.error === null || !!chip.colorName?.trim());
}

export function savedToDraft(row: SavedChip): ChipDraft {
    return {
        id: row.id, uri: row.photo_url ?? '', value: row.value, color: row.color,
        colorName: row.color_name, analyzing: false, error: null, existing: true,
    };
}

let seq = 0;
const batchId = () => `${Date.now()}-${seq++}`;

type Read = { value: number | null; color: string | null; colorName: string | null };

export function useChipCapture({ initial = [], onRead }: {
    initial?: ChipDraft[];
    /** Called with chips the analysis read cleanly (value and colour), e.g. to save them straight away. */
    onRead?: (chips: ChipDraft[]) => void;
} = {}) {
    const [chips, setChips] = useState<ChipDraft[]>(initial);
    const [cameraOpen, setCameraOpen] = useState(false);
    const [capturing, setCapturing] = useState(false);
    const [status, setStatus] = useState<CameraStatus | null>(null);
    const cameraRef = useRef<CameraView>(null);
    // Whether the camera is still up when a slow analysis comes back; if not, problems need an alert.
    const openRef = useRef(false);

    async function openCamera() {
        const perm = await Camera.requestCameraPermissionsAsync();
        if (!perm.granted) {
            Alert.alert(t.events.capture.cameraNeeded, t.events.capture.cameraNeededBody);
            return;
        }
        setStatus(null);
        openRef.current = true;
        setCameraOpen(true);
    }

    function closeCamera() {
        openRef.current = false;
        setCameraOpen(false);
    }

    async function capture() {
        if (!cameraRef.current || capturing) return;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        setCapturing(true);
        try {
            // Full frame, uploaded as multipart so a JSON body limit cannot clip it.
            const photo = await cameraRef.current.takePictureAsync({ quality: 1 });
            if (photo) void analyze(photo.uri);
        } catch (e) {
            console.error('chip capture error:', e);
        } finally {
            setCapturing(false);
        }
    }

    async function analyze(uri: string) {
        const batch = batchId();
        const pending = `${batch}-pending`;
        setChips((prev) => [...prev, { id: pending, uri, value: null, color: null, colorName: null, analyzing: true, error: null }]);
        setStatus({ kind: 'reading' });

        const reject = (kind: 'multiple' | 'none') => {
            setChips((prev) => prev.filter((c) => c.id !== pending)); // no junk reference row
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            setStatus({ kind });
            if (!openRef.current) {
                Alert.alert(
                    kind === 'multiple' ? t.events.capture.oneAtATime : t.events.capture.noChip,
                    kind === 'multiple' ? t.events.capture.oneAtATimeBody : t.events.capture.noChipBody,
                );
            }
        };

        try {
            // Do not set Content-Type: fetch adds the multipart boundary.
            const form = new FormData();
            form.append('image', { uri, name: 'chip.jpg', type: 'image/jpeg' } as unknown as Blob);
            const response = await fetch(`${API_BASE_URL}/api/chips/analysis/new`, { method: 'POST', body: form });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();

            if (data.status === 'multiple' || data.status === 'none') {
                reject(data.status);
                return;
            }

            const list: Read[] = Array.isArray(data.chips) ? data.chips : [data];
            const read: ChipDraft[] = list.filter((c) => c.value !== null).map((c, i) => ({
                id: `${batch}-${i}`, uri, value: c.value, color: c.color, colorName: c.colorName, analyzing: false, error: null,
            }));
            const unread: ChipDraft[] = list.filter((c) => c.value === null).map((c, i) => ({
                id: `${batch}-inc-${i}`, uri, value: null, color: c.color, colorName: c.colorName, analyzing: false, error: 'inconclusive',
            }));
            if (read.length === 0 && unread.length === 0) {
                reject('none');
                return;
            }

            setChips((prev) => [...prev.filter((c) => c.id !== pending), ...read, ...unread]);
            if (read.length > 0) {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                setStatus({ kind: 'read', label: chipLabel(read[0]) });
                onRead?.(read.filter((c) => !!c.colorName?.trim()));
            } else {
                setStatus({ kind: 'unread' });
            }
        } catch {
            setChips((prev) => prev.map((c) => (c.id === pending ? { ...c, analyzing: false, error: 'error' } : c)));
            setStatus({ kind: 'failed' });
        }
    }

    /** An empty chip to type in, for one the camera will not take (a plaque, an odd shape) or that is not to hand. */
    function addManual() {
        void Haptics.selectionAsync();
        setChips((prev) => [...prev, { id: `${batchId()}-typed`, uri: '', value: null, color: null, colorName: null, analyzing: false, error: null }]);
    }

    function update(id: string, patch: Partial<ChipDraft>) {
        setChips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    }

    function remove(id: string) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setChips((prev) => prev.filter((c) => c.id !== id));
    }

    return {
        chips, setChips, addManual, update, remove,
        cameraRef, cameraOpen, openCamera, closeCamera, capture, capturing, status,
        /** Every chip read or filled in, nothing still analysing. */
        ready: chips.every(chipComplete),
    };
}

export type ChipCapture = ReturnType<typeof useChipCapture>;

/** Where the chip's photo lives: a reused chip keeps its storage URL, a new one is uploaded. */
async function chipPhotoUrl(eventId: string, chip: ChipDraft): Promise<string | null> {
    if (!chip.uri) return null;
    if (/^https?:\/\//.test(chip.uri)) return chip.uri;
    try {
        const bytes = new Uint8Array(await (await fetch(chip.uri)).arrayBuffer());
        const path = `${eventId}/chips/${chip.id}.jpg`;
        const { error } = await supabase.storage.from('chip-photos').upload(path, bytes, { contentType: 'image/jpeg', upsert: true });
        if (error) throw error;
        return supabase.storage.from('chip-photos').getPublicUrl(path).data.publicUrl;
    } catch (e) {
        console.error('uploadChipPhoto error:', e);
        return null;
    }
}

/** Uploads the photos and inserts the chips into event_chips; returns the new rows in the same order. */
export async function saveEventChips(eventId: string, chips: ChipDraft[]): Promise<SavedChip[]> {
    if (chips.length === 0) return [];
    const rows = await Promise.all(chips.map(async (chip) => ({
        event_id: eventId,
        value: chip.value!,
        color: chip.color,
        color_name: colorData(chip.colorName),
        photo_url: await chipPhotoUrl(eventId, chip),
    })));
    const { data, error } = await supabase.from('event_chips').insert(rows).select('id, value, color, color_name, photo_url');
    if (error) throw error;
    return (data ?? []) as SavedChip[];
}
