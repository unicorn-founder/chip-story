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
//
// Light on the players, which matters on a phone with many of them (a table
// replay has a sound for every chip and card, 20 or more): a volume is set only
// when it changes, a playing sound's position is checked at most twice a second,
// and the players keep the audio session on, so it isn't switched off and on
// again between one short sound and the next (it's switched on when the editor
// opens, so a sound's first moment isn't lost while it starts up).
//
// Seeks are exact: by default AVPlayer may land wherever is cheapest, which in
// an MP3 (a voice-over) can be a second off, so the drift check seeked again and
// again (a stutter) and a sound began in the wrong place. A sound that has to be
// moved first starts only once it's there.

import { useEffect, useRef } from 'react';
import { createAudioPlayer, setAudioModeAsync, setIsAudioActiveAsync, type AudioPlayer } from 'expo-audio';
import type { AudioLayer } from '@/lib/hand/store';

/** How far a sound may drift from the playhead before it's moved back in step, seconds. */
const DRIFT = 0.3;
/** How often a playing sound's position is checked against the playhead, ms. */
const CHECK_MS = 500;
/** Close enough to start from where a sound already is, seconds. */
const NEAR = 0.05;

/** To that moment exactly. */
const seekExact = (player: AudioPlayer, at: number) => player.seekTo(at, 0, 0);

interface Voice { uri: string; player: AudioPlayer; volume: number; checked: number }

export function useLayerSounds(layers: AudioLayer[], t: number, playing: boolean, muted: boolean) {
    const players = useRef(new Map<string, Voice>());
    /** The layers playing now: started once, paused when they leave their span. */
    const started = useRef(new Set<string>());
    useEffect(() => {
        void setAudioModeAsync({ playsInSilentMode: true }).then(() => setIsAudioActiveAsync(true)).catch(() => {});
    }, []);

    // One player per layer, made when it appears, dropped when it goes or its file changes.
    const files = layers.map((l) => `${l.id}=${l.uri}`).join('|');
    useEffect(() => {
        const now = new Map(layers.map((l) => [l.id, l.uri]));
        for (const [id, p] of players.current) {
            if (now.get(id) !== p.uri) { p.player.remove(); players.current.delete(id); started.current.delete(id); }
        }
        for (const l of layers) {
            if (!players.current.has(l.id)) {
                players.current.set(l.id, { uri: l.uri, player: createAudioPlayer(l.uri, { keepAudioSessionActive: true }), volume: -1, checked: 0 });
            }
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [files]);
    useEffect(() => () => {
        for (const p of players.current.values()) p.player.remove();
        players.current.clear();
    }, []);

    useEffect(() => {
        const clock = Date.now();
        for (const l of layers) {
            const v = players.current.get(l.id);
            if (!v) continue;
            const { player } = v;
            // Auto sounds may be turned up past 1 to sit with a loud clip; the player stops at 1, the export doesn't.
            const volume = Math.min(1, l.volume);
            if (volume !== v.volume) { player.volume = volume; v.volume = volume; }
            if (playing && !muted && t >= l.from && t < l.to) {
                const at = l.offset + (t - l.from);
                if (!started.current.has(l.id)) {
                    started.current.add(l.id);
                    v.checked = clock;
                    if (Math.abs(player.currentTime - at) < NEAR) player.play();
                    // Still sounding when the seek lands (it may have left its span meanwhile)?
                    else void seekExact(player, at).then(() => { if (started.current.has(l.id)) player.play(); }, () => {});
                } else if (clock - v.checked >= CHECK_MS) {
                    v.checked = clock;
                    if (player.playing && Math.abs(player.currentTime - at) > DRIFT) void seekExact(player, at).catch(() => {});
                }
            } else if (started.current.has(l.id)) {
                started.current.delete(l.id);
                player.pause();
            }
        }
    }, [layers, t, playing, muted]);
}
