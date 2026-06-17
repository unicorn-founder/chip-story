import {useLocalSearchParams, useRouter} from 'expo-router';
import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Animated, Dimensions, Pressable, StyleSheet, Text, View,} from 'react-native';
import {Camera, CameraView} from 'expo-camera';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {IconSymbol} from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';
import {Accelerometer} from 'expo-sensors';
import {Image} from 'expo-image';
import * as ImageManipulator from 'expo-image-manipulator';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {isImageBlurry} from '@/lib/blur-detection';

const {width: SCREEN_WIDTH} = Dimensions.get('window');

const REQUIRED_TILT_FROM_UPRIGHT = 45;

// Grow the crop slightly beyond the drawn frame so chips that touch the guide
// aren't clipped at the edge. Set to 0 for an exact-frame crop.
const CROP_PADDING_RATIO = 0.04;

function getTiltAngle(x: number, y: number, z: number): number {
    const angleFromVertical = Math.atan2(Math.sqrt(x * x + y * y), Math.abs(z)) * (180 / Math.PI);
    return 90 - angleFromVertical;
}

type Rect = { x: number; y: number; width: number; height: number };
type Crop = { originX: number; originY: number; width: number; height: number };

/**
 * Map the on-screen viewfinder rectangle (dp, window coords) to a pixel crop on
 * the captured photo. The preview fills the screen with a COVER fit; the captured
 * photo is the full sensor frame, so we invert that transform. Assumes the photo
 * and screen share orientation; the caller guards the mismatched case.
 */
function viewfinderToCrop(frame: Rect, photoW: number, photoH: number): Crop | null {
    const {width: screenW, height: screenH} = Dimensions.get('window');
    if (!photoW || !photoH || !screenW || !screenH) return null;

    const scale = Math.max(screenW / photoW, screenH / photoH);
    const offsetX = (screenW - photoW * scale) / 2;
    const offsetY = (screenH - photoH * scale) / 2;

    const padX = frame.width * CROP_PADDING_RATIO;
    const padY = frame.height * CROP_PADDING_RATIO;

    let originX = (frame.x - padX - offsetX) / scale;
    let originY = (frame.y - padY - offsetY) / scale;
    let width = (frame.width + padX * 2) / scale;
    let height = (frame.height + padY * 2) / scale;

    originX = Math.max(0, Math.min(originX, photoW));
    originY = Math.max(0, Math.min(originY, photoH));
    width = Math.min(width, photoW - originX);
    height = Math.min(height, photoH - originY);

    if (width <= 0 || height <= 0) return null;

    return {
        originX: Math.round(originX),
        originY: Math.round(originY),
        width: Math.round(width),
        height: Math.round(height),
    };
}

export default function ChipstackModal() {
    // Event is always chosen before the camera opens, so eventId is required.
    // retakeReason arrives when the processing screen bounces a bad-framing shot back.
    const {eventId, retakeReason: incomingRetakeReason} =
        useLocalSearchParams<{ eventId: string; retakeReason?: string }>();

    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [facing, setFacing] = useState<'front' | 'back'>('back');
    const [captured, setCaptured] = useState(false);
    const [permission, setPermission] = useState<{ granted: boolean } | null>(null);
    const [tiltAngle, setTiltAngle] = useState(0);
    // Drives the retake toast (local blur reject, or a reason handed back by processing).
    const [retakeReason, setRetakeReason] = useState<string | null>(null);
    const [showTip, setShowTip] = useState(false);
    const cameraRef = useRef<CameraView>(null);
    const viewfinderRef = useRef<View>(null);

    const flashAnim = useRef(new Animated.Value(0)).current;
    const shutterScale = useRef(new Animated.Value(1)).current;
    const angleIndicatorAnim = useRef(new Animated.Value(0)).current;

    const isAngleOk = tiltAngle <= REQUIRED_TILT_FROM_UPRIGHT;

    useEffect(() => {
        Camera.getCameraPermissionsAsync().then(setPermission);
    }, []);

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
        AsyncStorage.getItem('camera_tip_seen').then(val => {
            if (!val) setShowTip(true);
        });
    }, []);

    useEffect(() => {
        Accelerometer.setUpdateInterval(100);
        const sub = Accelerometer.addListener(({x, y, z}) => {
            setTiltAngle(Math.round(getTiltAngle(x, y, z)));
        });
        return () => sub.remove();
    }, []);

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
    }, [isAngleOk]);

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

    const measureViewfinder = (): Promise<Rect | null> =>
        new Promise(resolve => {
            const node = viewfinderRef.current;
            if (!node) return resolve(null);
            node.measureInWindow((x, y, width, height) => {
                if (width && height) resolve({x, y, width, height});
                else resolve(null);
            });
        });

    // Crop the photo to the viewfinder. Falls back to the full photo if anything
    // is off (no measurement, orientation mismatch, manipulator error).
    const cropToViewfinder = async (uri: string, photoW: number, photoH: number): Promise<string> => {
        try {
            const frame = await measureViewfinder();
            if (!frame) return uri;

            const {width: screenW, height: screenH} = Dimensions.get('window');
            const photoPortrait = photoH >= photoW;
            const screenPortrait = screenH >= screenW;
            if (photoPortrait !== screenPortrait) return uri;

            const crop = viewfinderToCrop(frame, photoW, photoH);
            if (!crop) return uri;

            const result = await ImageManipulator.manipulateAsync(
                uri,
                [{crop}],
                {compress: 0.9, format: ImageManipulator.SaveFormat.JPEG},
            );
            return result.uri;
        } catch {
            return uri;
        }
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
            const photo = await cameraRef.current.takePictureAsync({quality: 1});

            // Crop to the alignment frame; this cropped image is what gets uploaded
            // and sent to the backend for framing validation + counting.
            const croppedUri = await cropToViewfinder(photo.uri, photo.width, photo.height);

            // Cheap local pre-filter: reject an obviously blurry shot before we upload
            // it. Framing validation + counting happen server-side in the next screen.
            if (await isImageBlurry(croppedUri)) {
                rejectWithRetake('Photo is too blurry. Please retake.');
                return;
            }

            Image.prefetch(croppedUri);
            router.replace({
                pathname: '/chip-processing',
                params: {uri: croppedUri, eventId},
            });
        } catch (e) {
            setCaptured(false);
        }
    };

    const handleFlip = () => {
        Haptics.selectionAsync();
        setFacing(f => (f === 'back' ? 'front' : 'back'));
    };

    if (!permission) {
        return <View style={styles.centered}><ActivityIndicator color="#D4E815"/></View>;
    }

    if (!permission.granted) {
        return (
            <View style={[styles.centered, styles.permissionContainer]}>
                <IconSymbol name="camera.fill" size={48} color="#D4E815"/>
                <Text style={styles.permissionTitle}>Camera Access</Text>
                <Text style={styles.permissionBody}>
                    Allow camera access to photograph your chip stacks.
                </Text>
                <Pressable style={styles.permissionBtn} onPress={requestPermission}>
                    <Text style={styles.permissionBtnText}>Continue</Text>
                </Pressable>
            </View>
        );
    }

    const angleColor = isAngleOk ? '#D4E815' : '#ff6b6b';
    const anglePulseOpacity = angleIndicatorAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0.4, 1],
    });

    return (
        <View style={styles.container}>
            <CameraView
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                facing={facing}
            />

            {/* Flash overlay */}
            <Animated.View
                pointerEvents="none"
                style={[styles.flashOverlay, {opacity: flashAnim}]}
            />

            {/* Top bar */}
            <View style={[styles.topBar, {paddingTop: insets.top + 8}]}>
                <Pressable style={styles.iconBtn} onPress={() => router.back()}>
                    <IconSymbol name="xmark" size={20} color="#fff"/>
                </Pressable>
                <Text style={styles.topTitle}>Chip Stacks</Text>
                <Pressable style={styles.iconBtn} onPress={handleFlip}>
                    <IconSymbol name="arrow.triangle.2.circlepath.camera" size={22} color="#fff"/>
                </Pressable>
            </View>

            {/* Wide, short alignment slot: its shape says "one row, left to right". */}
            <View style={styles.viewfinderWrapper} pointerEvents="none">
                <View ref={viewfinderRef} style={[styles.viewfinder, {borderColor: angleColor}]}>
                    {(['tl', 'tr', 'bl', 'br'] as const).map(corner => (
                        <View key={corner} style={[styles.corner, styles[corner], {borderColor: angleColor}]}/>
                    ))}
                </View>

                {/* Angle pill */}
                <Animated.View
                    style={[styles.anglePill, {backgroundColor: angleColor + '22', opacity: anglePulseOpacity}]}>
                    <View style={[styles.angleDot, {backgroundColor: angleColor}]}/>
                    <Text style={[styles.angleText, {color: angleColor}]}>
                        {isAngleOk
                            ? `${tiltAngle}\u00b0 \u2014 good angle`
                            : `${tiltAngle}\u00b0 \u2014 point down more`}
                    </Text>
                </Animated.View>

                <Text style={styles.instructionText}>
                    Lay your stacks in one row, side by side
                </Text>
            </View>

            {/* Retake toast (blur reject, or a reason handed back from processing) */}
            {retakeReason && (
                <View style={styles.blurToast}>
                    <IconSymbol name="exclamationmark.triangle.fill" size={16} color="#ff6b6b"/>
                    <Text style={styles.blurToastText}>{retakeReason}</Text>
                </View>
            )}

            {/* Bottom controls */}
            <View style={[styles.bottomBar, {paddingBottom: insets.bottom + 16}]}>
                <View style={styles.sideSlot}/>

                <Animated.View style={{transform: [{scale: shutterScale}]}}>
                    <Pressable
                        style={[
                            styles.shutter,
                            !isAngleOk && styles.shutterDisabled,
                            captured && styles.shutterDisabled,
                        ]}
                        onPress={handleShutter}
                        disabled={captured}
                    >
                        <View style={[styles.shutterInner, {backgroundColor: isAngleOk ? '#D4E815' : '#555'}]}/>
                    </Pressable>
                </Animated.View>

                <View style={styles.sideSlot}/>
            </View>

            {/* First-time tip overlay */}
            {showTip && (
                <Pressable style={styles.tipOverlay} onPress={dismissTip}>
                    <View style={styles.tipCard}>
                        <IconSymbol name="lightbulb.fill" size={28} color="#D4E815"/>
                        <Text style={styles.tipTitle}>Quick tip</Text>
                        <Text style={styles.tipBody}>
                            Lay your stacks in a single row, side by side, one color per stack \u2014 and fit
                            them inside the box. We'll check the shot and ask for a retake if it's off.
                        </Text>
                        <Text style={styles.tipDismiss}>Tap anywhere to continue</Text>
                    </View>
                </Pressable>
            )}
        </View>
    );
}

const SLOT_WIDTH = SCREEN_WIDTH * 0.9;
const SLOT_HEIGHT = SLOT_WIDTH * 0.34; // wide + short: a single horizontal row
const CORNER_SIZE = 26;
const CORNER_THICKNESS = 3;

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: '#000'},
    centered: {flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#111'},
    permissionContainer: {gap: 12, paddingHorizontal: 40},
    permissionTitle: {color: '#fff', fontSize: 22, fontWeight: '700', marginTop: 16},
    permissionBody: {color: '#aaa', fontSize: 15, textAlign: 'center', lineHeight: 22},
    permissionBtn: {
        marginTop: 12,
        backgroundColor: '#D4E815',
        borderRadius: 14,
        paddingVertical: 14,
        paddingHorizontal: 36,
    },
    permissionBtnText: {color: '#000', fontWeight: '700', fontSize: 16},
    flashOverlay: {...StyleSheet.absoluteFillObject, backgroundColor: '#fff', zIndex: 20},
    topBar: {
        position: 'absolute', top: 0, left: 0, right: 0,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingBottom: 12, zIndex: 10,
        backgroundColor: 'rgba(0,0,0,0.35)',
    },
    iconBtn: {
        width: 40, height: 40, borderRadius: 20,
        backgroundColor: 'rgba(255,255,255,0.15)',
        justifyContent: 'center', alignItems: 'center',
    },
    topTitle: {color: '#fff', fontSize: 16, fontWeight: '600', letterSpacing: 0.4},
    viewfinderWrapper: {flex: 1, justifyContent: 'center', alignItems: 'center', gap: 18},
    viewfinder: {width: SLOT_WIDTH, height: SLOT_HEIGHT, position: 'relative'},
    corner: {position: 'absolute', width: CORNER_SIZE, height: CORNER_SIZE, borderRadius: 3},
    tl: {top: 0, left: 0, borderTopWidth: CORNER_THICKNESS, borderLeftWidth: CORNER_THICKNESS},
    tr: {top: 0, right: 0, borderTopWidth: CORNER_THICKNESS, borderRightWidth: CORNER_THICKNESS},
    bl: {bottom: 0, left: 0, borderBottomWidth: CORNER_THICKNESS, borderLeftWidth: CORNER_THICKNESS},
    br: {bottom: 0, right: 0, borderBottomWidth: CORNER_THICKNESS, borderRightWidth: CORNER_THICKNESS},
    anglePill: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingHorizontal: 14, paddingVertical: 7,
        borderRadius: 20,
    },
    angleDot: {width: 7, height: 7, borderRadius: 4},
    angleText: {fontSize: 13, fontWeight: '600', letterSpacing: 0.2},
    instructionText: {
        color: 'rgba(255,255,255,0.6)',
        fontSize: 13,
        fontWeight: '500',
        letterSpacing: 0.3,
    },
    blurToast: {
        position: 'absolute',
        bottom: 160,
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: 'rgba(0,0,0,0.85)',
        paddingHorizontal: 20,
        paddingVertical: 12,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: '#ff6b6b33',
        maxWidth: SCREEN_WIDTH * 0.85,
    },
    blurToastText: {
        color: '#ff6b6b',
        fontSize: 13,
        fontWeight: '600',
        flexShrink: 1,
    },
    bottomBar: {
        position: 'absolute', bottom: 0, left: 0, right: 0,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 40, paddingTop: 24,
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    sideSlot: {width: 48},
    shutter: {
        width: 72, height: 72, borderRadius: 36,
        borderWidth: 4, borderColor: '#fff',
        justifyContent: 'center', alignItems: 'center',
    },
    shutterDisabled: {opacity: 0.4},
    shutterInner: {width: 56, height: 56, borderRadius: 28},
    tipOverlay: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.85)',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 30,
        padding: 40,
    },
    tipCard: {
        backgroundColor: '#1a1a1a',
        borderRadius: 20,
        padding: 32,
        alignItems: 'center',
        gap: 12,
        borderWidth: 1,
        borderColor: '#D4E81520',
    },
    tipTitle: {color: '#fff', fontSize: 20, fontWeight: '700'},
    tipBody: {color: '#aaa', fontSize: 15, textAlign: 'center', lineHeight: 22},
    tipDismiss: {color: '#666', fontSize: 12, marginTop: 8},
});
