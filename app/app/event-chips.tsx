// app/event-chips.tsx
//
// Chip types of one event: the saved denominations, plus new ones photographed
// here. Done inserts only the new chips; deleting a saved chip asks first.
import React, {useState, useRef, useEffect} from 'react';
import {
    View, Text, ScrollView,
    StyleSheet, Animated,
    KeyboardAvoidingView, Platform, ActivityIndicator, Alert,
} from 'react-native';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {CameraView, Camera} from 'expo-camera';
import * as Haptics from 'expo-haptics';
import {Accelerometer} from 'expo-sensors';
import {supabase} from '@/services/supabase';
import {API_BASE_URL} from '@/services/config';
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {demoEvent} from '@/services/screenshot-fixtures';
import {color, type} from '@/constants/design';
import {Button} from '@/components/cs/controls';
import {NavBar, SIDE} from '@/components/cs/layout';
import {
    AddChipButton, ChipCard, ChipFaceCamera, ChipsEmptyState, FooterBar, type ChipDraft,
} from '@/components/chip-reference';

type ChipType = ChipDraft;

export default function EventChipsScreen() {
    const {eventId} = useLocalSearchParams<{eventId: string}>();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [chips, setChips] = useState<ChipType[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    // Camera
    const [showCamera, setShowCamera] = useState(false);
    const [cameraPermission, setCameraPermission] = useState<{granted: boolean} | null>(null);
    const [capturing, setCapturing] = useState(false);
    const [tiltAngle, setTiltAngle] = useState(0);
    const cameraRef = useRef<CameraView>(null);
    const accelSub = useRef<any>(null);
    const flashAnim = useRef(new Animated.Value(0)).current;
    const shutterScale = useRef(new Animated.Value(1)).current;

    const isAngleOk = true;

    // Load existing chips
    useEffect(() => {
        async function load() {
            try {
                // Screenshot builds show the demo event's chips (services/screenshot-fixtures.ts).
                const {data, error} = SCREENSHOT_MODE
                    ? {data: demoEvent(eventId).event_chips, error: null}
                    : await supabase
                        .from('event_chips')
                        .select('id, value, color, color_name, photo_url')
                        .eq('event_id', eventId);

                if (error) throw error;

                const existing: ChipType[] = (data ?? []).map(c => ({
                    id: c.id,
                    uri: c.photo_url ?? '',
                    value: c.value,
                    color: c.color,
                    colorName: c.color_name,
                    analyzing: false,
                    error: null,
                    existing: true,
                }));
                setChips(existing);
            } catch (e) {
                console.error('load chips error:', e);
            } finally {
                setLoading(false);
            }
        }
        load();
    }, [eventId]);

    const canSave = chips.every(c =>
        !c.analyzing &&
        c.value !== null &&
        (c.error === null || (c.colorName !== null && c.colorName.trim().length > 0))
    );

    // ── Camera ───────────────────────────────────────────────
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
        if (!isAngleOk) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            return;
        }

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

    // ── Analysis ─────────────────────────────────────────────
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
                    uri,
                    value: c.value,
                    color: c.color,
                    colorName: c.colorName,
                    analyzing: false,
                    error: null,
                }));

            const inconclusiveChips: ChipType[] = chipList
                .filter(c => c.value === null)
                .map((c, i) => ({
                    id: `${batchId}-inc-${i}`,
                    uri,
                    value: null,
                    color: c.color,
                    colorName: c.colorName,
                    analyzing: false,
                    error: 'inconclusive' as const,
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

    const removeChip = async (id: string) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        const chip = chips.find(c => c.id === id);

        // If it's an existing DB row, delete it
        if (chip?.existing) {
            Alert.alert('Remove chip?', 'This will permanently delete this chip type.', [
                {text: 'Cancel', style: 'cancel'},
                {
                    text: 'Delete', style: 'destructive', onPress: async () => {
                        if (!SCREENSHOT_MODE) {
                            const {error} = await supabase.from('event_chips').delete().eq('id', id);
                            if (error) {
                                Alert.alert('Error', 'Could not delete chip.');
                                return;
                            }
                        }
                        setChips(prev => prev.filter(c => c.id !== id));
                    }
                },
            ]);
        } else {
            setChips(prev => prev.filter(c => c.id !== id));
        }
    };

    const updateChipField = (id: string, field: Partial<ChipType>) => {
        setChips(prev => prev.map(c => c.id === id ? {...c, ...field} : c));
    };

    // ── Upload ───────────────────────────────────────────────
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

    // ── Save ─────────────────────────────────────────────────
    async function handleSave() {
        if (SCREENSHOT_MODE) return; // screenshot builds never write
        setSaving(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

        try {
            // Only insert chips that don't already exist in the DB
            const newChips = chips.filter(c => !c.existing);

            if (newChips.length > 0) {
                const chipRows = await Promise.all(
                    newChips.map(async chip => {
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
            }

            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            router.back();
        } catch (e: any) {
            console.error('handleSave error:', e);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert('Save failed', e.message ?? 'Something went wrong. Please try again.');
        } finally {
            setSaving(false);
        }
    }

    // ── Camera overlay ───────────────────────────────────────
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

    if (loading) {
        return (
            <View style={[styles.container, {paddingTop: insets.top, justifyContent: 'center', alignItems: 'center'}]}>
                <ActivityIndicator color={color.lime}/>
            </View>
        );
    }

    // ── Main screen ──────────────────────────────────────────
    return (
        <KeyboardAvoidingView
            style={{flex: 1, backgroundColor: color.canvas}}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <View style={[styles.container, {paddingTop: insets.top}]}>
                <NavBar title="Chip types" onBack={() => router.back()} right={null}/>

                <ScrollView
                    contentContainerStyle={styles.body}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                >
                    <Text style={[type.bodyM, styles.intro]}>
                        Photograph each chip denomination. The value and colour are detected automatically.
                    </Text>

                    {chips.length === 0 ? (
                        <ChipsEmptyState body="Photograph each denomination in play" onPhotograph={openCamera}/>
                    ) : (
                        <>
                            {chips.map(chip => (
                                <ChipCard
                                    key={chip.id}
                                    chip={chip}
                                    variant="manage"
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
    intro: {color: color.textSecondary, marginBottom: 4},
});
