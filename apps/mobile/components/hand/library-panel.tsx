// components/hand/library-panel.tsx
//
// The reel editor's Photos drawer: the latest photos (to add as a picture on
// the reel) or videos (whose sound is added as an audio layer), newest first,
// in the bottom area like the other tool panels. ph:// URIs render in
// expo-image; the file URI ffmpeg and the export need is fetched on pick.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as MediaLibrary from 'expo-media-library';
import { Image } from 'expo-image';
import { font, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Panel } from '@/components/editor/chrome';
import { clock } from '@/lib/hand/timeline';

export interface PickedAsset {
    /** file:// URI. */
    uri: string;
    width: number;
    height: number;
    duration: number;
    filename: string;
}

const CELL = 76;

export function LibraryPanel({ kind, title, hint, onPick, onDone }: {
    kind: 'photo' | 'video'; title: string; hint: string;
    /** Awaited: the cell shows a spinner until the editor has added it. */
    onPick: (asset: PickedAsset) => void | Promise<void>; onDone: () => void;
}) {
    const { c } = useTheme();
    const [assets, setAssets] = useState<MediaLibrary.Asset[] | null>(null);
    const [denied, setDenied] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);

    useEffect(() => {
        (async () => {
            const { status } = await MediaLibrary.requestPermissionsAsync(false);
            if (status !== 'granted') { setDenied(true); return; }
            const page = await MediaLibrary.getAssetsAsync({ first: 40, mediaType: kind, sortBy: [[MediaLibrary.SortBy.creationTime, false]] });
            setAssets(page.assets);
        })().catch(() => setDenied(true));
    }, [kind]);

    async function pick(a: MediaLibrary.Asset) {
        if (busy) return;
        setBusy(a.id);
        try {
            const info = await MediaLibrary.getAssetInfoAsync(a.id);
            await onPick({ uri: info.localUri ?? info.uri, width: a.width, height: a.height, duration: a.duration, filename: a.filename });
        } finally {
            setBusy(null);
        }
    }

    return (
        <Panel tabs={[{ key: kind, label: title }]} tab={kind} onTab={() => {}} onDone={onDone}>
            <View style={{ paddingTop: 10, gap: 10, flex: 1 }}>
                <Text style={[s.hint, { color: c.textSecondary }]}>{denied ? 'Allow photo access in Settings to use your own photos and videos.' : hint}</Text>
                {!assets && !denied ? <ActivityIndicator color={c.accentInk} /> : null}
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.grid}>
                    {assets?.map((a) => (
                        <Pressable key={a.id} onPress={() => void pick(a)} style={[s.cell, { backgroundColor: c.raised }]} accessibilityLabel={`Add ${a.filename}`}>
                            <Image source={{ uri: a.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                            {kind === 'video' ? <Text style={s.length}>{clock(a.duration)}</Text> : null}
                            {busy === a.id ? <View style={[StyleSheet.absoluteFill, s.busy]}><ActivityIndicator color="#FFFFFF" /></View> : null}
                        </Pressable>
                    ))}
                </ScrollView>
            </View>
        </Panel>
    );
}

const s = StyleSheet.create({
    hint: { fontFamily: font.sans, fontSize: 12 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 12 },
    cell: { width: CELL, height: CELL, borderRadius: radius.xs, overflow: 'hidden', justifyContent: 'flex-end' },
    length: { alignSelf: 'flex-end', margin: 4, paddingHorizontal: 4, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.55)', fontFamily: font.monoMedium, fontSize: 9, color: '#FFFFFF' },
    busy: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
});
