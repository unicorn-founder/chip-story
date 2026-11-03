import {useLocalSearchParams, useRouter} from 'expo-router';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Animated, Easing, StyleSheet, Text, View} from 'react-native';
import {Image} from 'expo-image';
import {SafeAreaView} from 'react-native-safe-area-context';
import Svg, {Circle, Path} from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import {supabase} from '@/services/supabase';
import {API_BASE_URL} from '@/services/config';
import {fetch as expoFetch} from 'expo/fetch';
import {color, radius, type} from '@/constants/design';
import {Icon} from '@/components/cs/icon';
import {Button, IconButton} from '@/components/cs/controls';
import {BrandChip} from '@/components/cs/art';
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {DEMO_PHOTO_URI} from '@/services/screenshot-fixtures';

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
}

type Phase = 'uploading' | 'checking' | 'counting' | 'error';

const PHASE_LABEL: Record<Exclude<Phase, 'error'>, string> = {
    uploading: 'Uploading photo',
    checking: 'Checking framing',
    counting: 'Counting chips',
};

const PHASE_ORDER: Exclude<Phase, 'error'>[] = ['uploading', 'checking', 'counting'];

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
    const {uri, eventId, demo, state} = useLocalSearchParams<{
        uri: string;
        eventId: string;
        /** Screenshot builds: hold a state without uploading (chipstory://chip-processing?demo=1[&state=error]). */
        demo?: string;
        state?: 'error';
    }>();
    const isDemo = SCREENSHOT_MODE && !!demo;
    const router = useRouter();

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
        if (isDemo) {
            setPhase(state === 'error' ? 'error' : 'counting');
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
        goToDetail({});
    };

    const retry = () => {
        Haptics.selectionAsync();
        setPhase('uploading');
        run();
    };

    const isError = phase === 'error';
    const backdrop = uri || (isDemo ? DEMO_PHOTO_URI : null);

    return (
        <View style={styles.container}>
            {/* Captured photo as a dimmed backdrop so the user sees what's being processed */}
            {backdrop ? (
                <Image source={{uri: backdrop}} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={3}/>
            ) : null}
            <View style={[StyleSheet.absoluteFill, styles.scrim]}/>

            <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
                {/* Cancel */}
                <View style={styles.topBar}>
                    <IconButton
                        icon="close"
                        variant="glass"
                        accessibilityLabel="Cancel"
                        onPress={() => {
                            Haptics.selectionAsync();
                            goToCamera();
                        }}
                    />
                </View>

                <View style={styles.center}>
                    {isError ? (
                        <View style={styles.card}>
                            <View style={styles.errorIcon}>
                                <Icon name="alert" size={32} color={color.negative}/>
                            </View>
                            <Text style={[type.titleL, styles.textCenter]}>Couldn{'’'}t process the photo</Text>
                            <Text style={[type.numS, styles.textCenter, {color: color.textSecondary}]}>{errorMsg}</Text>
                            <View style={styles.actions}>
                                <Button label="Try again" icon="rotate" onPress={retry}/>
                                <Button label="Enter manually" icon="pencil" variant="secondary" onPress={enterManually}/>
                            </View>
                        </View>
                    ) : (
                        <View style={styles.card}>
                            <View style={styles.ring}>
                                <SpinnerRing size={84} stroke={5}/>
                                <BrandChip size={44} style={styles.ringChip}/>
                            </View>
                            <Text style={[type.displayM, styles.textCenter]}>{PHASE_LABEL[phase]}{'…'}</Text>

                            <View style={styles.steps}>
                                {PHASE_ORDER.map((p) => {
                                    const current = PHASE_ORDER.indexOf(phase as Exclude<Phase, 'error'>);
                                    const index = PHASE_ORDER.indexOf(p);
                                    return (
                                        <Step
                                            key={p}
                                            label={PHASE_LABEL[p]}
                                            status={index < current ? 'done' : index === current ? 'active' : 'pending'}
                                        />
                                    );
                                })}
                            </View>
                        </View>
                    )}
                </View>
                <View style={styles.bottomSpacer}/>
            </SafeAreaView>
        </View>
    );
}

function Step({label, status}: { label: string; status: 'done' | 'active' | 'pending' }) {
    return (
        <View style={styles.step}>
            {status === 'done' ? (
                <View style={styles.stepDone}>
                    <Icon name="check" size={14} color={color.onAccent}/>
                </View>
            ) : status === 'active' ? (
                <SpinnerRing size={22} stroke={2.5}/>
            ) : (
                <View style={styles.stepPending}/>
            )}
            <Text style={[type.bodyM, {color: status === 'active' ? color.text : status === 'done' ? color.textSecondary : color.textTertiary}]}>
                {label}
            </Text>
        </View>
    );
}

/** A faint track with a lime quarter arc, spinning. */
function SpinnerRing({size, stroke}: { size: number; stroke: number }) {
    const spin = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        const loop = Animated.loop(Animated.timing(spin, {toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true}));
        loop.start();
        return () => loop.stop();
    }, [spin]);
    const rotate = spin.interpolate({inputRange: [0, 1], outputRange: ['0deg', '360deg']});
    const c = size / 2;
    const r = c - stroke;
    return (
        <Animated.View style={{width: size, height: size, transform: [{rotate}]}}>
            <Svg width={size} height={size}>
                <Circle cx={c} cy={c} r={r} stroke="#FFFFFF" strokeOpacity={0.1} strokeWidth={stroke} fill="none"/>
                <Path d={`M${c} ${c - r} A${r} ${r} 0 0 1 ${c + r} ${c}`} stroke={color.lime} strokeWidth={stroke} strokeLinecap="round" fill="none"/>
            </Svg>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: color.sunken},
    scrim: {backgroundColor: 'rgba(11,14,12,0.82)'},
    safe: {flex: 1},
    topBar: {paddingLeft: 16, paddingTop: 4},
    center: {flex: 1, justifyContent: 'center', paddingHorizontal: 24},
    bottomSpacer: {height: 60},
    textCenter: {textAlign: 'center'},
    card: {
        backgroundColor: color.surface,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: color.borderSubtle,
        paddingTop: 32,
        paddingBottom: 26,
        paddingHorizontal: 24,
        alignItems: 'center',
        gap: 16,
    },
    ring: {width: 84, height: 84, alignItems: 'center', justifyContent: 'center'},
    ringChip: {position: 'absolute'},
    steps: {alignSelf: 'stretch', gap: 12, paddingTop: 6},
    step: {flexDirection: 'row', alignItems: 'center', gap: 12},
    stepDone: {
        width: 22, height: 22, borderRadius: 11, backgroundColor: color.lime,
        alignItems: 'center', justifyContent: 'center',
    },
    stepPending: {width: 22, height: 22, borderRadius: 11, borderWidth: 2.5, borderColor: 'rgba(255,255,255,0.1)'},
    errorIcon: {
        width: 72, height: 72, borderRadius: 36,
        backgroundColor: color.negativeSoft,
        justifyContent: 'center', alignItems: 'center',
    },
    actions: {alignSelf: 'stretch', gap: 10, paddingTop: 8},
});
