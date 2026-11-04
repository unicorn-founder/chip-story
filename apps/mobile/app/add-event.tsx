// app/add-event.tsx
//
// New event, v2 (Figma 58:691 game type, 58:771 details, 58:843 chips, 59:831
// review; light 63:3776, 63:3821, 63:3847, 63:3924). Game type first, or
// repeat a recent event; then the details; then the chips — reuse a set
// photographed for an earlier event or photograph them with the chip-face
// camera (59:781); then review. Create inserts the event (with game_type and
// field_size) and its event_chips. "I'm playing it now" also logs the
// starting stack and opens the event on Live; otherwise it opens its detail.

import React, { useEffect, useState } from 'react';
import {
    Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { supabase } from '@/services/supabase';
import { analytics } from '@/services/mixpanel';
import { CURRENCIES, getOnboardingAnswers } from '@/services/onboarding';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { DEMO_EVENTS } from '@/services/screenshot-fixtures';
import { GAME_LABEL, insertTypedSnapshot, money, type GameType } from '@/services/events';
import { radius, type Palette, type TypeScale } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button, OptionCard } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { ChipStackRow, NavBar, Pill, SectionLabel, formatNumber } from '@/components/cs/layout';
import { saveEventChips, useChipCapture, type ChipDraft } from '@/components/event/chip-capture';
import {
    REUSED_PREFIX, chipDraftsFromSet, chipSetsFrom, fetchPastEvents, type ChipSet, type PastEvent,
} from '@/components/event/chip-sets';
import { CaptureCamera, ChipsSetup } from '@/components/event/chips-setup';
import { FieldButton, FormField } from '@/components/event/form-field';
import { GAME_ICON } from '@/components/event/game';

export default function AddEventRoute() {
    return (
        <AppThemeProvider>
            <AddEvent />
        </AppThemeProvider>
    );
}

const STEPS = 4;

const GAMES: { key: GameType; sub: string }[] = [
    { key: 'tournament', sub: 'Buy-in, starting stack, field size, finish place' },
    { key: 'cash', sub: 'Buy-in and top-ups, profit per session' },
    { key: 'home', sub: 'Friends and small stakes — mostly for the story' },
];

/** Typed text stays as typed and is saved with parseInt; at rest it shows grouped ("10,000"). */
const grouped = (raw: string) => {
    const n = parseInt(raw, 10);
    return isNaN(n) ? raw : formatNumber(n);
};

/** "03/11/2026" → "2026-11-03", or null when it is not a real date. */
function isoDate(ddmmyyyy: string): string | null {
    const [day, month, year] = ddmmyyyy.split('/').map(Number);
    const d = new Date(year, month - 1, day);
    if (!day || !month || !year || isNaN(d.getTime()) || d.getDate() !== day) return null;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "03/11/2026" → "Nov 3, 2026"; anything unparseable is shown as typed. */
function readableDate(ddmmyyyy: string) {
    const iso = isoDate(ddmmyyyy);
    if (!iso) return ddmmyyyy;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function demoChips(): ChipDraft[] {
    return DEMO_EVENTS[1].event_chips.map((c) => ({
        id: c.id, uri: c.photo_url ?? '', value: c.value, color: c.color,
        colorName: c.color_name, analyzing: false, error: null,
    }));
}

function AddEvent() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const params = useLocalSearchParams<{ demo?: string; step?: string }>();
    // Screenshot builds: chipstory://add-event?demo=1[&step=2|3|4] opens prefilled.
    const demo = SCREENSHOT_MODE && params.demo === '1';

    const [step, setStep] = useState(demo ? Math.min(Math.max((parseInt(params.step ?? '1', 10) || 1) - 1, 0), STEPS - 1) : 0);
    const [gameType, setGameType] = useState<GameType>('tournament');
    const [name, setName] = useState(demo ? 'WSOP Main Event 2026' : '');
    const [location, setLocation] = useState(demo ? 'Las Vegas, United States' : '');
    const [date, setDate] = useState(demo ? '03/03/2026' : new Date().toLocaleDateString('en-GB'));
    const [currency, setCurrency] = useState('USD');
    const [currencyOpen, setCurrencyOpen] = useState(false);
    const [buyIn, setBuyIn] = useState(demo ? '10000' : '');
    const [startingStack, setStartingStack] = useState(demo ? '60000' : '');
    const [fieldSize, setFieldSize] = useState('');
    const [locating, setLocating] = useState(false);
    const [playingNow, setPlayingNow] = useState(true);
    const [saving, setSaving] = useState(false);
    const [past, setPast] = useState<PastEvent[]>([]);
    const [appliedSet, setAppliedSet] = useState<string | null>(null);
    const capture = useChipCapture({ initial: demo ? demoChips() : [] });

    useEffect(() => {
        if (demo) return;
        // Pre-fill the currency picked during onboarding.
        getOnboardingAnswers().then((a) => { if (a?.currency) setCurrency(a.currency); }).catch(() => {});
        fetchPastEvents().then(setPast).catch(() => {});
    }, [demo]);

    const sets = chipSetsFrom(past, location);
    const recent = past.filter((e, i) => past.findIndex((x) => x.name === e.name) === i).slice(0, 3);
    const tournament = gameType === 'tournament';

    const go = (next: number) => {
        void Haptics.selectionAsync();
        setStep(next);
    };

    function applySet(set: ChipSet) {
        void Haptics.selectionAsync();
        capture.setChips((prev) => [...prev.filter((x) => !x.id.startsWith(REUSED_PREFIX)), ...chipDraftsFromSet(set)]);
        setAppliedSet(set.key);
    }

    /** "Or repeat a recent one": same game, place, stakes and chips; today's date. */
    function repeat(e: PastEvent) {
        setGameType(e.game_type);
        setName(e.name);
        setLocation(e.location ?? '');
        setCurrency(e.currency);
        setBuyIn(e.buy_in != null ? String(e.buy_in) : '');
        setStartingStack(e.starting_stack != null ? String(e.starting_stack) : '');
        setFieldSize(e.field_size ? String(e.field_size) : '');
        const set = chipSetsFrom(past).find((x) => x.eventIds.includes(e.id));
        if (set) applySet(set);
        go(1);
    }

    async function detectLocation() {
        setLocating(true);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        try {
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Location needed', 'Please allow location access in Settings.');
                return;
            }
            const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            const [place] = await Location.reverseGeocodeAsync({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
            const label = place ? [place.city || place.subregion || place.region, place.country].filter(Boolean).join(', ') : '';
            if (label) {
                setLocation(label);
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            } else {
                Alert.alert('Could not resolve city', 'Try entering the location manually.');
            }
        } catch {
            Alert.alert('Location failed', 'Could not detect location. Try again or enter manually.');
        } finally {
            setLocating(false);
        }
    }

    async function create() {
        if (demo) return; // screenshot builds never write
        const iso = isoDate(date);
        if (!iso) {
            Alert.alert('Check the date', 'Use day/month/year, e.g. 03/11/2026.');
            setStep(1);
            return;
        }
        setSaving(true);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) throw new Error('Not authenticated');
            const buyInNum = buyIn ? parseInt(buyIn, 10) : null;
            const stackNum = startingStack ? parseInt(startingStack, 10) : null;

            const { data: event, error } = await supabase
                .from('events')
                .insert({
                    user_id: user.id,
                    name: name.trim(),
                    location: location.trim() || null,
                    date: iso,
                    currency,
                    buy_in: buyInNum,
                    starting_stack: stackNum,
                    game_type: gameType,
                    field_size: tournament && fieldSize ? parseInt(fieldSize, 10) : null,
                })
                .select('id')
                .single();

            analytics.track('event_created', {
                event_name: name,
                buy_in: buyInNum,
                starting_stack: stackNum,
                chip_count: capture.chips.length,
                game_type: gameType,
                reused_chip_set: appliedSet !== null,
            });
            if (error) throw error;

            await saveEventChips(event.id, capture.chips);
            if (playingNow && stackNum) {
                await insertTypedSnapshot({ eventId: event.id, total: stackNum, notes: 'Starting stack' });
            }

            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            if (playingNow) router.dismissTo({ pathname: '/', params: { eventId: event.id } });
            else router.replace({ pathname: '/event-detail', params: { id: event.id } });
        } catch (e) {
            console.error('create event error:', e);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert('Save failed', e instanceof Error ? e.message : 'Something went wrong. Please try again.');
            setSaving(false);
        }
    }

    if (capture.cameraOpen) return <CaptureCamera capture={capture} />;

    const heading = [
        { title: 'What are you playing?', sub: 'Sets the fields you need and how results are counted.' },
        { title: `${GAME_LABEL[gameType]} details`, sub: null },
        { title: 'Chips', sub: 'Photograph each denomination once, so scans can read values. Same casino as before? Reuse your set.' },
        { title: 'Looks right?', sub: null },
    ][step];

    const canContinue = [
        true,
        name.trim().length > 0 && buyIn.trim().length > 0,
        capture.ready,
        true,
    ][step];

    return (
        <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[s.fill, { paddingTop: insets.top }]}>
                <NavBar
                    title="New event"
                    subtitle={`Step ${step + 1} of ${STEPS}`}
                    onBack={() => (step > 0 ? go(step - 1) : router.back())}
                    backIcon={step > 0 ? 'chevron-left' : 'close'}
                    right={null}
                />
                <View style={s.segments}>
                    {Array.from({ length: STEPS }, (_, i) => (
                        <View key={i} style={[s.segment, { backgroundColor: i <= step ? c.accent : c.borderStrong }]} />
                    ))}
                </View>

                <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                    <View style={{ gap: 6 }}>
                        <Text style={t.displayM}>{heading.title}</Text>
                        {heading.sub ? <Text style={[t.bodyS, { color: c.textSecondary }]}>{heading.sub}</Text> : null}
                    </View>

                    {step === 0 ? (
                        <>
                            {GAMES.map((g) => (
                                <OptionCard
                                    key={g.key}
                                    kind="radio"
                                    icon={GAME_ICON[g.key]}
                                    title={GAME_LABEL[g.key]}
                                    subtitle={g.sub}
                                    selected={gameType === g.key}
                                    onPress={() => setGameType(g.key)}
                                />
                            ))}
                            {recent.length > 0 ? (
                                <View style={{ gap: 10, marginTop: 8 }}>
                                    <SectionLabel label="Or repeat a recent one" />
                                    <View style={s.wrap}>
                                        {recent.map((e) => <Pill key={e.id} label={e.name} onPress={() => repeat(e)} />)}
                                    </View>
                                </View>
                            ) : null}
                        </>
                    ) : null}

                    {step === 1 ? (
                        <>
                            <FormField
                                label="Event name"
                                value={name}
                                onChangeText={setName}
                                placeholder={gameType === 'cash' ? 'Kings 2/5' : gameType === 'home' ? 'Friday Home Game' : 'EPC Super Main Event'}
                                autoFocus={!demo && !name}
                                autoCapitalize="words"
                            />
                            <FormField
                                label="Location"
                                value={location}
                                onChangeText={setLocation}
                                placeholder="King's Resort, Rozvadov"
                                autoCapitalize="words"
                                action={{ icon: 'map-pin', label: 'Use my location', onPress: () => void detectLocation(), busy: locating, active: !!location }}
                            />
                            <View style={s.row}>
                                <View style={s.cell}>
                                    <FormField label="Date" value={date} onChangeText={setDate} display={readableDate(date)} placeholder="DD/MM/YYYY" mono keyboardType="numbers-and-punctuation" />
                                </View>
                                <View style={s.cell}>
                                    <FieldButton label="Currency" value={currency} open={currencyOpen} onPress={() => setCurrencyOpen((v) => !v)} />
                                </View>
                            </View>
                            {currencyOpen ? (
                                <View style={s.wrap}>
                                    {CURRENCIES.map((x) => (
                                        <Pill key={x} label={x} selected={currency === x} onPress={() => { setCurrency(x); setCurrencyOpen(false); }} />
                                    ))}
                                </View>
                            ) : null}
                            <View style={s.row}>
                                <View style={s.cell}>
                                    <FormField label="Buy-in" value={buyIn} display={grouped(buyIn)} onChangeText={(v) => setBuyIn(v.replace(/\D/g, ''))} placeholder="1,150" mono keyboardType="number-pad" />
                                </View>
                                <View style={s.cell}>
                                    <FormField
                                        label={gameType === 'cash' ? 'Chips bought' : 'Starting stack'}
                                        value={startingStack}
                                        display={grouped(startingStack)}
                                        onChangeText={(v) => setStartingStack(v.replace(/\D/g, ''))}
                                        placeholder="50,000"
                                        mono
                                        keyboardType="number-pad"
                                    />
                                </View>
                            </View>
                            {tournament ? (
                                <FormField
                                    label="Field size (optional)"
                                    value={fieldSize}
                                    display={fieldSize ? `${grouped(fieldSize)} players` : ''}
                                    onChangeText={(v) => setFieldSize(v.replace(/\D/g, ''))}
                                    placeholder="1,850 players"
                                    mono
                                    keyboardType="number-pad"
                                    hint="Lets the app show average stack and your rank"
                                />
                            ) : null}
                        </>
                    ) : null}

                    {step === 2 ? <ChipsSetup capture={capture} sets={sets} appliedSet={appliedSet} onUseSet={applySet} /> : null}

                    {step === 3 ? (
                        <>
                            <View style={s.review}>
                                <Badge label={GAME_LABEL[gameType]} tone="neutral" />
                                <Text style={t.titleL}>{name.trim()}</Text>
                                {location.trim() ? <InfoLine icon="map-pin" text={location.trim()} /> : null}
                                <InfoLine icon="calendar" text={readableDate(date)} />
                                <View style={s.tiles}>
                                    {buyIn ? <Tile value={money(parseInt(buyIn, 10), currency)} label="Buy-in" /> : null}
                                    {startingStack ? <Tile value={grouped(startingStack)} label={gameType === 'cash' ? 'Chips' : 'Stack'} /> : null}
                                    {tournament && fieldSize ? <Tile value={grouped(fieldSize)} label="Field" /> : null}
                                </View>
                                <View style={s.chipsLine}>
                                    {capture.chips.length > 0 ? (
                                        <>
                                            <ChipStackRow colors={capture.chips.map((x) => x.color)} size={22} />
                                            <Text style={[t.bodyS, { color: c.textSecondary }]}>
                                                {capture.chips.length} chip{capture.chips.length === 1 ? '' : 's'}
                                            </Text>
                                        </>
                                    ) : (
                                        <Text style={[t.bodyS, { color: c.textTertiary }]}>No chips yet — add them from the event later</Text>
                                    )}
                                </View>
                            </View>
                            <View style={s.toggle}>
                                <View style={{ flex: 1, gap: 3 }}>
                                    <Text style={t.labelL}>I&apos;m playing it now</Text>
                                    <Text style={[t.bodyS, { color: c.textTertiary }]}>
                                        {startingStack ? 'Opens it on Live and adds the starting stack' : 'Opens it on Live'}
                                    </Text>
                                </View>
                                <Switch
                                    value={playingNow}
                                    onValueChange={setPlayingNow}
                                    trackColor={{ true: c.accent, false: c.borderStrong }}
                                    thumbColor={playingNow ? c.onAccent : c.surface}
                                    ios_backgroundColor={c.borderStrong}
                                />
                            </View>
                        </>
                    ) : null}
                </ScrollView>

                <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                    {step < STEPS - 1 ? (
                        <Button label="Continue" onPress={() => go(step + 1)} disabled={!canContinue} />
                    ) : (
                        <Button label="Create event" onPress={() => void create()} loading={saving} />
                    )}
                    {step === 2 && capture.chips.length === 0 ? (
                        <Button label="Skip — add chips later" variant="ghost" onPress={() => go(3)} />
                    ) : null}
                    {step === 2 && !capture.ready ? (
                        <Text style={[t.bodyS, { color: c.textTertiary, textAlign: 'center' }]}>Wait for the reads and fill in any missing values to continue</Text>
                    ) : null}
                </View>
            </View>
        </KeyboardAvoidingView>
    );
}

function InfoLine({ icon, text }: { icon: IconName; text: string }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name={icon} size={16} color={c.textTertiary} />
            <Text style={[t.bodyM, { color: c.textSecondary, flex: 1 }]} numberOfLines={1}>{text}</Text>
        </View>
    );
}

function Tile({ value, label }: { value: string; label: string }) {
    const { c, t } = useTheme();
    return (
        <View style={{ flex: 1, gap: 2, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: c.raised }}>
            <Text style={t.numM} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
            <Text style={[t.overline, { color: c.textTertiary }]} numberOfLines={1}>{label}</Text>
        </View>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    fill: { flex: 1, backgroundColor: c.canvas },
    segments: { flexDirection: 'row', gap: 6, paddingHorizontal: 24, paddingTop: 6, paddingBottom: 18 },
    segment: { flex: 1, height: 4, borderRadius: 2 },
    body: { gap: 14, paddingHorizontal: 24, paddingBottom: 24 },
    row: { flexDirection: 'row', gap: 10 },
    cell: { flex: 1 },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    review: {
        gap: 12, padding: 18, borderRadius: radius.xl,
        backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    tiles: { flexDirection: 'row', gap: 8, marginTop: 4 },
    chipsLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    toggle: {
        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: radius.lg,
        backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    footer: { gap: 6, paddingTop: 12, paddingHorizontal: 24, backgroundColor: c.canvas },
});
