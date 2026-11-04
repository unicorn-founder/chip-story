// app/add-event.tsx
//
// New event wizard: event info → chip setup (optional) → review. Saving creates
// the event and its chip references, then dismisses back to the events list.
import React, {useState, useRef, useEffect} from 'react';
import {
    View, Text, TextInput, Pressable, ScrollView,
    StyleSheet, Animated, Image,
    KeyboardAvoidingView, Platform, ActivityIndicator,
    Alert, type KeyboardTypeOptions,
} from 'react-native';
import {useLocalSearchParams, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {CameraView, Camera} from 'expo-camera';
import * as Haptics from 'expo-haptics';
import {Accelerometer} from 'expo-sensors';
import * as Location from 'expo-location';
import {supabase} from '@/services/supabase';
import {API_BASE_URL} from '@/services/config';
import {analytics} from "@/services/mixpanel";
import {CURRENCIES, CURRENCY_SYMBOL, getOnboardingAnswers} from "@/services/onboarding";
import {SCREENSHOT_MODE} from '@/services/screenshot-mode';
import {DEMO_EVENTS} from '@/services/screenshot-fixtures';
import {color, font, radius, type} from '@/constants/design';
import {Button} from '@/components/cs/controls';
import {Icon, type IconName} from '@/components/cs/icon';
import {NavBar, Pill, SIDE, formatNumber} from '@/components/cs/layout';
import {GAME_LABEL, type GameType} from '@/services/events';
import {PokerChip} from '@/components/cs/art';
import {TextField} from '@/components/cs/text-field';
import {
    AddChipButton, ChipCard, ChipFaceCamera, ChipsEmptyState, FooterBar, formatChipValue, type ChipDraft,
} from '@/components/chip-reference';

const STEPS = ['Event info', 'Chip setup', 'Review'];

type ChipType = ChipDraft;

/**
 * The state keeps exactly what was typed and is saved with parseInt, as
 * before; at rest the field shows that parsed number grouped ("10,000").
 */
const grouped = (raw: string) => {
    const n = parseInt(raw, 10);
    return isNaN(n) ? raw : formatNumber(n);
};

/** "03/03/2026" → "Mar 3, 2026"; anything unparseable is shown as typed. */
function formatEventDate(ddmmyyyy: string) {
    const [day, month, year] = ddmmyyyy.split('/').map(Number);
    const d = new Date(year, month - 1, day);
    if (!day || !month || !year || isNaN(d.getTime())) return ddmmyyyy;
    return d.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
}

export default function AddEventScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const params = useLocalSearchParams<{ demo?: string; step?: string }>();
    // Screenshot builds: chipstory://add-event?demo=1[&step=2|3] opens prefilled.
    const demo = SCREENSHOT_MODE && params.demo === '1';

    const [step, setStep] = useState(
        demo ? Math.min(Math.max((parseInt(params.step ?? '1', 10) || 1) - 1, 0), STEPS.length - 1) : 0
    );

    // Step 0 — event info
    const [eventName, setEventName] = useState(demo ? 'WSOP Main Event 2026' : '');
    const [buyIn, setBuyIn] = useState(demo ? '10000' : '');
    const [startingStack, setStartingStack] = useState(demo ? '60000' : '');
    const [editingNumber, setEditingNumber] = useState<'buyIn' | 'stack' | null>(null);
    const [location, setLocation] = useState(demo ? 'Las Vegas, United States' : '');
    const [date, setDate] = useState(demo ? '03/03/2026' : new Date().toLocaleDateString('en-GB'));
    const [locating, setLocating] = useState(false);
    const dateRef = useRef<TextInput>(null);

    // Step 1 — chips
    const [chips, setChips] = useState<ChipType[]>(() => demo
        ? DEMO_EVENTS[1].event_chips.map(c => ({
            id: c.id, uri: c.photo_url ?? '', value: c.value, color: c.color,
            colorName: c.color_name, analyzing: false, error: null,
        }))
        : []);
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

    const [currency, setCurrency] = useState<string>('USD');
    const [gameType, setGameType] = useState<GameType>('tournament');
    const [fieldSize, setFieldSize] = useState('');

    // Pre-fill the currency the player picked during onboarding.
    useEffect(() => {
        if (demo) return;
        getOnboardingAnswers().then(a => {
            if (a?.currency) setCurrency(a.currency);
        });
    }, [demo]);

    const isAngleOk = true;

    const canProceedStep0 = eventName.trim().length > 0 && buyIn.trim().length > 0;
    const canProceedStep1 = chips.length === 0 || chips.every(c =>
        !c.analyzing &&
        c.value !== null &&
        (c.error === null || (c.colorName !== null && c.colorName.trim().length > 0))
    );

    const goToStep = (s: number) => {
        Haptics.selectionAsync();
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
        } catch {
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

            const chipList: { value: number | null; color: string | null; colorName: string | null }[] =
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
        if (demo) return; // screenshot builds never write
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
                    game_type: gameType,
                    field_size: gameType === 'tournament' && fieldSize ? parseInt(fieldSize, 10) : null,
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

    const symbol = (CURRENCY_SYMBOL as Record<string, string>)[currency] ?? '';

    // ── Main screen ──────────────────────────────────────────
    return (
        <KeyboardAvoidingView
            style={{flex: 1, backgroundColor: color.canvas}}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
            <View style={[styles.container, {paddingTop: insets.top}]}>
                <NavBar
                    title="New event"
                    subtitle={`Step ${step + 1} of ${STEPS.length}`}
                    onBack={() => step > 0 ? goToStep(step - 1) : router.back()}
                    right={null}
                />

                <View style={styles.progress}>
                    <View style={styles.segments}>
                        {STEPS.map((s, i) => (
                            <View key={s} style={[styles.segment, {backgroundColor: i <= step ? color.lime : color.borderStrong}]}/>
                        ))}
                    </View>
                    <Text style={type.displayM}>{STEPS[step]}</Text>
                </View>

                {/* ── STEP 0: Event Info ── */}
                {step === 0 && (
                    <ScrollView
                        contentContainerStyle={styles.form}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                        <View style={styles.fieldGroup}>
                            <Text style={[type.overline, {color: color.textTertiary}]}>What are you playing?</Text>
                            <View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap'}}>
                                {(Object.keys(GAME_LABEL) as GameType[]).map(g => (
                                    <Pill key={g} label={GAME_LABEL[g]} selected={gameType === g} onPress={() => setGameType(g)}/>
                                ))}
                            </View>
                        </View>

                        <TextField
                            label="Event name"
                            placeholder={gameType === 'cash' ? 'e.g. Kings 2/5' : gameType === 'home' ? 'e.g. Friday Home Game' : 'e.g. WSOP Main Event 2026'}
                            value={eventName}
                            onChangeText={setEventName}
                            autoFocus={!demo}
                        />

                        <AdornedField
                            label="Location"
                            placeholder="e.g. Las Vegas, United States"
                            value={location}
                            onChangeText={setLocation}
                            icon="map-pin"
                            iconActive={!!location}
                            busy={locating}
                            onIconPress={detectLocation}
                            iconLabel="Use my location"
                        />

                        <AdornedField
                            label="Date"
                            placeholder="DD/MM/YYYY"
                            value={date}
                            onChangeText={setDate}
                            mono
                            inputRef={dateRef}
                            icon="calendar"
                            onIconPress={() => dateRef.current?.focus()}
                            iconLabel="Edit date"
                        />

                        <View style={styles.fieldGroup}>
                            <Text style={[type.overline, {color: color.textTertiary}]}>Currency</Text>
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                style={styles.bleed}
                                contentContainerStyle={styles.currencies}
                            >
                                {CURRENCIES.map(c => (
                                    <Pill key={c} label={c} selected={currency === c} onPress={() => setCurrency(c)}/>
                                ))}
                            </ScrollView>
                        </View>

                        {/* Buy-in + Starting Stack — side by side */}
                        <View style={styles.row}>
                            <View style={{flex: 1}}>
                                <TextField
                                    label="Buy-in"
                                    placeholder="10,000"
                                    value={editingNumber === 'buyIn' ? buyIn : grouped(buyIn)}
                                    onChangeText={setBuyIn}
                                    onFocus={() => setEditingNumber('buyIn')}
                                    onBlur={() => setEditingNumber(null)}
                                    keyboardType="numeric"
                                    mono
                                />
                            </View>
                            <View style={{flex: 1}}>
                                <TextField
                                    label={gameType === 'cash' ? 'Chips bought' : 'Starting stack'}
                                    placeholder="50,000"
                                    value={editingNumber === 'stack' ? startingStack : grouped(startingStack)}
                                    onChangeText={setStartingStack}
                                    onFocus={() => setEditingNumber('stack')}
                                    onBlur={() => setEditingNumber(null)}
                                    keyboardType="numeric"
                                    mono
                                />
                            </View>
                        </View>
                        {gameType === 'tournament' ? (
                            <TextField
                                label="Field size (optional)"
                                placeholder="1,850"
                                value={fieldSize}
                                onChangeText={(v: string) => setFieldSize(v.replace(/\D/g, ''))}
                                keyboardType="numeric"
                                mono
                            />
                        ) : null}
                    </ScrollView>
                )}

                {/* ── STEP 1: Chip Setup (Optional) ── */}
                {step === 1 && (
                    <ScrollView
                        contentContainerStyle={styles.body}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        <Text style={[type.overline, {color: color.lime}]}>Optional</Text>
                        <Text style={[type.bodyM, {color: color.textSecondary}]}>
                            Photograph each chip denomination to detect value and colour automatically.
                            You can skip this and add chips later from the event screen.
                        </Text>

                        {chips.length === 0 ? (
                            <ChipsEmptyState
                                body="Optional — add chips now or skip and add them later"
                                onPhotograph={openCamera}
                            />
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
                )}

                {/* ── STEP 2: Review ── */}
                {step === 2 && (
                    <ScrollView
                        contentContainerStyle={[styles.body, {gap: 22}]}
                        showsVerticalScrollIndicator={false}
                    >
                        <View style={styles.summary}>
                            <ReviewRow label="Event" value={eventName} first/>
                            <ReviewRow label="Game" value={GAME_LABEL[gameType]}/>
                            {location ? <ReviewRow label="Location" value={location}/> : null}
                            <ReviewRow label="Date" value={formatEventDate(date)} mono/>
                            <ReviewRow label="Currency" value={currency}/>
                            {buyIn ? <ReviewRow label="Buy-in" value={`${symbol}${grouped(buyIn)}`} mono/> : null}
                            {startingStack ? <ReviewRow label="Starting stack" value={grouped(startingStack)} mono/> : null}
                        </View>

                        <View style={{gap: 12}}>
                            <Text style={[type.overline, {color: color.textTertiary}]}>
                                Chip types ({chips.length})
                            </Text>
                            {chips.length === 0 ? (
                                <View style={styles.noChips}>
                                    <PokerChip base={color.raised} spots={color.textTertiary} size={28}/>
                                    <Text style={[type.bodyS, {color: color.textSecondary, flex: 1}]}>
                                        No chips added — you can add them later from the event screen
                                    </Text>
                                </View>
                            ) : (
                                <View style={styles.reviewChips}>
                                    {chips.map(chip => (
                                        <View key={chip.id} style={styles.reviewChip}>
                                            {chip.uri
                                                ? <Image source={{uri: chip.uri}} style={styles.reviewChipPhoto}/>
                                                : <PokerChip base={chip.color ?? color.textTertiary} size={34}/>}
                                            <Text style={type.numS}>{chip.value != null ? formatChipValue(chip.value) : '?'}</Text>
                                            <Text style={[type.bodyS, {color: color.textTertiary}]} numberOfLines={1}>
                                                {chip.colorName ?? '—'}
                                            </Text>
                                        </View>
                                    ))}
                                </View>
                            )}
                        </View>
                    </ScrollView>
                )}

                <FooterBar hint={step === 1 && !canProceedStep1 ? 'Finish analysing and fill in missing values to continue' : null}>
                    {step === 0 ? (
                        <Button label="Continue" onPress={() => goToStep(1)} disabled={!canProceedStep0}/>
                    ) : step === 1 ? (
                        <Button
                            label={chips.length === 0 ? 'Skip for now' : 'Continue'}
                            onPress={() => goToStep(2)}
                            disabled={!canProceedStep1}
                        />
                    ) : (
                        <Button label="Save event" onPress={handleSave} loading={saving}/>
                    )}
                </FooterBar>
            </View>
        </KeyboardAvoidingView>
    );
}

// ── Sub-components ───────────────────────────────────────────

/** A field box with a square action on the right (GPS lookup, date). Same look as TextField. */
function AdornedField({
    label, placeholder, value, onChangeText, icon, onIconPress, iconLabel,
    iconActive = false, busy = false, mono = false, inputRef, keyboardType = 'default',
}: {
    label: string;
    placeholder: string;
    value: string;
    onChangeText: (v: string) => void;
    icon: IconName;
    onIconPress: () => void;
    iconLabel: string;
    iconActive?: boolean;
    busy?: boolean;
    mono?: boolean;
    inputRef?: React.Ref<TextInput>;
    keyboardType?: KeyboardTypeOptions;
}) {
    const [focused, setFocused] = useState(false);
    return (
        <View style={styles.fieldGroup}>
            <Text style={[type.overline, {color: color.textTertiary}]}>{label}</Text>
            <View style={[styles.adorned, focused && styles.adornedFocused]}>
                <TextInput
                    ref={inputRef}
                    style={[styles.adornedInput, {fontFamily: mono ? font.monoMedium : font.sans}]}
                    placeholder={placeholder}
                    placeholderTextColor={color.textTertiary}
                    selectionColor={color.lime}
                    value={value}
                    onChangeText={onChangeText}
                    keyboardType={keyboardType}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                />
                <Pressable
                    style={({pressed}) => [
                        styles.adornment,
                        {backgroundColor: iconActive || busy ? color.limeSoft : color.raised},
                        pressed && !busy && {opacity: 0.7},
                    ]}
                    onPress={onIconPress}
                    disabled={busy}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={iconLabel}
                >
                    {busy
                        ? <ActivityIndicator size="small" color={color.lime}/>
                        : <Icon name={icon} size={18} color={iconActive ? color.lime : color.textSecondary}/>}
                </Pressable>
            </View>
        </View>
    );
}

function ReviewRow({label, value, mono = false, first = false}: { label: string; value: string; mono?: boolean; first?: boolean }) {
    return (
        <View style={[styles.reviewRow, !first && styles.reviewRowDivider]}>
            <Text style={[type.bodyM, {color: color.textSecondary}]}>{label}</Text>
            <Text style={[mono ? type.numM : type.labelM, styles.reviewValue]} numberOfLines={1}>{value}</Text>
        </View>
    );
}

// ── Styles ───────────────────────────────────────────────────

const styles = StyleSheet.create({
    container: {flex: 1, backgroundColor: color.canvas},
    progress: {gap: 10, paddingHorizontal: SIDE, paddingBottom: 20},
    segments: {flexDirection: 'row', gap: 6},
    segment: {flex: 1, height: 4, borderRadius: 2},
    form: {gap: 18, paddingHorizontal: SIDE, paddingBottom: 24},
    body: {gap: 12, paddingHorizontal: SIDE, paddingBottom: 24},
    row: {flexDirection: 'row', gap: 12},
    fieldGroup: {gap: 8},
    bleed: {marginHorizontal: -SIDE},
    currencies: {flexDirection: 'row', gap: 6, paddingHorizontal: SIDE},
    adorned: {
        flexDirection: 'row', alignItems: 'center', gap: 10,
        height: 54, paddingLeft: 16, paddingRight: 8,
        backgroundColor: color.sunken, borderRadius: radius.md,
        borderWidth: 1, borderColor: color.borderStrong,
    },
    adornedFocused: {borderColor: color.lime, borderWidth: 1.5},
    adornedInput: {flex: 1, height: '100%', color: color.text, fontSize: 17},
    adornment: {
        width: 38, height: 38, borderRadius: radius.sm,
        alignItems: 'center', justifyContent: 'center',
    },
    summary: {
        paddingHorizontal: 18, paddingVertical: 6,
        backgroundColor: color.surface, borderRadius: 22,
        borderWidth: 1, borderColor: color.borderSubtle,
    },
    reviewRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, paddingVertical: 12},
    reviewRowDivider: {borderTopWidth: 1, borderTopColor: color.borderSubtle},
    reviewValue: {flexShrink: 1, textAlign: 'right'},
    noChips: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        padding: 16, backgroundColor: color.surface, borderRadius: 16,
        borderWidth: 1, borderColor: color.borderSubtle,
    },
    reviewChips: {flexDirection: 'row', flexWrap: 'wrap', columnGap: 6, rowGap: 8},
    reviewChip: {
        width: 64, alignItems: 'center', gap: 6, paddingTop: 12, paddingBottom: 10, paddingHorizontal: 4,
        backgroundColor: color.surface, borderRadius: 16,
        borderWidth: 1, borderColor: color.borderSubtle,
    },
    reviewChipPhoto: {width: 34, height: 34, borderRadius: 17},
});
