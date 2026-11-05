// components/hand/record-panel.tsx
//
// The reel editor's voice-over drawer (Audio → Record): tap the mic, a 3-2-1,
// then the clip plays from the playhead while you talk; tap stop (or let the
// clip end) and the recording goes on the reel from where it started, as a
// sound layer with its own track. The clip plays muted while recording, so
// the speaker doesn't bleed into the microphone.

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { font } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { Panel, useEditorColors } from '@/components/editor/chrome';
import { clock, clockTenths } from '@/lib/hand/timeline';

type Phase = 'idle' | 'preparing' | 'counting' | 'recording' | 'saving' | 'denied';

export function RecordPanel({ startAt, atEnd, onStart, onStop, onDone }: {
    /** Where the recording will start: the playhead. */
    startAt: number;
    /** The clip has played to its end: the recording stops there. */
    atEnd: boolean;
    /** Recording began: play the clip, muted, from the playhead. */
    onStart: () => void;
    /** Stopped: the file to put on the reel (null when nothing was recorded). */
    onStop: (uri: string | null) => Promise<void>;
    onDone: () => void;
}) {
    const { c } = useTheme();
    const e = useEditorColors();
    const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
    const state = useAudioRecorderState(recorder, 100);
    const [phase, setPhase] = useState<Phase>('idle');
    const [count, setCount] = useState(3);
    const timer = useRef<ReturnType<typeof setInterval> | null>(null);
    const live = useRef(phase);
    live.current = phase;

    async function begin() {
        setPhase('preparing');
        const { granted } = await requestRecordingPermissionsAsync();
        if (!granted) { setPhase('denied'); return; }
        try {
            await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
            await recorder.prepareToRecordAsync();
        } catch {
            setPhase('idle');
            return;
        }
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        setPhase('counting');
        setCount(3);
        let n = 3;
        timer.current = setInterval(() => {
            n -= 1;
            if (n > 0) { setCount(n); void Haptics.selectionAsync(); return; }
            if (timer.current) clearInterval(timer.current);
            timer.current = null;
            recorder.record();
            onStart();
            setPhase('recording');
        }, 1000);
    }

    async function end(keep = true) {
        if (timer.current) { clearInterval(timer.current); timer.current = null; }
        const was = live.current;
        if (was !== 'recording' && was !== 'counting') return;
        setPhase('saving');
        if (was === 'recording') await recorder.stop();
        // Playback through the speaker again, not the earpiece.
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await onStop(keep && was === 'recording' ? recorder.uri : null);
        setPhase('idle');
    }

    // The clip ran out: so does the recording.
    useEffect(() => { if (atEnd && phase === 'recording') void end(); });
    // Closing the drawer mid-take throws it away.
    const endRef = useRef(end);
    endRef.current = end;
    useEffect(() => () => { if (live.current === 'recording' || live.current === 'counting') void endRef.current(false); }, []);

    const recording = phase === 'recording';
    const hint = {
        idle: `Records from ${clock(startAt)} while the clip plays, muted. Tap the mic to start.`,
        preparing: 'Getting the microphone ready…',
        counting: 'Get ready…',
        recording: 'Recording. Tap to stop.',
        saving: 'Adding it to the reel…',
        denied: 'Allow microphone access in Settings to record a voice-over.',
    }[phase];

    return (
        <Panel tabs={[{ key: 'record', label: 'Voice-over' }]} tab="record" onTab={() => {}} onDone={() => { void end(false); onDone(); }}>
            <View style={s.body}>
                <Text style={[s.time, { color: recording ? c.negative : e.fg }]}>
                    {phase === 'counting' ? String(count) : clockTenths(recording ? state.durationMillis / 1000 : 0)}
                </Text>
                <Pressable
                    disabled={phase === 'preparing' || phase === 'saving'}
                    onPress={() => (recording || phase === 'counting' ? void end() : phase === 'idle' || phase === 'denied' ? void begin() : undefined)}
                    accessibilityRole="button" accessibilityLabel={recording ? 'Stop recording' : 'Record a voice-over'}
                    style={[s.mic, { borderColor: recording ? c.negative : e.ring }, (phase === 'preparing' || phase === 'saving') && { opacity: 0.5 }]}>
                    <View style={[recording ? s.stop : s.dot, { backgroundColor: c.negative }]}>
                        {recording ? null : <Icon name="mic" size={26} color="#FFFFFF" />}
                    </View>
                </Pressable>
                <Text style={[s.hint, { color: e.muted }]}>{hint}</Text>
            </View>
        </Panel>
    );
}

const s = StyleSheet.create({
    body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingBottom: 8 },
    time: { fontFamily: font.monoMedium, fontSize: 22, letterSpacing: -0.5 },
    mic: { width: 76, height: 76, borderRadius: 38, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
    dot: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center' },
    stop: { width: 28, height: 28, borderRadius: 6 },
    hint: { fontFamily: font.sans, fontSize: 12, textAlign: 'center', paddingHorizontal: 20 },
});
