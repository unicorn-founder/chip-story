// lib/hand/layer-sounds.ts
//
// The reel's added sounds (sound effects, voice-overs, sound from a video)
// heard in the editor's preview, in step with the clip: one player per sound
// layer, playing from the right point of the file while the playhead is inside
// its span, paused outside it. The export mixes them with ffmpeg instead
// (lib/hand/video composite), so this is preview only.
//
// It plays with the phone's silent switch on, as a video does: without that,
// iOS keeps these players quiet wherever no video player is sounding (the end
// card editor). A sound is started once when the playhead enters its span and
// only moved when it drifts, rather than seeked again on every tick while it
// loads, which stutters.

import { useEffect, useRef } from 'react';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { AudioLayer } from '@/lib/hand/store';

/** How far a sound may drift from the playhead before it's moved back in step, seconds. */
const DRIFT = 0.25;

export function useLayerSounds(layers: AudioLayer[], t: number, playing: boolean, muted: boolean) {
    const players = useRef(new Map<string, { uri: string; player: AudioPlayer }>());
    /** The layers playing now: started once, paused when they leave their span. */
    const started = useRef(new Set<string>());
    useEffect(() => { void setAudioModeAsync({ playsInSilentMode: true }).catch(() => {}); }, []);

    // One player per layer, made when it appears, dropped when it goes or its file changes.
    const files = layers.map((l) => `${l.id}=${l.uri}`).join('|');
    useEffect(() => {
        const now = new Map(layers.map((l) => [l.id, l.uri]));
        for (const [id, p] of players.current) {
            if (now.get(id) !== p.uri) { p.player.remove(); players.current.delete(id); started.current.delete(id); }
        }
        for (const l of layers) {
            if (!players.current.has(l.id)) players.current.set(l.id, { uri: l.uri, player: createAudioPlayer(l.uri) });
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [files]);
    useEffect(() => () => {
        for (const p of players.current.values()) p.player.remove();
        players.current.clear();
    }, []);

    useEffect(() => {
        for (const l of layers) {
            const player = players.current.get(l.id)?.player;
            if (!player) continue;
            // Auto sounds may be turned up past 1 to sit with a loud clip; the player stops at 1, the export doesn't.
            player.volume = Math.min(1, l.volume);
            if (playing && !muted && t >= l.from && t < l.to) {
                const at = l.offset + (t - l.from);
                if (!started.current.has(l.id)) {
                    started.current.add(l.id);
                    void player.seekTo(at).catch(() => {});
                    player.play();
                } else if (player.playing && Math.abs(player.currentTime - at) > DRIFT) {
                    void player.seekTo(at).catch(() => {});
                }
            } else if (started.current.has(l.id)) {
                started.current.delete(l.id);
                player.pause();
            }
        }
    }, [layers, t, playing, muted]);
}
