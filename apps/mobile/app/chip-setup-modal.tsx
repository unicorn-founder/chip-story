// app/chip-setup-modal.tsx
//
// "Set up chips" for an event that has none yet, opened in a modal from the
// scan flow (select-event, chip-detail). Done inserts the photographed chips
// and calls onComplete.
import React, {useState, useRef} from 'react';
import {
    View, Text, ScrollView,
    StyleSheet, Animated,
    KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {CameraView, Camera} from 'expo-camera';
import * as Haptics from 'expo-haptics';
import {Accelerometer} from 'expo-sensors';
import {supabase} from '@/services/supabase';
import {API_BASE_URL} from '@/services/config';
import {color, type} from '@/constants/design';
import {Button} from '@/components/cs/controls';
import {NavBar, SIDE} from '@/components/cs/layout';
import {
    AddChipButton, ChipCard, ChipFaceCamera, ChipsEmptyState, FooterBar, type ChipDraft,
} from '@/components/chip-reference';

type ChipType = ChipDraft;

interface Props {
    eventId: string;
    onClose: () => void;
    onComplete: () => void;
}

export default function ChipSetupModal({eventId, onClose, onComplete}: Props) {
    const insets = useSafeAreaInsets();

    const [chips, setChips] = useState<ChipType[]>([]);
    const [saving, setSaving] = useState(false);

    const [showCamera, setShowCamera] = useState(false);
    const [cameraPermission, setCameraPermission] = useState<{granted: boolean} | null>(null);
    const [capturing, setCapturing] = useState(false);
    const [tiltAngle, setTiltAngle] = useState(0);
    const cameraRef = useRef<CameraView>(null);
    const accelSub = useRef<any>(null);
    const flashAnim = useRef(new Animated.Value(0)).current;
    const shutterScale = useRef(new Animated.Value(1)).current;

    const isAngleOk = true;

    const canSave = chips.length > 0 && chips.every(c =>
        !c.analyzing &&
        c.value !== null &&
        (c.error === null || (c.colorName !== null && c.colorName.trim().length > 0))
    );

    const openCamera = async () => {
        let perm = cameraPermission;
        if (!perm) {
            const result = await Camera.requestCameraPermissionsAsync();
            setCameraPermission(result);
            perm = result;
        }
        if (!perm.granted) {
            Alert.alert('Camera needed', 'Please allow camera access in Settings.');
            return;
        }
        Accelerometer.setUpdateInterval(100);
        accelSub.current = Accelerometer.addListener(({x, y, z}) => {
            const angleFromFlat = Math.atan2(Math.sqrt(x * x + y * y), Math.abs(z)) * (180 / Math.PI);
            setTiltAngle(Math.round(90 - angleFromFlat));
        });
        setShowCamera(true);
    };

    const closeCamera = () => {
        accelSub.current?.remove();
        accelSub.current = null;
        setShowCamera(false);
        setTiltAngle(0);
    };

    const captureChipPhoto = async () => {
        if (!cameraRef.current || capturing) return;

        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        setCapturing(true);

        flashAnim.setValue(1);
        Animated.timing(flashAnim, {toValue: 0, duration: 300, useNativeDriver: true}).start();

        Animated.sequence([
            Animated.spring(shutterScale, {toValue: 0.88, useNativeDriver: true, speed: 50, bounciness: 0}),
            Animated.spring(shutterScale, {toValue: 1, useNativeDriver: true, speed: 20, bounciness: 6}),
        ]).start();

        try {
            const photo = await cameraRef.current.takePictureAsync({quality: 0.85, base64: true});
            closeCamera();
            setCapturing(false);
            if (photo) analyzeChip(photo.uri, photo.base64 ?? '');
        } catch (e) {
            console.error('capture error:', e);
            setCapturing(false);
        }
    };

    function analyzeChip(uri: string, base64: string) {
        const batchId = Date.now().toString();
        const placeholderId = `${batchId}-pending`;
        setChips(prev => [...prev, {
            id: placeholderId, uri, value: null, color: null,
            colorName: null, analyzing: true, error: null,
        }]);
        doAnalysis(batchId, placeholderId, uri, base64);
    }

    async function doAnalysis(batchId: string, placeholderId: string, uri: string, base64: string) {
        try {
            const response = await fetch(`${API_BASE_URL}/api/chips/analysis/new`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({image: base64}),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();

            if (data.status === 'multiple') {
                setChips(prev => prev.filter(c => c.id !== placeholderId));   // no junk reference row
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                Alert.alert(
                    'One chip at a time',
                    'We detected more than one chip. Photograph a single chip so the reference stays clean.'
                );
                return;
            }
            const chipList: {value: number | null; color: string | null; colorName: string | null}[] =
                Array.isArray(data.chips) ? data.chips : [data];

            const hasAny = chipList.some(c => c.value !== null);

            if (!hasAny) {
                setChips(prev => prev.map(c => c.id === placeholderId ? {
                    ...c, analyzing: false, error: 'inconclusive',
                } : c));
                return;
            }

            const newChips: ChipType[] = chipList
                .filter(c => c.value !== null)
                .map((c, i) => ({
                    id: `${batchId}-${i}`,
                    uri, value: c.value, color: c.color, colorName: c.colorName,
                    analyzing: false, error: null,
                }));

            const inconclusiveChips: ChipType[] = chipList
                .filter(c => c.value === null)
                .map((c, i) => ({
                    id: `${batchId}-inc-${i}`,
                    uri, value: null, color: c.color, colorName: c.colorName,
                    analyzing: false, error: 'inconclusive' as const,
                }));

            setChips(prev => {
                const without = prev.filter(c => c.id !== placeholderId);
                return [...without, ...newChips, ...inconclusiveChips];
            });
        } catch {
            setChips(prev => prev.map(c => c.id === placeholderId ? {
                ...c, analyzing: false, error: 'error',
            } : c));
        }
    }

    const removeChip = (id: string) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setChips(prev => prev.filter(c => c.id !== id));
    };

    const updateChipField = (id: string, field: Partial<ChipType>) => {
        setChips(prev => prev.map(c => c.id === id ? {...c, ...field} : c));
    };

    async function uploadChipPhoto(chipId: string, localUri: string): Promise<string | null> {
        try {
            const response = await fetch(localUri);
            const arrayBuffer = await response.arrayBuffer();
            const uint8 = new Uint8Array(arrayBuffer);
            const path = `${eventId}/chips/${chipId}.jpg`;

            const {error} = await supabase.storage
                .from('chip-photos')
                .upload(path, uint8, {contentType: 'image/jpeg', upsert: true});

            if (error) throw error;

            const {data} = supabase.storage.from('chip-photos').getPublicUrl(path);
            return data.publicUrl;
        } catch (e) {
            console.error('uploadChipPhoto error:', e);
            return null;
        }
    }

    async function handleSave() {
        setSaving(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

        try {
            const chipRows = await Promise.all(
                chips.map(async chip => {
                    const photoUrl = await uploadChipPhoto(chip.id, chip.uri);
                    return {
                        event_id: eventId,
                        value: chip.value!,
                        color: chip.color,
                        color_name: chip.colorName,
                        photo_url: photoUrl,
                    };
                })
            );

            const {error} = await supabase.from('event_chips').insert(chipRows);
            if (error) throw error;

            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onComplete();
        } catch (e: any) {
            console.error('handleSave error:', e);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert('Save failed', e.message ?? 'Something went wrong.');
        } finally {
            setSaving(false);
        }
    }

    if (showCamera) {
        return (
            <ChipFaceCamera
                cameraRef={cameraRef}
                tiltAngle={tiltAngle}
                angleOk={isAngleOk}
                capturing={capturing}
                flashAnim={flashAnim}
                shutterScale={shutterScale}
                onClose={closeCamera}
                onCapture={captureChipPhoto}
            />
        );
    }

    return (
        <KeyboardAvoidingView
            style={{flex: 1, backgroundColor: color.canvas}}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <View style={[styles.container, {paddingTop: insets.top}]}>
                <NavBar title="Set up chips" onBack={onClose} backIcon="close" right={null}/>

                <ScrollView
                    contentContainerStyle={styles.body}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                >
                    <Text style={[type.bodyM, {color: color.textSecondary}]}>
                        Photograph each chip denomination in play. The value and colour are detected automatically.
                    </Text>

                    {chips.length === 0 ? (
                        <ChipsEmptyState body="Photograph each denomination in play" onPhotograph={openCamera}/>
                    ) : (
                        <>
                            {chips.map(chip => (
                                <ChipCard
                                    key={chip.id}
                                    chip={chip}
                                    onRemove={() => removeChip(chip.id)}
                                    onChange={patch => updateChipField(chip.id, patch)}
                                />
                            ))}
                            <AddChipButton onPress={openCamera}/>
                        </>
                    )}
                </ScrollView>

                <FooterBar>
                    <Button label="Done" onPress={handleSave} loading={saving} disabled={!canSave}/>
                </FooterBar>
            </View>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: color.canvas},
    body: {gap: 10, paddingHorizontal: SIDE, paddingTop: 4, paddingBottom: 24},
});
