import {useLocalSearchParams, useRouter} from 'expo-router';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View} from 'react-native';
import {Image} from 'expo-image';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {IconSymbol} from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import {supabase} from '@/services/supabase';
import PrimaryButton from '@/components/ui/primary-button';
import {fetch as expoFetch} from 'expo/fetch';

// -- Design tokens (match chip-detail) --
const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';
const ERROR = '#ff6b6b';

// -- Backend wiring: point these at your Vercel routes --
const API_BASE = "https://chip-story.vercel.app" ?? '';
const FRAME_VALIDITY_PATH = '/api/chips/frame-validity';
const COUNT_PATH = '/api/chips/count';

// -- Endpoint contracts --
interface FrameValidityResponse {
    valid: boolean;
    reason?: string;
}

interface AiDenomination {
    value: number;
    count: number;
    color: string | null;
    needsReview: boolean;
}

interface CountResponse {
    total: number;
    denominations: AiDenomination[];
}

type Phase = 'uploading' | 'checking' | 'counting' | 'error';

const PHASE_LABEL: Record<Exclude<Phase, 'error'>, string> = {
    uploading: 'Uploading photo\u2026',
    checking: 'Checking framing\u2026',
    counting: 'Counting chips\u2026',
};

const PHASE_ORDER: Exclude<Phase, 'error'>[] = ['uploading', 'checking', 'counting'];

async function postStream(path: string, body: unknown, onEvent: (ev: any) => void): Promise<void> {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await expoFetch(`${API_BASE}${path}`, {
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

// Upload the cropped capture once. Path is keyed by captureId so it doubles as the
// eventual snapshot id -- the photo is already in place by the time the user saves.
async function uploadImage(uri: string, eventId: string, captureId: string): Promise<string> {
    const response = await fetch(uri);
    const arrayBuffer = await response.arrayBuffer();
    const uint8 = new Uint8Array(arrayBuffer);
    const path = `${eventId}/snapshots/${captureId}.jpg`;
    const {error} = await supabase.storage
        .from('chip-photos')
        .upload(path, uint8, {contentType: 'image/jpeg', upsert: true});
    if (error) throw error;
    const {data} = supabase.storage.from('chip-photos').getPublicUrl(path);
    return data.publicUrl;
}

export default function ChipProcessingScreen() {
    const {uri, eventId} = useLocalSearchParams<{ uri: string; eventId: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [phase, setPhase] = useState<Phase>('uploading');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    // Stable across retries so we don't re-upload or change the snapshot id.
    const captureIdRef = useRef<string>(Crypto.randomUUID());
    const uploadedUrlRef = useRef<string | null>(null);
    const startedRef = useRef(false);

    const goToCamera = useCallback((retakeReason?: string) => {
        router.replace({
            pathname: '/chipstack-modal',
            params: {eventId, ...(retakeReason ? {retakeReason} : {})},
        });
    }, [router, eventId]);

    const goToDetail = useCallback((extra: Record<string, string>) => {
        router.replace({
            pathname: '/chip-detail',
            params: {uri, eventId, captureId: captureIdRef.current, ...extra},
        });
    }, [router, uri, eventId]);

    const SCAN_PATH = '/api/chips/scan';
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

            setPhase('checking');
            let invalidReason: string | null = null;
            let invalid = false;
            let count: CountResponse | null = null;

            await postStream(SCAN_PATH, { imageUrl, eventId }, (ev) => {
                if (ev.phase === 'framing') {
                    if (!ev.valid) { invalid = true; invalidReason = ev.reason ?? null; }
                    else setPhase('counting');                 // ← real flip when framing passes
                } else if (ev.phase === 'count') {
                    count = { total: ev.total, denominations: ev.denominations };
                } else if (ev.phase === 'error') {
                    throw new Error(ev.error ?? 'Something went wrong.');
                }
            });

            if (invalid) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                goToCamera(invalidReason ?? 'Line your stacks up in one row, side by side, then retake.');
                return;
            }
            if (count) {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                goToDetail({ aiTotal: String(count.total), aiCounts: JSON.stringify(count.denominations) });
                return;
            }
            throw new Error('No result returned.');
        } catch (e: any) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            setPhase('error');
            setErrorMsg(e?.message ?? 'Something went wrong.');
        }
    }, [uri, eventId, goToCamera, goToDetail]);

    useEffect(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        run();
    }, [run]);

    // Manual fallback after an error: skip AI, go straight to manual entry.
    // captureId is passed so the save step can reuse the already-uploaded photo
    // (or upload it then, if the failure happened before upload completed).
    const enterManually = () => {
        Haptics.selectionAsync();
        goToDetail({});
    };

    const retry = () => {
        Haptics.selectionAsync();
        setPhase('uploading');
        run();
    };

    const isError = phase === 'error';

    return (
        <View style={styles.container}>
            {/* Captured photo as a dimmed backdrop so the user sees what's being processed */}
            {uri ? (
                <Image source={{uri}} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={2}/>
            ) : null}
            <View style={[StyleSheet.absoluteFill, styles.scrim]}/>

            {/* Cancel */}
            <Pressable
                style={[styles.cancelBtn, {top: insets.top + 8}]}
                onPress={() => {
                    Haptics.selectionAsync();
                    goToCamera();
                }}
                hitSlop={12}
            >
                <IconSymbol name="xmark" size={18} color="#fff"/>
            </Pressable>

            <View style={styles.center}>
                {isError ? (
                    <View style={styles.card}>
                        <View style={styles.errorIcon}>
                            <IconSymbol name="exclamationmark.triangle.fill" size={26} color={ERROR}/>
                        </View>
                        <Text style={styles.title}>Couldn't process the photo</Text>
                        <Text style={styles.body}>{errorMsg}</Text>
                        <View style={styles.actions}>
                            <PrimaryButton label="Try again" onPress={retry}/>
                            <PrimaryButton
                                label="Enter manually"
                                onPress={enterManually}
                                tone="secondary"
                                variant="block"
                            />
                        </View>
                    </View>
                ) : (
                    <View style={styles.card}>
                        <ActivityIndicator size="large" color={ACCENT}/>
                        <Text style={styles.status}>{PHASE_LABEL[phase]}</Text>

                        {/* Step dots */}
                        <View style={styles.dots}>
                            {PHASE_ORDER.map((p) => {
                                const reached = PHASE_ORDER.indexOf(p) <= PHASE_ORDER.indexOf(phase as Exclude<Phase, 'error'>);
                                return <View key={p} style={[styles.dot, reached && styles.dotActive]}/>;
                            })}
                        </View>
                    </View>
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: BG},
    scrim: {backgroundColor: 'rgba(10,12,10,0.82)'},
    cancelBtn: {
        position: 'absolute', left: 20, zIndex: 10,
        width: 40, height: 40, borderRadius: 20,
        backgroundColor: 'rgba(255,255,255,0.15)',
        justifyContent: 'center', alignItems: 'center',
    },
    center: {flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32},
    card: {
        width: '100%',
        backgroundColor: SURFACE,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: BORDER,
        paddingVertical: 32,
        paddingHorizontal: 28,
        alignItems: 'center',
        gap: 16,
    },
    status: {color: TEXT, fontSize: 16, fontWeight: '600', letterSpacing: 0.2},
    dots: {flexDirection: 'row', gap: 8, marginTop: 4},
    dot: {width: 7, height: 7, borderRadius: 4, backgroundColor: BORDER},
    dotActive: {backgroundColor: ACCENT},
    errorIcon: {
        width: 56, height: 56, borderRadius: 28,
        backgroundColor: ERROR + '1a',
        justifyContent: 'center', alignItems: 'center',
    },
    title: {color: TEXT, fontSize: 18, fontWeight: '700', textAlign: 'center'},
    body: {color: TEXT_DIM, fontSize: 14, textAlign: 'center', lineHeight: 20},
    actions: {width: '100%', gap: 10, marginTop: 8},
});
