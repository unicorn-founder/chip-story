// app/hand/record.tsx
//
// Hand reel — "Record it now" (from Figma 62:1216): film the hand with the
// back camera, then straight into reading. The recording is also saved to
// Photos so the hand is never only in the app's cache. Always dark — it is a
// camera. Sound is recorded when the microphone is allowed, since the reel
// keeps the original sound; without it the clip is recorded muted.

import React, { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import * as MediaLibrary from 'expo-media-library';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { DarkTheme, useStyles, useTheme } from '@/hooks/use-theme';
import { IconButton } from '@/components/cs/controls';
import { StatePanel } from '@/components/cs/layout';
import { HAND_ROUTES } from '@/lib/hand/routes';
import { startHand } from '@/lib/hand/read';
import { clock } from '@/lib/hand/timeline';
import { probeDuration } from '@/lib/hand/video';

const MAX_SECONDS = 120;

export default function HandRecordRoute() {
    return (
        <DarkTheme>
            <HandRecord />
        </DarkTheme>
    );
}

function HandRecord() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const camera = useRef<CameraView>(null);
    const [cam, requestCam] = useCameraPermissions();
    const [mic, requestMic] = useMicrophonePermissions();
    const [recording, setRecording] = useState(false);
    const [startedAt, setStartedAt] = useState<number | null>(null);
    const [elapsed, setElapsed] = useState(0);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (cam && !cam.granted && cam.canAskAgain) void requestCam();
    }, [cam, requestCam]);
    useEffect(() => {
        if (mic && !mic.granted && mic.canAskAgain) void requestMic();
    }, [mic, requestMic]);

    useEffect(() => {
        if (startedAt === null) return;
        const id = setInterval(() => setElapsed((Date.now() - startedAt) / 1000), 250);
        return () => clearInterval(id);
    }, [startedAt]);

    async function start() {
        if (!camera.current || recording) return;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        setRecording(true);
        setStartedAt(Date.now());
        setElapsed(0);
        try {
            const res = await camera.current.recordAsync({ maxDuration: MAX_SECONDS });
            setStartedAt(null);
            setRecording(false);
            if (!res?.uri) return;
            const duration = await probeDuration(res.uri).catch(() => 0);
            if (duration > 0 && duration < 2) {
                Alert.alert('Too short', 'Keep filming until the hand is turned over.');
                return;
            }
            // Keep a copy in Photos; reading works from the cache file either way.
            MediaLibrary.requestPermissionsAsync(true)
                .then((p) => (p.granted ? MediaLibrary.saveToLibraryAsync(res.uri) : undefined))
                .catch(() => {});
            startHand({ uri: res.uri, duration, createdAt: Date.now() });
            router.replace(HAND_ROUTES.reading);
        } catch (e) {
            setStartedAt(null);
            setRecording(false);
            Alert.alert('Recording stopped', e instanceof Error ? e.message : 'Please try again.');
        }
    }

    function stop() {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        camera.current?.stopRecording();
    }

    if (cam && !cam.granted && !cam.canAskAgain) {
        return (
            <View style={[s.container, { justifyContent: 'center' }]}>
                <StatePanel title="Camera is off" body="Allow the camera in Settings to film a hand, or pick a video you already have." actionLabel="Back" onAction={() => router.back()} />
            </View>
        );
    }

    return (
        <View style={s.container}>
            {cam?.granted ? (
                <CameraView
                    ref={camera}
                    style={StyleSheet.absoluteFill}
                    facing="back"
                    mode="video"
                    mute={!mic?.granted}
                    videoQuality="1080p"
                    onCameraReady={() => setReady(true)}
                />
            ) : null}
            <View style={[s.top, { paddingTop: insets.top + 8 }]}>
                <IconButton icon="close" variant="glass" onPress={() => (recording ? stop() : router.back())} accessibilityLabel="Close" />
                <View style={[s.timer, recording && { backgroundColor: c.negative }]}>
                    <Text style={[t.numS, { color: '#FFFFFF' }]}>{clock(elapsed)}</Text>
                </View>
                <View style={{ width: 44 }} />
            </View>
            <View style={[s.bottom, { paddingBottom: insets.bottom + 24 }]}>
                <Text style={[t.bodyS, { color: 'rgba(255,255,255,0.8)', textAlign: 'center' }]}>
                    {recording ? 'Keep the board and every hand in frame' : mic?.granted === false ? 'Hold steady over the table · recording without sound' : 'Hold steady over the table, about 30 seconds'}
                </Text>
                <Pressable
                    onPress={recording ? stop : start}
                    disabled={!ready}
                    accessibilityRole="button"
                    accessibilityLabel={recording ? 'Stop recording' : 'Start recording'}
                    style={[s.shutter, !ready && { opacity: 0.4 }]}
                >
                    <View style={recording ? s.stopInner : s.recInner} />
                </Pressable>
            </View>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000000' },
    top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
    timer: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.full, backgroundColor: c.glass },
    bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', gap: 18 },
    shutter: { width: 78, height: 78, borderRadius: 39, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
    recInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: c.negative },
    stopInner: { width: 28, height: 28, borderRadius: 6, backgroundColor: c.negative },
});
