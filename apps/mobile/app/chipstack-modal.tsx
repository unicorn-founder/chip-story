// app/chipstack-modal.tsx
//
// The stack camera (Figma "v2 · Camera — stack mode"), its first-time tip
// ("Camera — first-time tip"), the angle check with the reason the last shot
// was bounced ("Camera — angle + retake reason"), and the permission ask
// ("Camera — permission needed"). The viewfinder is always dark; the
// permission screen follows the app theme.
//
// The shot is checked for angle (accelerometer) and blur on the phone, then
// handed to chip-processing, which uploads and counts it. A framing rejection
// comes back here as `retakeReason` (with `lastUri`, the bounced shot).

import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Linking, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Camera, CameraView, type PermissionResponse } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Accelerometer } from 'expo-sensors';
import { Image } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isImageBlurry } from '@/lib/blur-detection';
import { palettes, radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { supabase } from '@/services/supabase';
import { Icon } from '@/components/cs/icon';
import { Button, IconButton } from '@/components/cs/controls';
import { FrameBrackets } from '@/components/cs/art';
import {
    AngleBadge, EventPill, FirstTimeTip, HintPill, ModeSwitcher, RetakeBanner, Shutter,
} from '@/components/scan/camera-chrome';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_EVENTS, DEMO_PHOTO_URI } from '@/services/screenshot-fixtures';

const REQUIRED_TILT_FROM_UPRIGHT = 45;
const MIN_TILT_FROM_UPRIGHT = 15;
const TIP_KEY = 'camera_tip_seen';

function getTiltAngle(x: number, y: number, z: number): number {
    const angleFromVertical = Math.atan2(Math.sqrt(x * x + y * y), Math.abs(z)) * (180 / Math.PI);
    return 90 - angleFromVertical;
}

type DemoState = 'good' | 'badAngle' | 'tip' | 'permission';
type Permission = Pick<PermissionResponse, 'granted' | 'canAskAgain'>;

export default function ChipstackModal() {
    // Event is always chosen before the camera opens, so eventId is required.
    // retakeReason arrives when the processing screen bounces a bad-framing shot back.
    const { eventId, retakeReason: incomingRetakeReason, lastUri, state } =
        useLocalSearchParams<{ eventId: string; retakeReason?: string; lastUri?: string; state?: DemoState }>();
    // Screenshot builds show the demo photo in a fixed state instead of the live camera.
    const demo: DemoState | null = SCREENSHOT_MODE ? (state ?? 'good') : null;

    const router = useRouter();
    const [permission, setPermission] = useState<Permission | null>(null);

    useEffect(() => {
        if (demo) {
            setPermission({ granted: demo !== 'permission', canAskAgain: true });
            return;
        }
        Camera.getCameraPermissionsAsync().then(setPermission);
    }, [demo]);

    const requestPermission = async () => {
        if (demo) return;
        // Once iOS has said no, only Settings can turn the camera back on.
        if (permission && !permission.canAskAgain) {
            void Linking.openSettings();
            return;
        }
        const result = await Camera.requestCameraPermissionsAsync();
        setPermission(result);
    };

    const typeInstead = () => {
        router.replace({ pathname: '/type-stack', params: eventId ? { eventId } : {} });
    };

    if (!permission) {
        return <View style={styles.loading}><ActivityIndicator color={palettes.dark.accent} /></View>;
    }

    if (!permission.granted) {
        return (
            <AppThemeProvider>
                <PermissionNeeded
                    canAsk={permission.canAskAgain}
                    onAllow={requestPermission}
                    onType={typeInstead}
                    onClose={() => router.back()}
                />
            </AppThemeProvider>
        );
    }

    return (
        <StackCamera
            eventId={eventId}
            demo={demo}
            incomingRetakeReason={incomingRetakeReason}
            lastUri={lastUri}
            onType={typeInstead}
        />
    );
}

function StackCamera({ eventId, demo, incomingRetakeReason, lastUri, onType }: {
    eventId: string;
    demo: DemoState | null;
    incomingRetakeReason?: string;
    lastUri?: string;
    onType: () => void;
}) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { width: screenWidth } = useWindowDimensions();
    const { c } = useTheme();
    const s = useStyles(makeStyles);
    const [facing, setFacing] = useState<'front' | 'back'>('back');
    const [flash, setFlash] = useState<'off' | 'on'>('off');
    const [captured, setCaptured] = useState(false);
    const [tiltAngle, setTiltAngle] = useState(0);
    // Why the last shot was bounced (local blur reject, or a reason handed back by processing).
    const [retakeReason, setRetakeReason] = useState<string | null>(null);
    const [lastShot, setLastShot] = useState<string | null>(lastUri ?? null);
    const [showTip, setShowTip] = useState(false);
    const [eventName, setEventName] = useState<string | null>(null);
    const cameraRef = useRef<CameraView>(null);

    const flashAnim = useRef(new Animated.Value(0)).current;
    const shutterScale = useRef(new Animated.Value(1)).current;
    const angleIndicatorAnim = useRef(new Animated.Value(1)).current;

    const isAngleOk = tiltAngle <= REQUIRED_TILT_FROM_UPRIGHT && tiltAngle >= MIN_TILT_FROM_UPRIGHT;

    useEffect(() => {
        if (!demo) return;
        setTiltAngle(demo === 'badAngle' ? 12 : 30);
        setShowTip(demo === 'tip');
        if (demo === 'badAngle') setRetakeReason('Some stacks look closer than others. Line them up at the same distance and retake.');
    }, [demo]);

    // Event name for the top pill, and the event's last stack photo for the thumbnail.
    useEffect(() => {
        if (!eventId) return;
        if (demo) {
            setEventName(DEMO_EVENTS.find((e) => e.id === eventId)?.name ?? DEMO_EVENTS[0]?.name ?? null);
            setLastShot((cur) => cur ?? DEMO_PHOTO_URI);
            return;
        }
        let live = true;
        supabase.from('events').select('name').eq('id', eventId).maybeSingle()
            .then(({ data }) => { if (live && data?.name) setEventName(data.name); });
        supabase.from('stack_snapshots').select('photo_url')
            .eq('event_id', eventId).not('photo_url', 'is', null)
            .order('created_at', { ascending: false }).limit(1).maybeSingle()
            .then(({ data }) => { if (live && data?.photo_url) setLastShot((cur) => cur ?? data.photo_url); });
        return () => { live = false; };
    }, [eventId, demo]);

    // Surface a retake reason handed back from the processing screen (frame invalid).
    useEffect(() => {
        if (incomingRetakeReason) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            setRetakeReason(incomingRetakeReason);
        }
    }, [incomingRetakeReason]);

    useEffect(() => {
        if (demo) return;
        AsyncStorage.getItem(TIP_KEY).then((val) => {
            if (!val) setShowTip(true);
        });
    }, [demo]);

    useEffect(() => {
        if (demo) return;
        Accelerometer.setUpdateInterval(100);
        const sub = Accelerometer.addListener(({ x, y, z }) => {
            setTiltAngle(Math.round(getTiltAngle(x, y, z)));
        });
        return () => sub.remove();
    }, [demo]);

    // A bad angle pulses the badge; a good one holds it steady.
    useEffect(() => {
        if (isAngleOk) {
            angleIndicatorAnim.stopAnimation();
            angleIndicatorAnim.setValue(1);
            return;
        }
        const loop = Animated.loop(Animated.sequence([
            Animated.timing(angleIndicatorAnim, { toValue: 0, duration: 600, useNativeDriver: true }),
            Animated.timing(angleIndicatorAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
        ]));
        loop.start();
        return () => loop.stop();
    }, [isAngleOk, angleIndicatorAnim]);

    const dismissTip = async () => {
        setShowTip(false);
        await AsyncStorage.setItem(TIP_KEY, 'true');
    };

    const triggerFlash = () => {
        flashAnim.setValue(1);
        Animated.timing(flashAnim, { toValue: 0, duration: 300, useNativeDriver: true }).start();
    };

    // Show why the shot was rejected and re-enable the shutter.
    const rejectWithRetake = (reason: string, uri: string) => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setRetakeReason(reason);
        setLastShot(uri);
        setCaptured(false);
    };

    const handleShutter = async () => {
        if (!cameraRef.current || captured) return;

        if (!isAngleOk) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            return;
        }

        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);

        Animated.sequence([
            Animated.spring(shutterScale, { toValue: 0.88, useNativeDriver: true, speed: 50, bounciness: 0 }),
            Animated.spring(shutterScale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6 }),
        ]).start();

        triggerFlash();
        setCaptured(true);
        setRetakeReason(null);

        try {
            // Full frame, no crop. The brackets are a framing guide only; cropping to them
            // clipped tall stacks before the detector saw them. The detector localises
            // stacks itself, so we upload the whole photo.
            const photo = await cameraRef.current.takePictureAsync({ quality: 1 });

            // Cheap local pre-filter: reject an obviously blurry shot before we upload
            // it. Framing validation + counting happen server-side in the next screen.
            if (await isImageBlurry(photo.uri)) {
                rejectWithRetake('It came out blurry. Hold the phone still and retake.', photo.uri);
                return;
            }

            Image.prefetch(photo.uri);
            router.replace({
                pathname: '/chip-processing',
                params: { uri: photo.uri, eventId },
            });
        } catch {
            setCaptured(false);
        }
    };

    const handleFlip = () => {
        Haptics.selectionAsync();
        setFacing((f) => (f === 'back' ? 'front' : 'back'));
    };

    const toggleFlash = () => {
        Haptics.selectionAsync();
        setFlash((f) => (f === 'off' ? 'on' : 'off'));
    };

    const changeEvent = () => {
        Haptics.selectionAsync();
        router.replace('/select-event');
    };

    const bracketTint = isAngleOk ? c.accentInk : c.amber;
    const anglePulse = angleIndicatorAnim.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] });
    const slotWidth = Math.min(screenWidth - 48, 380);
    const slotHeight = slotWidth * 0.82;

    return (
        <View style={s.container}>
            {demo ? (
                <Image source={{ uri: DEMO_PHOTO_URI }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : (
                <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing={facing} flash={flash} />
            )}

            {/* Scrims keep the controls readable over a bright table */}
            <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0)']} style={s.topScrim} />
            <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.8)']} style={s.bottomScrim} />

            {/* Shutter flash */}
            <Animated.View pointerEvents="none" style={[s.flashOverlay, { opacity: flashAnim }]} />

            <View style={[s.layout, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 12 }]} pointerEvents="box-none">
                {/* Top bar: close, event, flash */}
                <View style={s.topBar}>
                    <IconButton icon="close" variant="glass" onPress={() => router.back()} accessibilityLabel="Close" />
                    <EventPill name={eventName} onPress={demo ? undefined : changeEvent} />
                    <IconButton
                        icon="zap"
                        variant="glass"
                        iconColor={flash === 'on' ? c.accent : c.text}
                        onPress={toggleFlash}
                        accessibilityLabel={flash === 'on' ? 'Flash on' : 'Flash off'}
                    />
                </View>

                <View style={s.bannerSlot}>
                    {retakeReason ? <RetakeBanner reason={retakeReason} onDismiss={() => setRetakeReason(null)} /> : null}
                </View>

                {/* Angle, brackets, hint. The brackets are a framing guide, not a crop. */}
                <View style={s.viewfinder} pointerEvents="none">
                    <AngleBadge angle={tiltAngle} ok={isAngleOk} opacity={anglePulse} />
                    <FrameBrackets width={slotWidth} height={slotHeight} tint={bracketTint} arm={34} stroke={4} />
                    <HintPill text="Lay your stacks in one row, side by side" />
                </View>

                <View style={s.bottom}>
                    <ModeSwitcher active="stack" onSelect={{ type: onType }} />
                    <View style={s.controls}>
                        <View style={s.side}>
                            {lastShot ? (
                                <View style={s.thumb}>
                                    <Image source={{ uri: lastShot }} style={StyleSheet.absoluteFill} contentFit="cover" />
                                </View>
                            ) : null}
                        </View>
                        <Shutter ready={isAngleOk} busy={captured} onPress={handleShutter} scale={shutterScale} />
                        <View style={[s.side, { alignItems: 'flex-end' }]}>
                            <IconButton icon="rotate" variant="glass" size={48} onPress={handleFlip} accessibilityLabel="Flip camera" />
                        </View>
                    </View>
                </View>
            </View>

            {showTip && <FirstTimeTip onDismiss={dismissTip} />}
        </View>
    );
}

/** Camera permission (Figma "v2 · Camera — permission needed"). Themed. */
function PermissionNeeded({ canAsk, onAllow, onType, onClose }: {
    canAsk: boolean;
    onAllow: () => void;
    onType: () => void;
    onClose: () => void;
}) {
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makePermissionStyles);
    return (
        <View style={[s.container, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 16 }]}>
            <View style={s.top}>
                <IconButton icon="close" onPress={onClose} accessibilityLabel="Close" />
            </View>
            <View style={s.body}>
                <View style={s.tile}>
                    <Icon name="camera" size={26} color={c.accentInk} />
                </View>
                <Text style={t.displayM}>Poker Creator needs your camera</Text>
                <Text style={[t.bodyM, { color: c.textSecondary }]}>
                    Photos of your stacks are counted on our server and stored with your event. Nothing is posted anywhere unless you share it.
                </Text>
                <View style={s.actions}>
                    <Button label={canAsk ? 'Allow camera' : 'Open Settings'} onPress={onAllow} />
                    <Button label="Type your stack instead" variant="ghost" onPress={onType} />
                </View>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    loading: { flex: 1, backgroundColor: palettes.dark.sunken, alignItems: 'center', justifyContent: 'center' },
});

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.sunken },
    topScrim: { position: 'absolute', top: 0, left: 0, right: 0, height: 160 },
    bottomScrim: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 320 },
    flashOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: '#fff', zIndex: 20 },
    layout: { ...StyleSheet.absoluteFillObject },
    topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, gap: 12 },
    bannerSlot: { paddingHorizontal: 24, paddingTop: 14, minHeight: 14 },
    viewfinder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
    bottom: { gap: 22, paddingHorizontal: 32 },
    controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    side: { width: 56 },
    thumb: {
        width: 46, height: 46, borderRadius: radius.sm, overflow: 'hidden',
        borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: c.raised,
    },
});

const makePermissionStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    top: { paddingHorizontal: 24 },
    body: { flex: 1, justifyContent: 'center', gap: 16, paddingHorizontal: 24, paddingBottom: 60 },
    tile: {
        width: 64, height: 64, borderRadius: radius.lg,
        backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
        alignItems: 'center', justifyContent: 'center', marginBottom: 4,
    },
    actions: { gap: 8, paddingTop: 8 },
});
