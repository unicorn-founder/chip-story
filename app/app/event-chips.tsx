// app/event-chips.tsx
import React, {useState, useRef, useEffect} from 'react';
import {
    View, Text, TextInput, Pressable, ScrollView,
    StyleSheet, Image, Animated,
    KeyboardAvoidingView, Platform, ActivityIndicator, Alert,
} from 'react-native';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {CameraView, Camera} from 'expo-camera';
import {IconSymbol} from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';
import {Accelerometer} from 'expo-sensors';
import {supabase} from '@/services/supabase';
import {API_BASE_URL} from '@/services/config';
import PrimaryButton from '@/components/ui/primary-button';

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';
const MUTED = '#555e55';
const RED = '#ef4444';
const AMBER = '#f59e0b';

interface ChipType {
    id: string;
    uri: string;
    value: number | null;
    color: string | null;
    colorName: string | null;
    analyzing: boolean;
    error: 'error' | 'inconclusive' | null;
    existing?: boolean; // already saved in DB
}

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
                const {data, error} = await supabase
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
            const chipList: Array<{value: number | null; color: string | null; colorName: string | null}> =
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
                        const {error} = await supabase.from('event_chips').delete().eq('id', id);
                        if (error) {
                            Alert.alert('Error', 'Could not delete chip.');
                            return;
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
        const angleColor = isAngleOk ? ACCENT : '#ff6b6b';

        return (
            <View style={StyleSheet.absoluteFill}>
                <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back"/>

                <Animated.View pointerEvents="none" style={[styles.flashOverlay, {opacity: flashAnim}]}/>

                <View style={[styles.camTop, {paddingTop: insets.top + 8}]}>
                    <Pressable style={styles.camIconBtn} onPress={closeCamera}>
                        <IconSymbol name="xmark" size={18} color="#fff"/>
                    </Pressable>
                    <Text style={styles.camTitle}>Photograph chip face</Text>
                    <View style={{width: 40}}/>
                </View>

                <View style={styles.camViewfinderWrapper} pointerEvents="none">
                    <View style={styles.camViewfinder}>
                        {(['tl', 'tr', 'bl', 'br'] as const).map(corner => (
                            <View key={corner} style={[styles.corner, styles[corner], {borderColor: angleColor}]}/>
                        ))}
                    </View>
                    <View style={[styles.anglePill, {backgroundColor: angleColor + '22'}]}>
                        <View style={[styles.angleDot, {backgroundColor: angleColor}]}/>
                        <Text style={[styles.angleText, {color: angleColor}]}>
                            {isAngleOk ? `${tiltAngle}° — good angle` : `${tiltAngle}° — point down more`}
                        </Text>
                    </View>
                    <Text style={styles.camHint}>Fill the frame · value must be visible</Text>
                </View>

                <View style={[styles.camBottom, {paddingBottom: insets.bottom + 16}]}>
                    <View style={{width: 48}}/>
                    <Animated.View style={{transform: [{scale: shutterScale}]}}>
                        <Pressable
                            style={[styles.camShutter, (!isAngleOk || capturing) && styles.camShutterDisabled]}
                            onPress={captureChipPhoto}
                            disabled={capturing}
                        >
                            <View style={[styles.camShutterInner, {backgroundColor: isAngleOk ? ACCENT : '#555'}]}/>
                        </Pressable>
                    </Animated.View>
                    <View style={{width: 48}}/>
                </View>
            </View>
        );
    }

    if (loading) {
        return (
            <View style={[styles.container, {paddingTop: insets.top, justifyContent: 'center', alignItems: 'center'}]}>
                <ActivityIndicator color={ACCENT}/>
            </View>
        );
    }

    // ── Main screen ──────────────────────────────────────────
    return (
        <KeyboardAvoidingView
            style={{flex: 1}}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <View style={[styles.container, {paddingTop: insets.top}]}>
                <View style={styles.header}>
                    <Pressable style={styles.backBtn} onPress={() => router.back()}>
                        <IconSymbol name="chevron.left" size={18} color={TEXT}/>
                    </Pressable>
                    <Text style={styles.headerTitle}>Chip Types</Text>
                    <View style={{width: 36}}/>
                </View>

                <ScrollView
                    contentContainerStyle={[styles.scrollContent, {paddingBottom: insets.bottom + 100}]}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                >
                    <Text style={styles.stepDescription}>
                        Photograph each chip denomination. The value and color will be detected automatically.
                    </Text>

                    {chips.map(chip => (
                        <View key={chip.id} style={styles.chipCard}>
                            {chip.uri ? (
                                <Image source={{uri: chip.uri}} style={styles.chipPhoto}/>
                            ) : (
                                <View style={[styles.chipPhoto, {backgroundColor: BORDER, justifyContent: 'center', alignItems: 'center'}]}>
                                    <IconSymbol name="circle.grid.3x3" size={20} color={MUTED}/>
                                </View>
                            )}

                            <View style={styles.chipInfo}>
                                {chip.analyzing && (
                                    <View style={styles.chipAnalyzing}>
                                        <ActivityIndicator size="small" color={ACCENT}/>
                                        <Text style={styles.chipAnalyzingText}>Analyzing chip…</Text>
                                    </View>
                                )}

                                {!chip.analyzing && chip.error && (
                                    <View style={styles.manualEntry}>
                                        <View style={styles.manualBanner}>
                                            <IconSymbol
                                                name={chip.error === 'inconclusive' ? 'questionmark.circle' : 'exclamationmark.circle'}
                                                size={13}
                                                color={chip.error === 'inconclusive' ? AMBER : RED}
                                            />
                                            <Text style={[styles.manualBannerText, {color: chip.error === 'inconclusive' ? AMBER : RED}]}>
                                                {chip.error === 'inconclusive'
                                                    ? 'Could not read chip — enter manually'
                                                    : 'Analysis failed — enter manually'}
                                            </Text>
                                        </View>
                                        <View style={styles.manualFields}>
                                            <View style={styles.manualField}>
                                                <Text style={styles.manualFieldLabel}>VALUE</Text>
                                                <TextInput
                                                    style={[styles.manualFieldInput, !chip.value && styles.manualFieldInputRequired]}
                                                    value={chip.value !== null ? String(chip.value) : ''}
                                                    onChangeText={v => {
                                                        const n = parseInt(v, 10);
                                                        updateChipField(chip.id, {value: isNaN(n) ? null : n});
                                                    }}
                                                    keyboardType="numeric"
                                                    placeholder="e.g. 5000"
                                                    placeholderTextColor={MUTED}
                                                />
                                            </View>
                                            <View style={styles.manualField}>
                                                <Text style={styles.manualFieldLabel}>COLOR</Text>
                                                <TextInput
                                                    style={[styles.manualFieldInput, !chip.colorName && styles.manualFieldInputRequired]}
                                                    value={chip.colorName ?? ''}
                                                    onChangeText={v => updateChipField(chip.id, {colorName: v})}
                                                    placeholder="e.g. Yellow"
                                                    placeholderTextColor={MUTED}
                                                    autoCapitalize="words"
                                                />
                                            </View>
                                        </View>
                                    </View>
                                )}

                                {!chip.analyzing && !chip.error && (
                                    <>
                                        <View style={styles.chipDetected}>
                                            <View style={[styles.chipColorSwatch, {backgroundColor: chip.color ?? '#888'}]}/>
                                            <Text style={styles.chipColorName}>{chip.colorName}</Text>
                                        </View>
                                        <View style={styles.chipValueRow}>
                                            <Text style={styles.chipValueLabel}>Value</Text>
                                            <TextInput
                                                style={styles.chipValueInput}
                                                value={chip.value !== null ? String(chip.value) : ''}
                                                onChangeText={v => {
                                                    const n = parseInt(v, 10);
                                                    updateChipField(chip.id, {value: isNaN(n) ? null : n});
                                                }}
                                                keyboardType="numeric"
                                                placeholder="0"
                                                placeholderTextColor={MUTED}
                                                editable={!chip.existing}
                                            />
                                        </View>
                                    </>
                                )}
                            </View>

                            <Pressable style={styles.chipRemove} onPress={() => removeChip(chip.id)} hitSlop={8}>
                                <IconSymbol name="trash" size={16} color={RED}/>
                            </Pressable>
                        </View>
                    ))}

                    <Pressable style={styles.addChipBtn} onPress={openCamera}>
                        <IconSymbol name="camera.fill" size={18} color="#000"/>
                        <Text style={styles.addChipBtnText}>
                            {chips.length === 0 ? 'Photograph First Chip' : 'Add Another Chip'}
                        </Text>
                    </Pressable>

                    {chips.length === 0 && (
                        <View style={styles.emptyChips}>
                            <IconSymbol name="circle.grid.3x3" size={36} color={MUTED}/>
                            <Text style={styles.emptyChipsText}>No chips added yet</Text>
                            <Text style={styles.emptyChipsSubtext}>Photograph each denomination in play</Text>
                        </View>
                    )}
                </ScrollView>

                <View style={[styles.footer, {paddingBottom: insets.bottom + 12}]}>
                    <PrimaryButton
                        label={saving ? 'Saving…' : 'Done'}
                        variant="block"
                        onPress={handleSave}
                        disabled={saving || !canSave}
                    />
                </View>
            </View>
        </KeyboardAvoidingView>
    );
}

// ── Styles (same as add-event chip step) ─────────────────────
const VFSIZE = 220;
const CORNER_SIZE = 24;
const CORNER_T = 3;

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: BG},
    header: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingVertical: 14,
    },
    backBtn: {
        width: 36, height: 36, borderRadius: 18,
        backgroundColor: SURFACE, justifyContent: 'center', alignItems: 'center',
    },
    headerTitle: {color: TEXT, fontSize: 17, fontWeight: '700'},
    stepDescription: {color: TEXT_DIM, fontSize: 14, lineHeight: 20, marginBottom: 20},
    scrollContent: {paddingHorizontal: 20, paddingTop: 12},
    chipCard: {
        flexDirection: 'row', alignItems: 'center',
        backgroundColor: SURFACE, borderRadius: 14,
        borderWidth: 1, borderColor: BORDER,
        padding: 12, marginBottom: 10, gap: 12,
    },
    chipPhoto: {width: 64, height: 64, borderRadius: 32},
    chipInfo: {flex: 1},
    chipAnalyzing: {flexDirection: 'row', alignItems: 'center', gap: 8},
    chipAnalyzingText: {color: TEXT_DIM, fontSize: 13},
    manualEntry: {gap: 8},
    manualBanner: {flexDirection: 'row', alignItems: 'center', gap: 6},
    manualBannerText: {fontSize: 12, fontWeight: '600', flex: 1},
    manualFields: {flexDirection: 'row', gap: 8},
    manualField: {flex: 1, gap: 4},
    manualFieldLabel: {color: MUTED, fontSize: 10, fontWeight: '700', letterSpacing: 0.8},
    manualFieldInput: {
        backgroundColor: BG, borderRadius: 8,
        borderWidth: 1, borderColor: ACCENT + '66',
        paddingHorizontal: 8, paddingVertical: 6,
        color: ACCENT, fontSize: 13, fontWeight: '700',
    },
    manualFieldInputRequired: {borderColor: RED + '66'},
    chipDetected: {flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8},
    chipColorSwatch: {width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: BORDER},
    chipColorName: {color: TEXT, fontSize: 14, fontWeight: '600'},
    chipValueRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
    chipValueLabel: {color: TEXT_DIM, fontSize: 13},
    chipValueInput: {
        backgroundColor: BG, borderRadius: 8,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 10, paddingVertical: 6,
        color: ACCENT, fontSize: 15, fontWeight: '700', minWidth: 80,
    },
    chipRemove: {padding: 4},
    addChipBtn: {
        flexDirection: 'row', alignItems: 'center',
        justifyContent: 'center', gap: 8,
        backgroundColor: ACCENT, borderRadius: 12,
        paddingVertical: 14, marginBottom: 8,
    },
    addChipBtnText: {color: '#000', fontWeight: '700', fontSize: 15},
    emptyChips: {alignItems: 'center', paddingVertical: 32, gap: 10},
    emptyChipsText: {color: TEXT, fontSize: 16, fontWeight: '600'},
    emptyChipsSubtext: {color: TEXT_DIM, fontSize: 13, textAlign: 'center'},
    footer: {
        paddingHorizontal: 20, paddingTop: 12,
        borderTopWidth: 1, borderTopColor: BORDER, backgroundColor: BG,
    },
    flashOverlay: {...StyleSheet.absoluteFillObject, backgroundColor: '#fff', zIndex: 20},
    camTop: {
        position: 'absolute', top: 0, left: 0, right: 0,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingBottom: 12,
        backgroundColor: 'rgba(0,0,0,0.4)', zIndex: 10,
    },
    camIconBtn: {
        width: 40, height: 40, borderRadius: 20,
        backgroundColor: 'rgba(255,255,255,0.15)',
        justifyContent: 'center', alignItems: 'center',
    },
    camTitle: {color: '#fff', fontSize: 16, fontWeight: '600'},
    camViewfinderWrapper: {flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16},
    camViewfinder: {width: VFSIZE, height: VFSIZE, position: 'relative'},
    corner: {position: 'absolute', width: CORNER_SIZE, height: CORNER_SIZE, borderRadius: 3},
    tl: {top: 0, left: 0, borderTopWidth: CORNER_T, borderLeftWidth: CORNER_T},
    tr: {top: 0, right: 0, borderTopWidth: CORNER_T, borderRightWidth: CORNER_T},
    bl: {bottom: 0, left: 0, borderBottomWidth: CORNER_T, borderLeftWidth: CORNER_T},
    br: {bottom: 0, right: 0, borderBottomWidth: CORNER_T, borderRightWidth: CORNER_T},
    anglePill: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20,
    },
    angleDot: {width: 7, height: 7, borderRadius: 4},
    angleText: {fontSize: 13, fontWeight: '600'},
    camHint: {color: 'rgba(255,255,255,0.5)', fontSize: 13},
    camBottom: {
        position: 'absolute', bottom: 0, left: 0, right: 0,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 40, paddingTop: 24,
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    camShutter: {
        width: 72, height: 72, borderRadius: 36,
        borderWidth: 4, borderColor: '#fff',
        justifyContent: 'center', alignItems: 'center',
    },
    camShutterDisabled: {opacity: 0.4},
    camShutterInner: {width: 56, height: 56, borderRadius: 28},
});