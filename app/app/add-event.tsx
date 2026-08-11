// app/add-event.tsx
import React, {useState, useRef} from 'react';
import {
    View, Text, TextInput, Pressable, ScrollView,
    StyleSheet, Animated, Image,
    KeyboardAvoidingView, Platform, ActivityIndicator,
    Alert,
} from 'react-native';
import {useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {CameraView, Camera} from 'expo-camera';
import {IconSymbol} from '@/components/ui/icon-symbol';
import * as Haptics from 'expo-haptics';
import {Accelerometer} from 'expo-sensors';
import * as Location from 'expo-location';
import {supabase} from '@/services/supabase';
import {API_BASE_URL} from '@/services/config';
import {analytics} from "@/services/mixpanel";
import PrimaryButton from "@/components/ui/primary-button";

const ACCENT = '#D4E815';
const BG = '#111412';
const SURFACE = '#1c1f1c';
const BORDER = '#2a2e2a';
const TEXT = '#eef0ee';
const TEXT_DIM = '#8a918a';
const MUTED = '#555e55';
const RED = '#ef4444';
const AMBER = '#f59e0b';

const STEPS = ['Event Info', 'Chip Setup', 'Review'];
const REQUIRED_TILT = 20;

interface ChipType {
    id: string;
    uri: string;
    value: number | null;
    color: string | null;
    colorName: string | null;
    analyzing: boolean;
    error: 'error' | 'inconclusive' | null;
}

export default function AddEventScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();

    const [step, setStep] = useState(0);
    const stepAnim = useRef(new Animated.Value(0)).current;

    // Step 0 — event info
    const [eventName, setEventName] = useState('');
    const [buyIn, setBuyIn] = useState('');
    const [startingStack, setStartingStack] = useState('');
    const [location, setLocation] = useState('');
    const [date, setDate] = useState(new Date().toLocaleDateString('en-GB'));
    const [locating, setLocating] = useState(false);

    // Step 1 — chips
    const [chips, setChips] = useState<ChipType[]>([]);
    const [saving, setSaving] = useState(false);

    // Camera
    const [showCamera, setShowCamera] = useState(false);
    const [cameraPermission, setCameraPermission] = useState<{ granted: boolean } | null>(null);
    const [capturing, setCapturing] = useState(false);
    const [tiltAngle, setTiltAngle] = useState(0);
    const cameraRef = useRef<CameraView>(null);
    const accelSub = useRef<any>(null);
    const flashAnim = useRef(new Animated.Value(0)).current;
    const shutterScale = useRef(new Animated.Value(1)).current;

    const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY'];
    const [currency, setCurrency] = useState('USD');

    const isAngleOk = true;

    const canProceedStep0 = eventName.trim().length > 0 && buyIn.trim().length > 0;
    const canProceedStep1 = chips.length === 0 || chips.every(c =>
        !c.analyzing &&
        c.value !== null &&
        (c.error === null || (c.colorName !== null && c.colorName.trim().length > 0))
    );

    const goToStep = (s: number) => {
        Haptics.selectionAsync();
        Animated.spring(stepAnim, {toValue: s, useNativeDriver: false, speed: 20, bounciness: 0}).start();
        setStep(s);
    };

    // ── GPS location ─────────────────────────────────────────
    const detectLocation = async () => {
        setLocating(true);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

        try {
            const {status} = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Location needed', 'Please allow location access in Settings.');
                return;
            }

            const pos = await Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Balanced,
            });

            const [result] = await Location.reverseGeocodeAsync({
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
            });

            if (result) {
                const city = result.city || result.subregion || result.region || '';
                const country = result.country || '';
                const label = [city, country].filter(Boolean).join(', ');
                if (label) {
                    setLocation(label);
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                } else {
                    Alert.alert('Could not resolve city', 'Try entering the location manually.');
                }
            }
        } catch (e: any) {
            Alert.alert('Location failed', 'Could not detect location. Try again or enter manually.');
        } finally {
            setLocating(false);
        }
    };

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
            // Full frame, no base64. We upload the file bytes as multipart so the
            // image can't be truncated by a JSON body limit.
            const photo = await cameraRef.current.takePictureAsync({quality: 1});
            closeCamera();
            setCapturing(false);
            if (photo) analyzeChip(photo.uri);
        } catch (e) {
            console.error('capture error:', e);
            setCapturing(false);
        }
    };

    // ── Analysis ─────────────────────────────────────────────
    function analyzeChip(uri: string) {
        const batchId = Date.now().toString();
        const placeholderId = `${batchId}-pending`;
        setChips(prev => [...prev, {
            id: placeholderId, uri, value: null, color: null,
            colorName: null, analyzing: true, error: null,
        }]);
        doAnalysis(batchId, placeholderId, uri);
    }

    async function doAnalysis(batchId: string, placeholderId: string, uri: string) {
        try {
            // Multipart upload — send the file bytes, not a base64 JSON string.
            // Do NOT set Content-Type manually; fetch adds the multipart boundary.
            const form = new FormData();
            form.append('image', {uri, name: 'chip.jpg', type: 'image/jpeg'} as any);

            const response = await fetch(`${API_BASE_URL}/api/chips/analysis/new`, {
                method: 'POST',
                body: form,
            });

            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();

            console.log(data)

            if (data.status === 'multiple') {
                setChips(prev => prev.filter(c => c.id !== placeholderId));   // no junk reference row
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                Alert.alert(
                    'One chip at a time',
                    'We detected more than one chip. Photograph a single chip so the reference stays clean.'
                );
                return;
            }

            if (data.status === 'none') {
                setChips(prev => prev.filter(c => c.id !== placeholderId));
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                Alert.alert(
                    'No chip detected',
                    'We couldn\'t find a chip in the photo. Fill the frame with a single chip and try again.'
                );
                return;
            }

            const chipList: Array<{ value: number | null; color: string | null; colorName: string | null }> =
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

    const removeChip = (id: string) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setChips(prev => prev.filter(c => c.id !== id));
    };

    const updateChipField = (id: string, field: Partial<ChipType>) => {
        setChips(prev => prev.map(c => c.id === id ? {...c, ...field} : c));
    };

    async function uploadChipPhoto(eventId: string, chipId: string, localUri: string): Promise<string | null> {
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
            const {data: {user}} = await supabase.auth.getUser();
            if (!user) throw new Error('Not authenticated');

            const [day, month, year] = date.split('/');
            const isoDate = `${year}-${month}-${day}`;

            const {data: event, error: eventError} = await supabase
                .from('events')
                .insert({
                    user_id: user.id,
                    name: eventName.trim(),
                    location: location.trim() || null,
                    date: isoDate,
                    currency,
                    buy_in: buyIn ? parseInt(buyIn, 10) : null,
                    starting_stack: startingStack ? parseInt(startingStack, 10) : null,
                })
                .select('id')
                .single();

            analytics.track('event_created', {
                event_name: eventName,
                buy_in: buyIn ? parseInt(buyIn, 10) : null,
                starting_stack: startingStack ? parseInt(startingStack, 10) : null,
                chip_count: chips.length,
            });

            if (eventError) throw eventError;

            const eventId = event.id;

            if (chips.length > 0) {
                const chipRows = await Promise.all(
                    chips.map(async chip => {
                        const photoUrl = await uploadChipPhoto(eventId, chip.id, chip.uri);
                        return {
                            event_id: eventId,
                            value: chip.value!,
                            color: chip.color,
                            color_name: chip.colorName,
                            photo_url: photoUrl,
                        };
                    })
                );

                const {error: chipsError} = await supabase.from('event_chips').insert(chipRows);
                if (chipsError) throw chipsError;
            }

            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            router.dismissAll();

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

                <Animated.View
                    pointerEvents="none"
                    style={[styles.flashOverlay, {opacity: flashAnim}]}
                />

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

    // ── Main screen ──────────────────────────────────────────
    return (
        <KeyboardAvoidingView
            style={{flex: 1}}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <View style={[styles.container, {paddingTop: insets.top}]}>

                <View style={styles.header}>
                    <Pressable style={styles.backBtn} onPress={() => step > 0 ? goToStep(step - 1) : router.back()}>
                        <IconSymbol name="chevron.left" size={18} color={TEXT}/>
                    </Pressable>
                    <Text style={styles.headerTitle}>New Event</Text>
                    <Text style={styles.stepCounter}>{step + 1}/{STEPS.length}</Text>
                </View>

                <View style={styles.progressTrack}>
                    <Animated.View style={[styles.progressFill, {
                        width: stepAnim.interpolate({
                            inputRange: [0, STEPS.length - 1],
                            outputRange: ['5%', '100%'],
                        }),
                    }]}/>
                </View>
                <Text style={styles.stepLabel}>
                    {STEPS[step]}{step === 1 ? ' · Optional' : ''}
                </Text>

                {/* ── STEP 0: Event Info ── */}
                {step === 0 && (
                    <ScrollView
                        contentContainerStyle={[styles.scrollContent, {paddingBottom: insets.bottom}]}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                        <Field label="EVENT NAME" placeholder="e.g. WSOP Main Event 2026" value={eventName}
                               onChangeText={setEventName} autoFocus/>

                        {/* Location field with GPS button */}
                        <View style={fieldStyles.wrapper}>
                            <Text style={fieldStyles.label}>LOCATION</Text>
                            <View style={[fieldStyles.input, fieldStyles.inputRow]}>
                                <TextInput
                                    style={[fieldStyles.text, {flex: 1}]}
                                    placeholder="e.g. Las Vegas, United States"
                                    placeholderTextColor={MUTED}
                                    value={location}
                                    onChangeText={setLocation}
                                />
                                <Pressable
                                    style={({pressed}) => [
                                        styles.gpsBtn,
                                        locating && styles.gpsBtnActive,
                                        pressed && !locating && {opacity: 0.7},
                                    ]}
                                    onPress={detectLocation}
                                    disabled={locating}
                                    hitSlop={8}
                                >
                                    {locating
                                        ? <ActivityIndicator size="small" color={ACCENT}/>
                                        : <IconSymbol name="location.fill" size={15} color={location ? ACCENT : TEXT_DIM}/>
                                    }
                                </Pressable>
                            </View>
                        </View>

                        <Field label="DATE" placeholder="DD/MM/YYYY" value={date} onChangeText={setDate}/>

                        <Text style={fieldStyles.label}>CURRENCY</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{marginBottom: 16}}>
                            <View style={{flexDirection: 'row', gap: 8}}>
                                {CURRENCIES.map(c => (
                                    <Pressable
                                        key={c}
                                        onPress={() => setCurrency(c)}
                                        style={{
                                            paddingHorizontal: 14, paddingVertical: 8,
                                            borderRadius: 20, borderWidth: 1,
                                            borderColor: currency === c ? ACCENT : BORDER,
                                            backgroundColor: currency === c ? ACCENT + '18' : SURFACE,
                                        }}
                                    >
                                        <Text style={{
                                            color: currency === c ? ACCENT : TEXT_DIM,
                                            fontWeight: '700', fontSize: 13,
                                        }}>
                                            {c}
                                        </Text>
                                    </Pressable>
                                ))}
                            </View>
                        </ScrollView>

                        {/* Buy-in + Starting Stack — side by side */}
                        <View style={styles.row}>
                            <View style={{flex: 1}}>
                                <Field label="BUY-IN" placeholder="10000" value={buyIn}
                                       onChangeText={setBuyIn} keyboardType="numeric"/>
                            </View>
                            <View style={{flex: 1}}>
                                <Field label="STARTING STACK" placeholder="50000" value={startingStack}
                                       onChangeText={setStartingStack} keyboardType="numeric"/>
                            </View>
                        </View>

                        <View style={styles.inlineFooter}>
                            <PrimaryButton
                                label="Continue"
                                onPress={() => goToStep(1)}
                                disabled={!canProceedStep0}
                            />
                        </View>
                    </ScrollView>
                )}

                {/* ── STEP 1: Chip Setup (Optional) ── */}
                {step === 1 && (
                    <ScrollView
                        contentContainerStyle={[styles.scrollContent, {paddingBottom: insets.bottom + 100}]}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        <Text style={styles.stepDescription}>
                            Photograph each chip denomination to detect value and color automatically.
                            You can skip this and add chips later from the event screen.
                        </Text>

                        {chips.map(chip => (
                            <View key={chip.id} style={styles.chipCard}>
                                <Image source={{uri: chip.uri}} style={styles.chipPhoto}/>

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
                                                <Text
                                                    style={[styles.manualBannerText, {color: chip.error === 'inconclusive' ? AMBER : RED}]}>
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
                                <Text style={styles.emptyChipsSubtext}>
                                    Optional — add chips now or skip and add them later
                                </Text>
                            </View>
                        )}
                    </ScrollView>
                )}

                {/* ── STEP 2: Review ── */}
                {step === 2 && (
                    <ScrollView
                        contentContainerStyle={[styles.scrollContent, {paddingBottom: insets.bottom + 100}]}
                        showsVerticalScrollIndicator={false}
                    >
                        <View style={styles.reviewCard}>
                            <ReviewRow label="Event" value={eventName}/>
                            {location ? <ReviewRow label="Location" value={location}/> : null}
                            <ReviewRow label="Date" value={date}/>
                            <ReviewRow label="Currency" value={currency}/>
                            {buyIn ? <ReviewRow label="Buy-in" value={`$${parseInt(buyIn).toLocaleString()}`}/> : null}
                            {startingStack ? <ReviewRow label="Starting Stack" value={parseInt(startingStack).toLocaleString()}/> : null}
                        </View>

                        <Text style={[styles.sectionLabel, {marginTop: 24}]}>
                            CHIP TYPES ({chips.length})
                        </Text>
                        {chips.length === 0 ? (
                            <View style={styles.emptyChipsReview}>
                                <IconSymbol name="circle.grid.3x3" size={24} color={MUTED}/>
                                <Text style={styles.emptyChipsReviewText}>
                                    No chips added — you can add them later from the event screen
                                </Text>
                            </View>
                        ) : (
                            <View style={styles.reviewChips}>
                                {chips.map(chip => (
                                    <View key={chip.id} style={styles.reviewChip}>
                                        <Image source={{uri: chip.uri}} style={styles.reviewChipPhoto}/>
                                        <View style={[styles.reviewChipColor, {backgroundColor: chip.color ?? '#888'}]}/>
                                        <Text style={styles.reviewChipValue}>{chip.value?.toLocaleString() ?? '?'}</Text>
                                        <Text style={styles.reviewChipName}>{chip.colorName ?? '—'}</Text>
                                    </View>
                                ))}
                            </View>
                        )}
                    </ScrollView>
                )}

                {/* ── Footer — steps 1 & 2 only (step 0 button is inline) ── */}
                {step > 0 && (
                    <View style={[styles.footer, {paddingBottom: insets.bottom + 12}]}>
                        {step < STEPS.length - 1 ? (
                            <PrimaryButton
                                label={chips.length === 0 ? 'Skip for Now' : 'Continue'}
                                onPress={() => goToStep(step + 1)}
                                disabled={!canProceedStep1}
                            />
                        ) : (
                            <PrimaryButton
                                label={saving ? 'Saving…' : 'Save Event'}
                                variant={"block"}
                                onPress={handleSave}
                                disabled={saving}
                            />
                        )}
                    </View>
                )}

            </View>
        </KeyboardAvoidingView>
    );
}

// ── Sub-components ───────────────────────────────────────────

function Field({label, placeholder, value, onChangeText, keyboardType = 'default', autoFocus = false}: {
    label: string; placeholder: string; value: string;
    onChangeText: (v: string) => void; keyboardType?: any; autoFocus?: boolean;
}) {
    const [focused, setFocused] = useState(false);
    return (
        <View style={fieldStyles.wrapper}>
            <Text style={fieldStyles.label}>{label}</Text>
            <View style={[fieldStyles.input, focused && fieldStyles.inputFocused]}>
                <TextInput
                    style={fieldStyles.text}
                    placeholder={placeholder}
                    placeholderTextColor={MUTED}
                    value={value}
                    onChangeText={onChangeText}
                    keyboardType={keyboardType}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    autoFocus={autoFocus}
                />
            </View>
        </View>
    );
}

function ReviewRow({label, value}: { label: string; value: string }) {
    return (
        <View style={reviewStyles.row}>
            <Text style={reviewStyles.label}>{label}</Text>
            <Text style={reviewStyles.value}>{value}</Text>
        </View>
    );
}

// ── Styles ───────────────────────────────────────────────────

const VFSIZE = 220;
const CORNER_SIZE = 24;
const CORNER_T = 3;

const fieldStyles = StyleSheet.create({
    wrapper: {marginBottom: 16},
    label: {color: MUTED, fontSize: 11, fontWeight: '700', letterSpacing: 1, marginBottom: 8},
    input: {
        backgroundColor: SURFACE, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 14, paddingVertical: 13,
    },
    inputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 0,
        paddingRight: 8,
    },
    inputFocused: {borderColor: ACCENT},
    text: {color: TEXT, fontSize: 15, paddingVertical: 13},
});

const reviewStyles = StyleSheet.create({
    row: {
        flexDirection: 'row', justifyContent: 'space-between',
        alignItems: 'center', paddingVertical: 13,
        borderBottomWidth: 1, borderBottomColor: BORDER,
    },
    label: {color: TEXT_DIM, fontSize: 14},
    value: {color: TEXT, fontSize: 14, fontWeight: '600'},
});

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
    stepCounter: {color: MUTED, fontSize: 13, fontWeight: '600'},
    progressTrack: {
        height: 3, backgroundColor: SURFACE,
        marginHorizontal: 20, borderRadius: 2, overflow: 'hidden',
    },
    progressFill: {height: '100%', backgroundColor: ACCENT, borderRadius: 2},
    stepLabel: {
        color: ACCENT, fontSize: 12, fontWeight: '700',
        letterSpacing: 1, marginHorizontal: 20, marginTop: 16, marginBottom: 4,
    },
    stepDescription: {color: TEXT_DIM, fontSize: 14, lineHeight: 20, marginBottom: 20},
    scrollContent: {paddingHorizontal: 20, paddingTop: 12},
    row: {flexDirection: 'row', gap: 12},
    sectionLabel: {color: MUTED, fontSize: 11, fontWeight: '700', letterSpacing: 1, marginBottom: 12},
    inlineFooter: {marginTop: 8, paddingBottom: 8},
    gpsBtn: {
        width: 34, height: 34, borderRadius: 10,
        justifyContent: 'center', alignItems: 'center',
        backgroundColor: SURFACE,
        borderWidth: 1, borderColor: BORDER,
        marginLeft: 6,
    },
    gpsBtnActive: {
        borderColor: ACCENT + '55',
        backgroundColor: ACCENT + '12',
    },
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
    emptyChipsReview: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        backgroundColor: SURFACE, borderRadius: 14,
        borderWidth: 1, borderColor: BORDER,
        paddingVertical: 16, paddingHorizontal: 16,
    },
    emptyChipsReviewText: {color: TEXT_DIM, fontSize: 13, flex: 1, lineHeight: 18},
    reviewCard: {
        backgroundColor: SURFACE, borderRadius: 14,
        borderWidth: 1, borderColor: BORDER,
        paddingHorizontal: 16, overflow: 'hidden',
    },
    reviewChips: {flexDirection: 'row', flexWrap: 'wrap', gap: 12},
    reviewChip: {
        alignItems: 'center', gap: 6,
        backgroundColor: SURFACE, borderRadius: 12,
        borderWidth: 1, borderColor: BORDER,
        padding: 12, width: 90,
    },
    reviewChipPhoto: {width: 52, height: 52, borderRadius: 26},
    reviewChipColor: {width: 12, height: 12, borderRadius: 6},
    reviewChipValue: {color: TEXT, fontSize: 13, fontWeight: '800'},
    reviewChipName: {color: TEXT_DIM, fontSize: 11},
    footer: {
        paddingHorizontal: 20, paddingTop: 12,
        borderTopWidth: 1, borderTopColor: BORDER, backgroundColor: BG,
    },
    ctaBtn: {
        backgroundColor: ACCENT, borderRadius: 14, paddingVertical: 16,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    },
    ctaBtnDisabled: {backgroundColor: SURFACE, borderWidth: 1, borderColor: BORDER},
    ctaBtnText: {color: '#000', fontWeight: '800', fontSize: 16},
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