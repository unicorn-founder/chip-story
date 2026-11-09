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
import { formatDate, t as i18n } from '@/lib/i18n';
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
    { key: 'tournament', get sub() { return i18n.events.addEvent.gameSubs.tournament; } },
    { key: 'cash', get sub() { return i18n.events.addEvent.gameSubs.cash; } },
    { key: 'home', get sub() { return i18n.events.addEvent.gameSubs.home; } },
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

/** "03/11/2026" → "Nov 3, 2026" in the app's language; anything unparseable is shown as typed. */
function readableDate(ddmmyyyy: string) {
    const iso = isoDate(ddmmyyyy);
    if (!iso) return ddmmyyyy;
    const [y, m, d] = iso.split('-').map(Number);
    return formatDate(new Date(y, m - 1, d), { month: 'short', day: 'numeric', year: 'numeric' });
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
    // Always typed day/month/year, whatever the language: isoDate() parses it back.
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
                Alert.alert(i18n.events.addEvent.locationNeeded, i18n.events.addEvent.locationNeededBody);
                return;
            }
            const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            const [place] = await Location.reverseGeocodeAsync({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
            const label = place ? [place.city || place.subregion || place.region, place.country].filter(Boolean).join(', ') : '';
            if (label) {
                setLocation(label);
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            } else {
                Alert.alert(i18n.events.addEvent.cityFailed, i18n.events.addEvent.cityFailedBody);
            }
        } catch {
            Alert.alert(i18n.events.addEvent.locationFailed, i18n.events.addEvent.locationFailedBody);
        } finally {
            setLocating(false);
        }
    }

    async function create() {
        if (demo) return; // screenshot builds never write
        const iso = isoDate(date);
        if (!iso) {
            Alert.alert(i18n.events.addEvent.checkDate, i18n.events.addEvent.checkDateBody);
            setStep(1);
            return;
        }
        setSaving(true);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) throw new Error(i18n.events.shared.notSignedIn);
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
                // The note is the user's own text once saved, so it is written in their language.
                await insertTypedSnapshot({ eventId: event.id, total: stackNum, notes: i18n.events.addEvent.startingStack });
            }

            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            if (playingNow) router.dismissTo({ pathname: '/', params: { eventId: event.id } });
            else router.replace({ pathname: '/event-detail', params: { id: event.id } });
        } catch (e) {
            console.error('create event error:', e);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert(i18n.events.shared.saveFailed, e instanceof Error ? e.message : i18n.common.somethingWentWrongRetry);
            setSaving(false);
        }
    }

    if (capture.cameraOpen) return <CaptureCamera capture={capture} />;

    const copy = i18n.events.addEvent;
    const heading = [
        { title: copy.whatPlaying, sub: copy.whatPlayingSub },
        { title: copy.detailsTitle[gameType], sub: null },
        { title: copy.chips, sub: i18n.events.shared.chipsIntro },
        { title: copy.looksRight, sub: null },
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
                    title={i18n.events.shared.newEvent}
                    subtitle={copy.step(step + 1, STEPS)}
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
                                    <SectionLabel label={copy.repeatRecent} />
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
                                label={copy.eventName}
                                value={name}
                                onChangeText={setName}
                                placeholder={gameType === 'cash' ? 'Kings 2/5' : gameType === 'home' ? copy.homeGamePlaceholder : 'EPC Super Main Event'}
                                autoFocus={!demo && !name}
                                autoCapitalize="words"
                            />
                            <FormField
                                label={copy.location}
                                value={location}
                                onChangeText={setLocation}
                                placeholder="King’s Resort, Rozvadov"
                                autoCapitalize="words"
                                action={{ icon: 'map-pin', label: copy.useMyLocation, onPress: () => void detectLocation(), busy: locating, active: !!location }}
                            />
                            <View style={s.row}>
                                <View style={s.cell}>
                                    <FormField label={copy.date} value={date} onChangeText={setDate} display={readableDate(date)} placeholder={copy.datePlaceholder} mono keyboardType="numbers-and-punctuation" />
                                </View>
                                <View style={s.cell}>
                                    <FieldButton label={copy.currency} value={currency} open={currencyOpen} onPress={() => setCurrencyOpen((v) => !v)} />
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
                                    <FormField label={copy.buyIn} value={buyIn} display={grouped(buyIn)} onChangeText={(v) => setBuyIn(v.replace(/\D/g, ''))} placeholder={formatNumber(1150)} mono keyboardType="number-pad" />
                                </View>
                                <View style={s.cell}>
                                    <FormField
                                        label={gameType === 'cash' ? copy.chipsBought : copy.startingStack}
                                        value={startingStack}
                                        display={grouped(startingStack)}
                                        onChangeText={(v) => setStartingStack(v.replace(/\D/g, ''))}
                                        placeholder={formatNumber(50000)}
                                        mono
                                        keyboardType="number-pad"
                                    />
                                </View>
                            </View>
                            {tournament ? (
                                <FormField
                                    label={copy.fieldSize}
                                    value={fieldSize}
                                    display={fieldSize ? copy.players(grouped(fieldSize)) : ''}
                                    onChangeText={(v) => setFieldSize(v.replace(/\D/g, ''))}
                                    placeholder={copy.players(formatNumber(1850))}
                                    mono
                                    keyboardType="number-pad"
                                    hint={copy.fieldHint}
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
                                    {buyIn ? <Tile value={money(parseInt(buyIn, 10), currency)} label={copy.buyIn} /> : null}
                                    {startingStack ? <Tile value={grouped(startingStack)} label={gameType === 'cash' ? copy.tileChips : copy.tileStack} /> : null}
                                    {tournament && fieldSize ? <Tile value={grouped(fieldSize)} label={copy.tileField} /> : null}
                                </View>
                                <View style={s.chipsLine}>
                                    {capture.chips.length > 0 ? (
                                        <>
                                            <ChipStackRow colors={capture.chips.map((x) => x.color)} size={22} />
                                            <Text style={[t.bodyS, { color: c.textSecondary }]}>{i18n.events.shared.chips(capture.chips.length)}</Text>
                                        </>
                                    ) : (
                                        <Text style={[t.bodyS, { color: c.textTertiary }]}>{copy.noChips}</Text>
                                    )}
                                </View>
                            </View>
                            <View style={s.toggle}>
                                <View style={{ flex: 1, gap: 3 }}>
                                    <Text style={t.labelL}>{copy.playingNow}</Text>
                                    <Text style={[t.bodyS, { color: c.textTertiary }]}>
                                        {startingStack ? copy.playingNowStack : copy.playingNowSub}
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
                        <Button label={i18n.common.continue} onPress={() => go(step + 1)} disabled={!canContinue} />
                    ) : (
                        <Button label={i18n.events.shared.createEvent} onPress={() => void create()} loading={saving} />
                    )}
                    {step === 2 && capture.chips.length === 0 ? (
                        <Button label={copy.skipChips} variant="ghost" onPress={() => go(3)} />
                    ) : null}
                    {step === 2 && !capture.ready ? (
                        <Text style={[t.bodyS, { color: c.textTertiary, textAlign: 'center' }]}>{copy.waitForReads}</Text>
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
