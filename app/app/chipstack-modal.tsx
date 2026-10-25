import {useLocalSearchParams, useRouter} from 'expo-router';
import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Animated, Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {Camera, CameraView} from 'expo-camera';
import {SafeAreaView, useSafeAreaInsets} from 'react-native-safe-area-context';
import {LinearGradient} from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import {Accelerometer} from 'expo-sensors';
import {Image} from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {isImageBlurry} from '@/lib/blur-detection';
import {color, radius, type} from '@/constants/design';
import {Icon} from '@/components/cs/icon';
import {Badge, Button, IconButton} from '@/components/cs/controls';
import {FrameBrackets, Glow} from '@/components/cs/art';
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {DEMO_PHOTO_URI} from '@/services/screenshot-fixtures';

const REQUIRED_TILT_FROM_UPRIGHT = 45;
const SHUTTER = 80;
// Space between the shutter and the bottom safe area, and between the toast and the shutter.
const SHUTTER_GAP = 38;

function getTiltAngle(x: number, y: number, z: number): number {
    const angleFromVertical = Math.atan2(Math.sqrt(x * x + y * y), Math.abs(z)) * (180 / Math.PI);
    return 90 - angleFromVertical;
}

type DemoState = 'good' | 'badAngle' | 'tip' | 'permission';

export default function ChipstackModal() {
    // Event is always chosen before the camera opens, so eventId is required.
    // retakeReason arrives when the processing screen bounces a bad-framing shot back.
    const {eventId, retakeReason: incomingRetakeReason, state} =
        useLocalSearchParams<{ eventId: string; retakeReason?: string; state?: DemoState }>();
    // Screenshot builds show the demo photo in a fixed state instead of the live camera.
    const demo: DemoState | null = SCREENSHOT_MODE ? (state ?? 'good') : null;

    const router = useRouter();
    const insets = useSafeAreaInsets();
    const {width: screenWidth} = useWindowDimensions();
    const [facing, setFacing] = useState<'front' | 'back'>('back');
    const [captured, setCaptured] = useState(false);
    const [permission, setPermission] = useState<{ granted: boolean } | null>(null);
    const [tiltAngle, setTiltAngle] = useState(0);
    // Drives the retake toast (local blur reject, or a reason handed back by processing).
    const [retakeReason, setRetakeReason] = useState<string | null>(null);
    const [showTip, setShowTip] = useState(false);
    const cameraRef = useRef<CameraView>(null);

    const flashAnim = useRef(new Animated.Value(0)).current;
    const shutterScale = useRef(new Animated.Value(1)).current;
    const angleIndicatorAnim = useRef(new Animated.Value(0)).current;

    const isAngleOk = tiltAngle <= REQUIRED_TILT_FROM_UPRIGHT && tiltAngle >= 15;

    useEffect(() => {
        if (!demo) return;
        setPermission({granted: demo !== 'permission'});
        setTiltAngle(demo === 'badAngle' ? 62 : 28);
        setShowTip(demo === 'tip');
        if (demo === 'badAngle') setRetakeReason('Line your stacks up in one row, side by side, then retake.');
    }, [demo]);

    useEffect(() => {
        if (demo) return;
        Camera.getCameraPermissionsAsync().then(setPermission);
    }, [demo]);

    // Surface a retake reason handed back from the processing screen (frame invalid).
    useEffect(() => {
        if (incomingRetakeReason) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            setRetakeReason(incomingRetakeReason);
            const t = setTimeout(() => setRetakeReason(null), 4000);
            return () => clearTimeout(t);
        }
    }, [incomingRetakeReason]);

    useEffect(() => {
        if (demo) return;
        AsyncStorage.getItem('camera_tip_seen').then(val => {
            if (!val) setShowTip(true);
        });
    }, [demo]);

    useEffect(() => {
        if (demo) return;
        Accelerometer.setUpdateInterval(100);
        const sub = Accelerometer.addListener(({x, y, z}) => {
            setTiltAngle(Math.round(getTiltAngle(x, y, z)));
        });
        return () => sub.remove();
    }, [demo]);

    useEffect(() => {
        if (!isAngleOk) {
            Animated.loop(
                Animated.sequence([
                    Animated.timing(angleIndicatorAnim, {toValue: 1, duration: 600, useNativeDriver: true}),
                    Animated.timing(angleIndicatorAnim, {toValue: 0, duration: 600, useNativeDriver: true}),
                ])
            ).start();
        } else {
            angleIndicatorAnim.stopAnimation();
            angleIndicatorAnim.setValue(1);
        }
    }, [isAngleOk, angleIndicatorAnim]);

    const dismissTip = async () => {
        setShowTip(false);
        await AsyncStorage.setItem('camera_tip_seen', 'true');
    };

    const requestPermission = async () => {
        const result = await Camera.requestCameraPermissionsAsync();
        setPermission(result);
    };

    const triggerFlash = () => {
        flashAnim.setValue(1);
        Animated.timing(flashAnim, {toValue: 0, duration: 300, useNativeDriver: true}).start();
    };

    // Show a retake toast for a few seconds, re-enable the shutter.
    const rejectWithRetake = (reason: string) => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setRetakeReason(reason);
        setCaptured(false);
        setTimeout(() => setRetakeReason(null), 3000);
    };

    const handleShutter = async () => {
        if (!cameraRef.current || captured) return;

        if (!isAngleOk) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            return;
        }

        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);

        Animated.sequence([
            Animated.spring(shutterScale, {toValue: 0.88, useNativeDriver: true, speed: 50, bounciness: 0}),
            Animated.spring(shutterScale, {toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6}),
        ]).start();

        triggerFlash();
        setCaptured(true);

        try {
            // Full frame, no crop. The slot is a framing guide only; cropping to it
            // clipped tall stacks before the detector saw them. The detector localises
            // stacks itself, so we upload the whole photo.
            const photo = await cameraRef.current.takePictureAsync({quality: 1});

            // Cheap local pre-filter: reject an obviously blurry shot before we upload
            // it. Framing validation + counting happen server-side in the next screen.
            if (await isImageBlurry(photo.uri)) {
                rejectWithRetake('Photo is too blurry. Please retake.');
                return;
            }

            Image.prefetch(photo.uri);
            router.replace({
                pathname: '/chip-processing',
                params: {uri: photo.uri, eventId},
            });
        } catch {
            setCaptured(false);
        }
    };

    const handleFlip = () => {
        Haptics.selectionAsync();
        setFacing(f => (f === 'back' ? 'front' : 'back'));
    };

    if (!permission) {
        return <View style={[styles.container, styles.centered]}><ActivityIndicator color={color.lime}/></View>;
    }

    if (!permission.granted) {
        return (
            <SafeAreaView edges={['top']} style={styles.container}>
                <View style={styles.permissionTop}>
                    <IconButton icon="close" variant="glass" onPress={() => router.back()} accessibilityLabel="Close"/>
                </View>
                <View style={styles.permissionBody}>
                    <Glow width={220} height={200} tint={color.lime} opacity={0.18} style={styles.permissionGlow}/>
                    <View style={styles.permissionTile}>
                        <Icon name="camera" size={40} color={color.lime}/>
                    </View>
                    <Text style={[type.displayM, styles.textCenter]}>Camera access</Text>
                    <Text style={[type.bodyM, styles.textCenter, styles.permissionCopy]}>
                        Allow camera access to photograph your chip stacks.
                    </Text>
                </View>
                <View style={[styles.permissionActions, {paddingBottom: insets.bottom + 4}]}>
                    <Button label="Continue" onPress={requestPermission}/>
                </View>
            </SafeAreaView>
        );
    }

    const angleTint = isAngleOk ? color.lime : color.negative;
    const anglePulseOpacity = angleIndicatorAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0.4, 1],
    });
    const slotWidth = screenWidth * 0.9;
    const slotHeight = slotWidth * 0.565;
    const shutterBottom = insets.bottom + SHUTTER_GAP;

    return (
        <View style={styles.container}>
            {demo ? (
                <Image source={{uri: DEMO_PHOTO_URI}} style={StyleSheet.absoluteFill} contentFit="cover"/>
            ) : (
                <CameraView
                    ref={cameraRef}
                    style={StyleSheet.absoluteFill}
                    facing={facing}
                />
            )}

            {/* Scrims keep the controls readable over a bright table */}
            <LinearGradient
                pointerEvents="none"
                colors={['rgba(0,0,0,0.6)', 'rgba(0,0,0,0)']}
                style={styles.topScrim}
            />
            <LinearGradient
                pointerEvents="none"
                colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.85)']}
                style={styles.bottomScrim}
            />

            {/* Flash overlay */}
            <Animated.View
                pointerEvents="none"
                style={[styles.flashOverlay, {opacity: flashAnim}]}
            />

            {/* Top bar */}
            <SafeAreaView edges={['top']} style={styles.topBarWrap} pointerEvents="box-none">
                <View style={styles.topBar}>
                    <IconButton icon="close" variant="glass" onPress={() => router.back()} accessibilityLabel="Close"/>
                    <Text style={type.titleM}>Chip stacks</Text>
                    <IconButton icon="rotate" variant="glass" onPress={handleFlip} accessibilityLabel="Flip camera"/>
                </View>
            </SafeAreaView>

            {/* Wide alignment slot: a framing guide (no longer a crop boundary). */}
            <View style={styles.viewfinderWrapper} pointerEvents="none">
                <FrameBrackets width={slotWidth} height={slotHeight} tint={angleTint} arm={36} stroke={4}/>

                <View style={styles.guidance}>
                    <Animated.View style={{opacity: anglePulseOpacity}}>
                        <Badge
                            dot
                            tone={isAngleOk ? 'lime' : 'negative'}
                            label={isAngleOk
                                ? `${tiltAngle}° — good angle`
                                : `${tiltAngle}° — point down more`}
                        />
                    </Animated.View>
                    <Text style={type.bodyM}>Lay your stacks in one row, side by side</Text>
                </View>
            </View>

            {/* Retake toast (blur reject, or a reason handed back from processing) */}
            {retakeReason && (
                <View style={[styles.retakeToast, {bottom: shutterBottom + SHUTTER + SHUTTER_GAP}]}>
                    <Icon name="alert" size={18} color={color.negative}/>
                    <Text style={[type.bodyS, styles.retakeText]}>{retakeReason}</Text>
                </View>
            )}

            {/* Shutter */}
            <Animated.View style={[styles.shutterWrap, {bottom: shutterBottom, transform: [{scale: shutterScale}]}]}>
                <Pressable
                    style={[styles.shutter, (!isAngleOk || captured) && styles.shutterDisabled]}
                    onPress={handleShutter}
                    disabled={captured}
                    accessibilityRole="button"
                    accessibilityLabel="Take photo"
                >
                    <View style={[styles.shutterInner, {backgroundColor: isAngleOk ? color.lime : color.textTertiary}]}/>
                </Pressable>
            </Animated.View>

            {/* First-time tip overlay */}
            {showTip && (
                <Pressable style={styles.tipOverlay} onPress={dismissTip}>
                    <View style={styles.tipCard}>
                        <View style={styles.tipTile}>
                            <Icon name="zap" size={24} color={color.lime}/>
                        </View>
                        <Text style={type.displayM}>Quick tip</Text>
                        <Text style={[type.bodyL, {color: color.textSecondary}]}>
                            Lay your stacks in a single row, side by side, one colour per stack {'—'} keep
                            them roughly inside the frame. We{'’'}ll check the shot and ask for a retake if
                            it{'’'}s off.
                        </Text>
                    </View>
                    <Text style={[type.labelM, styles.tipDismiss]}>Tap anywhere to continue</Text>
                </Pressable>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: color.sunken},
    centered: {justifyContent: 'center', alignItems: 'center'},
    textCenter: {textAlign: 'center'},

    permissionTop: {paddingLeft: 16, paddingTop: 4},
    permissionBody: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 40},
    permissionGlow: {alignSelf: 'center', top: '50%', marginTop: -150},
    permissionTile: {
        width: 88, height: 88, borderRadius: radius.xl,
        backgroundColor: color.limeSoft, borderWidth: 1, borderColor: color.lime,
        alignItems: 'center', justifyContent: 'center',
    },
    permissionCopy: {color: color.textSecondary, maxWidth: 280},
    permissionActions: {paddingHorizontal: 24},

    topScrim: {position: 'absolute', top: 0, left: 0, right: 0, height: 120},
    bottomScrim: {position: 'absolute', bottom: 0, left: 0, right: 0, height: 300},
    flashOverlay: {...StyleSheet.absoluteFillObject, backgroundColor: '#fff', zIndex: 20},
    topBarWrap: {position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10},
    topBar: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 16, paddingTop: 4,
    },

    viewfinderWrapper: {...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', gap: 28},
    guidance: {alignItems: 'center', gap: 10},

    retakeToast: {
        position: 'absolute', left: 24, right: 24,
        flexDirection: 'row', alignItems: 'center', gap: 10,
        paddingLeft: 14, paddingRight: 16, paddingVertical: 12,
        borderRadius: 16, borderWidth: 1, borderColor: color.negative,
        backgroundColor: color.overlay,
    },
    retakeText: {flex: 1},

    shutterWrap: {position: 'absolute', alignSelf: 'center'},
    shutter: {
        width: SHUTTER, height: SHUTTER, borderRadius: SHUTTER / 2,
        borderWidth: 4, borderColor: '#FFFFFF',
        justifyContent: 'center', alignItems: 'center',
    },
    shutterDisabled: {opacity: 0.5},
    shutterInner: {width: 62, height: 62, borderRadius: 31},

    tipOverlay: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.85)',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 30,
        paddingHorizontal: 28,
    },
    tipCard: {
        alignSelf: 'stretch',
        backgroundColor: color.surface,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: color.lime,
        paddingHorizontal: 22,
        paddingVertical: 24,
        gap: 14,
    },
    tipTile: {
        width: 48, height: 48, borderRadius: 14, backgroundColor: color.limeSoft,
        alignItems: 'center', justifyContent: 'center',
    },
    tipDismiss: {color: color.textTertiary, marginTop: 20},
});
