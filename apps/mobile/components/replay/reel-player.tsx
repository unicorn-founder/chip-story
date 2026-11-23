// components/replay/reel-player.tsx
//
// A web-format reel (a table replay, with its texts, voice-over subtitles and
// end card) played on the phone exactly as the web studio and the MP4 export
// draw it: a WebView running the web's own renderer (lib/replay/player-html.ts,
// built by scripts/sync-replay.mjs from lib/replay/player/entry.ts). Two ways
// to drive it: the page plays it itself, sounds included, and reports the time
// (the handle: play, pause, seek); or, given `time`, it follows that playhead,
// drawing whatever moment it's on and playing nothing — the hand editor's
// preview, where the editor keeps the clock and plays the sounds itself
// (components/replay/replay-table.tsx).

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import WebView, { type WebViewMessageEvent } from 'react-native-webview';
import { PLAYER_HTML } from '@/lib/replay/player-html';
import type { RenderProfile } from '@/lib/replay/web/render';
import type { ReelDoc } from '@/lib/replay/web/types';

export interface ReelPlayerHandle {
    play(): void;
    pause(): void;
    seek(t: number): void;
}

export interface PlayerDraft { doc: ReelDoc; clipDuration: number | null }

type Message = { type: 'boot' } | { type: 'ready'; total: number; clip: number } | { type: 'time'; t: number } | { type: 'ended' } | { type: 'error'; message: string };

/** The page's origin: a real https one, so the web's /audio sounds and our storage answer it like the studio. */
const BASE = 'https://app.pokercreator.ai/';

export const ReelPlayer = forwardRef<ReelPlayerHandle, {
    draft: PlayerDraft;
    profile: RenderProfile;
    style?: StyleProp<ViewStyle>;
    /** Follow this playhead (seconds) instead of playing: the page draws that moment, and lets touches through. */
    time?: number;
    onReady?: (total: number, clip: number) => void;
    onTime?: (t: number) => void;
    onEnded?: () => void;
}>(function ReelPlayer({ draft, profile, style, time, onReady, onTime, onEnded }, ref) {
    const web = useRef<WebView>(null);
    const booted = useRef(false);
    const latest = useRef({ draft, profile, onReady, onTime, onEnded });
    useEffect(() => { latest.current = { draft, profile, onReady, onTime, onEnded }; });

    const send = useCallback((m: Record<string, unknown>) => {
        if (!booted.current) return;
        web.current?.injectJavaScript(`window.__pc && window.__pc(${JSON.stringify(m)}); true;`);
    }, []);

    const load = useCallback(() => {
        const { draft: d, profile: p } = latest.current;
        send({ type: 'load', draft: { doc: d.doc, read: null, clipDuration: d.clipDuration }, profile: p });
    }, [send]);

    // A changed reel or brand goes in as it is; the page keeps its place.
    useEffect(() => { load(); }, [draft, profile, load]);

    // Following a playhead: one seek a frame at most, the latest moment.
    const wanted = useRef<number | null>(null);
    const frame = useRef<number | null>(null);
    useEffect(() => {
        if (time === undefined) return;
        wanted.current = time;
        frame.current ??= requestAnimationFrame(() => {
            frame.current = null;
            if (wanted.current !== null) send({ type: 'seek', t: wanted.current });
        });
    }, [time, send]);
    useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);

    useImperativeHandle(ref, () => ({
        play: () => send({ type: 'play' }),
        pause: () => send({ type: 'pause' }),
        seek: (t: number) => send({ type: 'seek', t }),
    }), [send]);

    const onMessage = useCallback((e: WebViewMessageEvent) => {
        let m: Message;
        try { m = JSON.parse(e.nativeEvent.data) as Message; } catch { return; }
        if (m.type === 'boot') {
            booted.current = true;
            load();
            if (wanted.current !== null) send({ type: 'seek', t: wanted.current });
        }
        else if (m.type === 'ready') latest.current.onReady?.(m.total, m.clip);
        else if (m.type === 'time') latest.current.onTime?.(m.t);
        else if (m.type === 'ended') latest.current.onEnded?.();
        else if (m.type === 'error') console.warn('[reel player]', m.message);
    }, [load, send]);

    return (
        <View style={[styles.frame, style]} pointerEvents={time === undefined ? 'auto' : 'none'}>
            <WebView
                ref={web}
                source={{ html: PLAYER_HTML, baseUrl: BASE }}
                originWhitelist={['*']}
                onMessage={onMessage}
                // A reload (the page crashed in the background) boots again and takes the reel back.
                onContentProcessDidTerminate={() => { booted.current = false; web.current?.reload(); }}
                javaScriptEnabled
                allowsInlineMediaPlayback
                mediaPlaybackRequiresUserAction={false}
                scrollEnabled={false}
                bounces={false}
                overScrollMode="never"
                showsHorizontalScrollIndicator={false}
                showsVerticalScrollIndicator={false}
                style={styles.web}
                containerStyle={styles.web}
            />
        </View>
    );
});

const styles = StyleSheet.create({
    frame: { aspectRatio: 9 / 16, overflow: 'hidden', backgroundColor: '#000' },
    web: { flex: 1, backgroundColor: '#000' },
});
