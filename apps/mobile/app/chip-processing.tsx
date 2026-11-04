// app/chip-processing.tsx
//
// Counting (Figma "v2 · Counting") and the count error (Figma "v2 · Count
// error"): the captured photo with a sheet over it. Uploads the shot once,
// streams /api/chips/scan (NDJSON: framing, then count) and walks the step
// list as the phases arrive. A framing rejection goes back to the camera with
// the reason; a count goes on to the confirm screen (chip-detail).

import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import { fetch as expoFetch } from 'expo/fetch';
import { supabase } from '@/services/supabase';
import { API_BASE_URL } from '@/services/config';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { Button } from '@/components/cs/controls';
import { ProgressStep, ScanSheet, type StepStatus } from '@/components/scan/count-sheet';
import { encodeStacks } from '@/components/scan/stack-boxes';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_PHOTO_URI } from '@/services/screenshot-fixtures';

// -- Backend wiring: hosts live in services/config.ts --
const SCAN_PATH = '/api/chips/scan';

// -- Endpoint contracts --
interface AiDenomination {
    value: number;
    count: number;
    color: string | null;
    needsReview: boolean;
}

interface CountResponse {
    total: number;
    denominations: AiDenomination[];
    /** Per-stack boxes, compacted for the confirm screen's photo. */
    stacks?: string;
}

type Phase = 'uploading' | 'checking' | 'counting' | 'error';

async function postStream(path: string, body: unknown, onEvent: (ev: any) => void): Promise<void> {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await expoFetch(`${API_BASE_URL}${path}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (line) onEvent(JSON.parse(line));
        }
    }
    const tail = buffer.trim();
    if (tail) onEvent(JSON.parse(tail));
}

// Upload the capture once. Path is keyed by captureId so it doubles as the
// eventual snapshot id -- the photo is already in place by the time the user saves.
async function uploadImage(uri: string, eventId: string, captureId: string): Promise<string> {
    const response = await fetch(uri);
    const arrayBuffer = await response.arrayBuffer();
    const uint8 = new Uint8Array(arrayBuffer);
    const path = `${eventId}/snapshots/${captureId}.jpg`;
    const { error } = await supabase.storage
        .from('chip-photos')
        .upload(path, uint8, { contentType: 'image/jpeg', upsert: true });
    if (error) throw error;
    const { data } = supabase.storage.from('chip-photos').getPublicUrl(path);
    return data.publicUrl;
}

export default function ChipProcessingRoute() {
    return (
        <AppThemeProvider>
            <ChipProcessingScreen />
        </AppThemeProvider>
    );
}

function ChipProcessingScreen() {
    const { uri, eventId, demo, state } = useLocalSearchParams<{
        uri: string;
        eventId: string;
        /** Screenshot builds: hold a state without uploading (chipstory://chip-processing?demo=1[&state=error]). */
        demo?: string;
        state?: 'error';
    }>();
    const isDemo = SCREENSHOT_MODE && !!demo;
    const router = useRouter();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);

    const [phase, setPhase] = useState<Phase>('uploading');
    const [stackCount, setStackCount] = useState<number | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    // Stable across retries so we don't re-upload or change the snapshot id.
    const captureIdRef = useRef<string>(Crypto.randomUUID());
    const uploadedUrlRef = useRef<string | null>(null);
    const startedRef = useRef(false);
    // Set on Cancel or unmount, so a stream that finishes afterwards does not navigate.
    const abandonedRef = useRef(false);
    useEffect(() => () => { abandonedRef.current = true; }, []);

    const goToCamera = useCallback((retakeReason?: string) => {
        router.replace({
            pathname: '/chipstack-modal',
            params: { eventId, ...(retakeReason ? { retakeReason, lastUri: uri } : {}) },
        });
    }, [router, eventId, uri]);

    const goToDetail = useCallback((extra: Record<string, string>) => {
        router.replace({
            pathname: '/chip-detail',
            params: { uri, eventId, captureId: captureIdRef.current, ...extra },
        });
    }, [router, uri, eventId]);

    const run = useCallback(async () => {
        if (!uri || !eventId) {
            setPhase('error');
            setErrorMsg('Missing photo or event. Please retake.');
            return;
        }
        try {
            setErrorMsg(null);

            setPhase('uploading');
            if (!uploadedUrlRef.current) {
                uploadedUrlRef.current = await uploadImage(uri, eventId, captureIdRef.current);
            }
            const imageUrl = uploadedUrlRef.current;
            if (abandonedRef.current) return;

            setPhase('checking');
            // Filled by the stream callback; a holder object so TypeScript doesn't narrow it to null.
            const outcome: { invalid: boolean; invalidReason: string | null; count: CountResponse | null } = {
                invalid: false, invalidReason: null, count: null,
            };

            await postStream(SCAN_PATH, { imageUrl, eventId }, (ev) => {
                if (abandonedRef.current) return;
                if (ev.phase === 'framing') {
                    if (typeof ev.stackCount === 'number') setStackCount(ev.stackCount);
                    if (!ev.valid) { outcome.invalid = true; outcome.invalidReason = ev.reason ?? null; }
                    else setPhase('counting');                 // ← real flip when framing passes
                } else if (ev.phase === 'count') {
                    outcome.count = { total: ev.total, denominations: ev.denominations, stacks: encodeStacks(ev.stacks, ev.image) };
                } else if (ev.phase === 'error') {
                    throw new Error(ev.error ?? 'Something went wrong.');
                }
            });
            if (abandonedRef.current) return;

            if (outcome.invalid) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                goToCamera(outcome.invalidReason ?? 'Line your stacks up in one row, side by side, then retake.');
                return;
            }
            if (outcome.count) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                goToDetail({
                    aiTotal: String(outcome.count.total),
                    aiCounts: JSON.stringify(outcome.count.denominations),
                    ...(outcome.count.stacks ? { aiStacks: outcome.count.stacks } : {}),
                });
                return;
            }
            throw new Error('No result returned.');
        } catch (e: any) {
            if (abandonedRef.current) return;
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            setPhase('error');
            setErrorMsg(e?.message ?? 'Something went wrong.');
        }
    }, [uri, eventId, goToCamera, goToDetail]);

    useEffect(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        if (isDemo) {
            setPhase(state === 'error' ? 'error' : 'counting');
            setStackCount(5);
            if (state === 'error') setErrorMsg('Request failed (502)');
            return;
        }
        run();
    }, [run, isDemo, state]);

    // Manual fallback after an error: skip AI, go straight to manual entry.
    // captureId is passed so the save step can reuse the already-uploaded photo
    // (or upload it then, if the failure happened before upload completed).
    const enterManually = () => {
        Haptics.selectionAsync();
        abandonedRef.current = true;
        goToDetail({});
    };

    const retry = () => {
        Haptics.selectionAsync();
        setPhase('uploading');
        run();
    };

    const cancel = () => {
        Haptics.selectionAsync();
        abandonedRef.current = true;
        goToCamera();
    };

    const retake = () => {
        Haptics.selectionAsync();
        abandonedRef.current = true;
        goToCamera();
    };

    const isError = phase === 'error';
    const backdrop = uri || (isDemo ? DEMO_PHOTO_URI : null);

    const order: Phase[] = ['uploading', 'checking', 'counting'];
    const at = order.indexOf(phase);
    const status = (step: number): StepStatus => (at > step ? 'done' : at === step ? 'active' : 'pending');
    const framed = stackCount != null && stackCount > 0
        ? `${stackCount} stack${stackCount === 1 ? '' : 's'} in frame`
        : 'Stacks in frame';

    return (
        <View style={s.container}>
            {/* The shot being counted, under the sheet */}
            {backdrop ? <Image source={{ uri: backdrop }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
            <View style={[StyleSheet.absoluteFill, s.scrim]} />
            {!isError && backdrop ? <ScanLine /> : null}

            {isError ? (
                <ScanSheet style={{ gap: 14 }}>
                    <View style={[s.errorTile, { backgroundColor: c.amberSoft }]}>
                        <Icon name="alert" size={22} color={c.amber} />
                    </View>
                    <Text style={t.titleL}>We couldn{'’'}t count this one</Text>
                    <Text style={[t.bodyM, { color: c.textSecondary }]}>
                        Something went wrong reading this photo. Retake it, or type the number {'—'} it takes three seconds.
                    </Text>
                    {errorMsg ? <Text style={[t.numS, { color: c.textTertiary }]}>{errorMsg}</Text> : null}
                    <View style={s.actions}>
                        <Button label="Retake photo" icon="camera" onPress={retake} />
                        <Button label="Type the number" icon="pencil" variant="secondary" onPress={enterManually} />
                        <Button label="Try this photo again" variant="ghost" onPress={retry} />
                    </View>
                </ScanSheet>
            ) : (
                <ScanSheet>
                    <Text style={[t.titleL, s.center]}>Counting your chips</Text>
                    <View style={s.steps}>
                        <ProgressStep label={at > 0 ? 'Photo uploaded' : 'Uploading photo'} status={status(0)} />
                        <ProgressStep label={at > 1 ? framed : 'Checking the framing'} status={status(1)} />
                        {/* The pipeline counts and reads values in the same pass, so both run together. */}
                        <ProgressStep label="Counting chips per stack" status={status(2)} />
                        <ProgressStep label="Reading chip values" status={status(2)} />
                    </View>
                    <Button label="Cancel" variant="ghost" onPress={cancel} />
                </ScanSheet>
            )}
        </View>
    );
}

/** A thin lime line sweeping the photo while it is counted. */
function ScanLine() {
    const { c } = useTheme();
    const sweep = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        const loop = Animated.loop(Animated.sequence([
            Animated.timing(sweep, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
            Animated.timing(sweep, { toValue: 0, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
        ]));
        loop.start();
        return () => loop.stop();
    }, [sweep]);
    const top = sweep.interpolate({ inputRange: [0, 1], outputRange: ['22%', '52%'] });
    return <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top, height: 2, backgroundColor: c.accent, opacity: 0.7 }} />;
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    scrim: { backgroundColor: 'rgba(0,0,0,0.25)' },
    center: { textAlign: 'center' },
    steps: { gap: 14 },
    actions: { gap: 10, paddingTop: 4 },
    errorTile: { width: 52, height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
