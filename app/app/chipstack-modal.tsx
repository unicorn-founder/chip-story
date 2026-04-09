// app/modal.tsx
import {useLocalSearchParams, useRouter} from 'expo-router';
import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Animated, Dimensions, Pressable, StyleSheet, Text, View,} from 'react-native';
import {Camera, CameraView} from 'expo-camera';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {IconSymbol} from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';
import {Accelerometer} from 'expo-sensors';
import {Image} from 'expo-image';

const {width: SCREEN_WIDTH} = Dimensions.get('window');

// Angle from vertical: 0° = phone lying flat (ideal), 90° = phone upright
// We want the phone pointing mostly downward → tilt angle < 15° from flat → > 75° from upright
const REQUIRED_TILT_FROM_UPRIGHT = 45; // degrees

function getTiltAngle(x: number, y: number, z: number): number {
    // Angle from vertical (upright) in degrees
    const angleFromVertical = Math.atan2(Math.sqrt(x * x + y * y), Math.abs(z)) * (180 / Math.PI);
    return 90 - angleFromVertical; // converts to "degrees from flat/horizontal"
}

export default function CameraModal() {
    const {eventId} = useLocalSearchParams<{ eventId?: string }>();

    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [facing, setFacing] = useState<'front' | 'back'>('back');
    const [captured, setCaptured] = useState(false);
    const [permission, setPermission] = useState<{ granted: boolean } | null>(null);
    const [tiltAngle, setTiltAngle] = useState(0); // degrees from horizontal
    const cameraRef = useRef<CameraView>(null);

    const flashAnim = useRef(new Animated.Value(0)).current;
    const shutterScale = useRef(new Animated.Value(1)).current;
    const angleIndicatorAnim = useRef(new Animated.Value(0)).current;

    // Derived: is the angle good enough?
    const isAngleOk = tiltAngle <= REQUIRED_TILT_FROM_UPRIGHT;

    useEffect(() => {
        Camera.getCameraPermissionsAsync().then(setPermission);
    }, []);

    useEffect(() => {
        Accelerometer.setUpdateInterval(100);
        const sub = Accelerometer.addListener(({x, y, z}) => {
            const angle = getTiltAngle(x, y, z);
            setTiltAngle(Math.round(angle));
        });
        return () => sub.remove();
    }, []);

    // Pulse the angle warning when not ok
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

    const requestPermission = async () => {
        const result = await Camera.requestCameraPermissionsAsync();
        setPermission(result);
    };

    const triggerFlash = () => {
        flashAnim.setValue(1);
        Animated.timing(flashAnim, {
            toValue: 0,
            duration: 300,
            useNativeDriver: true,
        }).start();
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
            const photo = await cameraRef.current.takePictureAsync({quality: 0.9});
            Image.prefetch(photo.uri);
            router.replace({
                pathname: '/chip-detail',
                params: {uri: photo.uri, ...(eventId ? {eventId} : {})},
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
                    Allow camera access to photograph your chip stack.
                </Text>
                <Pressable style={styles.permissionBtn} onPress={requestPermission}>
                    <Text style={styles.permissionBtnText}>Allow Camera</Text>
                </Pressable>
                <Pressable style={styles.dismissBtn} onPress={() => router.back()}>
                    <Text style={styles.dismissText}>Not now</Text>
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
                <Text style={styles.topTitle}>Chip Stack</Text>
                <Pressable style={styles.iconBtn} onPress={handleFlip}>
                    <IconSymbol name="arrow.triangle.2.circlepath.camera" size={22} color="#fff"/>
                </Pressable>
            </View>

            {/* Viewfinder + angle feedback */}
            <View style={styles.viewfinderWrapper} pointerEvents="none">
                <View style={[styles.viewfinder, {borderColor: angleColor}]}>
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
                            ? `${tiltAngle}° — good angle`
                            : `${tiltAngle}° — point down more`}
                    </Text>
                </Animated.View>
            </View>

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
        </View>
    );
}

const VIEWFINDER_SIZE = SCREEN_WIDTH * 0.78;
const CORNER_SIZE = 28;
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
        paddingHorizontal: 36
    },
    permissionBtnText: {color: '#000', fontWeight: '700', fontSize: 16},
    dismissBtn: {paddingVertical: 10},
    dismissText: {color: '#666', fontSize: 14},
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
    viewfinderWrapper: {flex: 1, justifyContent: 'center', alignItems: 'center', gap: 20},
    viewfinder: {width: VIEWFINDER_SIZE, height: VIEWFINDER_SIZE * 0.72, position: 'relative'},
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
    bottomBar: {
        position: 'absolute', bottom: 0, left: 0, right: 0,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 40, paddingTop: 24,
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    sideSlot: {width: 48},
    shutter: {
        width: 72,
        height: 72,
        borderRadius: 36,
        borderWidth: 4,
        borderColor: '#fff',
        justifyContent: 'center',
        alignItems: 'center'
    },
    shutterDisabled: {opacity: 0.4},
    shutterInner: {width: 56, height: 56, borderRadius: 28},
});