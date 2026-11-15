// app/onboarding.tsx
//
// First run for a signed-out user. The root layout routes here whenever there
// is no session and no subscription; this screen hands over itself, to the
// paywall at the end of the flow (sign-up on TestFlight, which skips it) or to
// sign-in (returning players, from Welcome).
//
// The flow is Figma "Onboarding v4 — Poker Creator AI", the TestFlight beta cut:
//   welcome · the problem · what stops you posting (+ an insight built from the
//   answer) · what you can make · we read cards and chips · the tournament
//   builds itself · what you play · your handle · is this you? · notifications.
// It informs before it asks, and only asks what the app uses: the blockers pick
// the insight copy, the games pre-fill New event, and the handle and photo
// become the creator profile every reel is signed with (lib/hand/creator.ts).
// The photo comes from unavatar.io or the picker (services/profile-photo.ts);
// its two main colours become the brand colours. The currency is taken from the
// phone's region instead of asked.

import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { font, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button, OptionCard } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { StepCopy, StepShell } from '@/components/onboarding/step-shell';
import {
    ConfirmVisual, FormatsGrid, InsightVisual, LockScreenVisual, ProblemMoments, ReadVisual, TimelineVisual, WelcomeHero,
    type ConfirmState,
} from '@/components/onboarding/visuals';
import {
    DEFAULT_ANSWERS, markFreshFromOnboarding, regionCurrency, saveOnboardingAnswers,
    type Blocker, type GameType, type OnboardingAnswers,
} from '@/services/onboarding';
import { lookUpPhoto, pickPhoto, PLATFORM_NAME, type Platform, type ProfilePhoto } from '@/services/profile-photo';
import { cleanHandle, newCreator, setCreator } from '@/lib/hand/creator';
import { colorsName } from '@/lib/photo-colors';
import { requestReminderPermission } from '@/services/trial';
import { analytics } from '@/services/mixpanel';
import { paywallSkipped, purchasesAvailable } from '@/services/purchases';
import { t as i18n } from '@/lib/i18n';

const copy = i18n.account.onboarding;

const STEPS = [
    'welcome', 'problem', 'q-blockers', 'insight',
    'formats', 'read', 'timeline',
    'q-games', 'handle', 'confirm', 'notifications',
] as const;
type StepId = (typeof STEPS)[number];

const LAST = STEPS.length - 1;
const at = (id: StepId) => STEPS.indexOf(id);

// Shown when a screenshot build opens a step by deep link (services/screenshot-mode.ts).
const SAMPLE_ANSWERS: OnboardingAnswers = { blockers: ['editing', 'details'], games: ['tournaments', 'home'], platform: 'instagram', handle: 'riverrat', currency: 'USD' };

function insightBody(blockers: Blocker[]): string {
    return copy.insight.body(blockers.map((b) => copy.insight.said[b]));
}

type Lookup = { state: ConfirmState; photo: ProfilePhoto | null };

export default function OnboardingRoute() {
    return (
        <AppThemeProvider>
            <OnboardingScreen />
        </AppThemeProvider>
    );
}

function OnboardingScreen() {
    const router = useRouter();
    const { c } = useTheme();
    const styles = useStyles(makeStyles);
    const { width } = useWindowDimensions();
    const params = useLocalSearchParams<{ step?: string }>();
    const linkedStep = SCREENSHOT_MODE ? STEPS.indexOf(params.step as StepId) : -1;
    const [step, setStep] = useState(Math.max(0, linkedStep));
    const [answers, setAnswers] = useState<OnboardingAnswers>(
        linkedStep >= 0 ? SAMPLE_ANSWERS : { ...DEFAULT_ANSWERS, platform: 'instagram', currency: regionCurrency() },
    );
    const [lookup, setLookup] = useState<Lookup>({ state: linkedStep >= 0 ? 'missing' : 'loading', photo: null });
    const [busy, setBusy] = useState(false);
    const lookupId = useRef(0);
    const direction = useRef<1 | -1>(1);

    const id: StepId = STEPS[step];
    const stageW = width - 48;
    const handle = cleanHandle(answers.handle);
    const platform = answers.platform ?? 'instagram';

    useEffect(() => {
        void analytics.track('onboarding_step_viewed', { step: id, index: step });
    }, [step, id]);

    function go(to: number) {
        direction.current = to >= step ? 1 : -1;
        setStep(Math.max(0, Math.min(LAST, to)));
    }

    // "I don't post yet" skips the confirm step, so back from notifications returns to the handle.
    const back = () => go(id === 'notifications' && !answers.platform ? at('handle') : step - 1);
    const next = () => go(step + 1);

    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (step === 0) return false;
            back();
            return true;
        });
        return () => sub.remove();
    });

    const skip = () => {
        void analytics.track('onboarding_skipped', { from: id });
        go(at('q-games'));
    };

    function toggle<T>(list: T[], x: T): T[] {
        return list.includes(x) ? list.filter((y) => y !== x) : [...list, x];
    }

    async function findProfile() {
        const request = ++lookupId.current;
        setLookup({ state: 'loading', photo: null });
        go(at('confirm'));
        const photo = await lookUpPhoto(platform, handle);
        if (request !== lookupId.current) return;
        void analytics.track('onboarding_profile_lookup', { platform, found: !!photo, colors: !!photo?.colors });
        setLookup({ state: photo ? 'found' : 'missing', photo });
    }

    async function choosePhoto() {
        setBusy(true);
        try {
            const photo = await pickPhoto();
            if (photo) {
                lookupId.current++;
                setLookup({ state: 'found', photo });
            }
        } catch (e) {
            console.warn('[onboarding] Could not use the picked photo:', e);
        } finally {
            setBusy(false);
        }
    }

    function confirmProfile(photo: ProfilePhoto | null) {
        setCreator({
            ...newCreator(),
            handle,
            avatar: photo?.avatar ?? null,
            primary: photo?.colors?.primary ?? null,
            secondary: photo?.colors?.secondary ?? null,
        });
        void analytics.track('onboarding_profile_confirmed', { platform, photo: photo?.source ?? 'none', colors: !!photo?.colors });
        next();
    }

    function noHandle() {
        lookupId.current++;
        setAnswers((a) => ({ ...a, platform: null, handle: '' }));
        go(at('notifications'));
    }

    async function allowNotifications() {
        const granted = await requestReminderPermission();
        void analytics.track('onboarding_notifications', { granted });
        finish();
    }

    function finish() {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        void saveOnboardingAnswers(answers);
        void analytics.track('onboarding_completed', { blockers: answers.blockers, games: answers.games, platform: answers.platform, has_handle: !!answers.handle });
        markFreshFromOnboarding();
        // Without a RevenueCat key (development) there is no paywall to show,
        // and TestFlight builds skip it while services/purchases.ts says so.
        router.push(purchasesAvailable && !paywallSkipped ? '/paywall' : { pathname: '/login', params: { mode: 'signup' } });
    }

    const shell = {
        progress: step / LAST,
        onBack: back,
        onSkip: step >= at('q-blockers') && step < at('q-games') ? skip : undefined,
        stepKey: id,
        direction: direction.current,
    };
    const stage = (children: React.ReactNode) => <View style={styles.stage}>{children}</View>;

    let content: React.ReactNode;
    switch (id) {
        case 'welcome':
            return <Welcome width={stageW} onStart={next} onSignIn={() => router.push({ pathname: '/login', params: { mode: 'signin' } })} />;

        case 'problem':
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next}>
                    <StepCopy overline={copy.problem.overline} overlineColor={c.amber} title={copy.problem.title} body={copy.problem.body} />
                    {stage(<ProblemMoments />)}
                </StepShell>
            );
            break;

        case 'q-blockers': {
            const pick = (b: Blocker) => setAnswers((a) => ({ ...a, blockers: toggle(a.blockers, b) }));
            const options: [Blocker, IconName][] = [['editing', 'clock'], ['details', 'spade'], ['ideas', 'sparkles'], ['busy', 'zap']];
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next} ctaDisabled={answers.blockers.length === 0}>
                    <StepCopy overline={copy.blockers.overline} title={copy.blockers.title} body={copy.blockers.body} />
                    <View style={styles.options}>
                        {options.map(([b, icon]) => (
                            <OptionCard key={b} icon={icon} title={copy.blockers[b].title} subtitle={copy.blockers[b].subtitle} selected={answers.blockers.includes(b)} onPress={() => pick(b)} />
                        ))}
                    </View>
                </StepShell>
            );
            break;
        }

        case 'insight':
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next}>
                    <StepCopy overline={copy.insight.overline} title={copy.insight.title} body={insightBody(answers.blockers)} />
                    {stage(<InsightVisual blockers={answers.blockers} />)}
                </StepShell>
            );
            break;

        case 'formats':
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next}>
                    <StepCopy overline={copy.formats.overline} title={copy.formats.title} body={copy.formats.body} />
                    {stage(<FormatsGrid width={stageW} />)}
                </StepShell>
            );
            break;

        case 'read':
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next}>
                    <StepCopy overline={copy.read.overline} title={copy.read.title} body={copy.read.body} />
                    {stage(<ReadVisual />)}
                </StepShell>
            );
            break;

        case 'timeline':
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next}>
                    <StepCopy overline={copy.timeline.overline} title={copy.timeline.title} body={copy.timeline.body} />
                    {stage(<TimelineVisual />)}
                </StepShell>
            );
            break;

        case 'q-games': {
            const pick = (g: GameType) => setAnswers((a) => ({ ...a, games: toggle(a.games, g) }));
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next} ctaDisabled={answers.games.length === 0}>
                    <StepCopy overline={copy.games.overline} title={copy.games.title} body={copy.games.body} />
                    <View style={styles.options}>
                        <OptionCard icon="trophy" title={copy.games.tournaments.title} subtitle={copy.games.tournaments.subtitle} selected={answers.games.includes('tournaments')} onPress={() => pick('tournaments')} />
                        <OptionCard icon="spade" title={copy.games.cash.title} subtitle={copy.games.cash.subtitle} selected={answers.games.includes('cash')} onPress={() => pick('cash')} />
                        <OptionCard icon="users" title={copy.games.home.title} subtitle={copy.games.home.subtitle} selected={answers.games.includes('home')} onPress={() => pick('home')} />
                    </View>
                </StepShell>
            );
            break;
        }

        case 'handle':
            content = (
                <StepShell
                    {...shell}
                    cta={i18n.common.continue} onNext={() => void findProfile()} ctaDisabled={!handle}
                    secondary={{ label: copy.handle.noHandle, onPress: noHandle }}
                >
                    <StepCopy overline={copy.handle.overline} title={copy.handle.title} body={copy.handle.body} />
                    <HandleForm
                        platform={platform}
                        handle={answers.handle}
                        onPlatform={(p) => setAnswers((a) => ({ ...a, platform: p }))}
                        onHandle={(h) => setAnswers((a) => ({ ...a, handle: h }))}
                        onSubmit={() => { if (handle) void findProfile(); }}
                    />
                </StepShell>
            );
            break;

        case 'confirm': {
            const { state, photo } = lookup;
            const colors = photo?.colors ? { ...photo.colors, name: colorsName(photo.colors) } : null;
            const found = state === 'found';
            content = (
                <StepShell
                    {...shell}
                    cta={state === 'missing' ? copy.confirm.pickPhoto : copy.confirm.yes}
                    ctaDisabled={state === 'loading'}
                    ctaLoading={busy}
                    onNext={() => (found ? confirmProfile(photo) : void choosePhoto())}
                    secondary={state === 'loading' ? undefined : found
                        ? { label: copy.confirm.changePhoto, onPress: () => void choosePhoto(), disabled: busy }
                        : { label: copy.confirm.useDefault, onPress: () => confirmProfile(null) }}
                >
                    {found || state === 'loading' ? (
                        <StepCopy overline={copy.confirm.foundOverline} title={copy.confirm.foundTitle} body={copy.confirm.foundBody} />
                    ) : (
                        <StepCopy overline={copy.confirm.missingOverline} title={copy.confirm.missingTitle} body={copy.confirm.missingBody(PLATFORM_NAME[platform])} />
                    )}
                    {stage(<ConfirmVisual state={state} handle={handle} platformName={PLATFORM_NAME[platform]} avatar={photo?.avatar ?? null} colors={colors} />)}
                </StepShell>
            );
            break;
        }

        case 'notifications':
            content = (
                <StepShell {...shell} cta={copy.notifications.cta} onNext={() => void allowNotifications()} secondary={{ label: i18n.common.notNow, onPress: finish }}>
                    <StepCopy overline={copy.notifications.overline} title={copy.notifications.title} body={copy.notifications.body} />
                    {stage(<LockScreenVisual width={stageW} />)}
                </StepShell>
            );
            break;
    }

    return <View style={{ flex: 1, backgroundColor: c.canvas }}>{content}</View>;
}

function HandleForm({ platform, handle, onPlatform, onHandle, onSubmit }: {
    platform: Platform;
    handle: string;
    onPlatform: (p: Platform) => void;
    onHandle: (h: string) => void;
    onSubmit: () => void;
}) {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    const [focused, setFocused] = useState(false);
    const platforms: [Platform, IconName][] = [['instagram', 'instagram'], ['tiktok', 'music'], ['youtube', 'film']];
    return (
        <View style={[styles.stage, { gap: 16 }]}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
                {platforms.map(([p, icon]) => {
                    const on = p === platform;
                    return (
                        <Pressable
                            key={p}
                            onPress={() => { void Haptics.selectionAsync(); onPlatform(p); }}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: on }}
                            style={[styles.platform, on && styles.platformOn]}
                        >
                            <Icon name={icon} size={22} color={on ? c.accentInk : c.textSecondary} />
                            <Text style={[t.labelS, { fontFamily: font.sansSemiBold, color: on ? c.accentInk : c.textSecondary }]}>{PLATFORM_NAME[p]}</Text>
                        </Pressable>
                    );
                })}
            </View>
            <View style={{ gap: 8 }}>
                <Text style={[t.overline, { color: c.textTertiary }]}>{copy.handle.label(PLATFORM_NAME[platform])}</Text>
                <View style={[styles.field, focused && { borderColor: c.accent, borderWidth: 1.5 }]}>
                    <Text style={[t.labelL, { fontFamily: font.sansMedium, color: c.textTertiary }]}>@</Text>
                    <TextInput
                        value={handle.replace(/^@+/, '')}
                        onChangeText={onHandle}
                        onFocus={() => setFocused(true)}
                        onBlur={() => setFocused(false)}
                        onSubmitEditing={onSubmit}
                        placeholder={copy.handle.placeholder}
                        placeholderTextColor={c.textTertiary}
                        selectionColor={c.accentInk}
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoComplete="username"
                        textContentType="username"
                        returnKeyType="go"
                        style={[styles.input, { color: c.text }]}
                    />
                </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="shield" size={16} color={c.textTertiary} />
                <Text style={[t.bodyS, { flex: 1, color: c.textTertiary }]}>{copy.handle.privacy}</Text>
            </View>
        </View>
    );
}

function Welcome({ width, onStart, onSignIn }: { width: number; onStart: () => void; onSignIn: () => void }) {
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const { c, t } = useTheme();
    return (
        <View style={{ flex: 1, backgroundColor: c.canvas, paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 24 }}>
                <Icon name="sparkles" size={20} color={c.accentInk} />
                <Text style={t.labelL}>Poker Creator AI</Text>
            </View>
            <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24 }}>
                <WelcomeHero width={width} maxHeight={height * 0.42} />
            </View>
            <View style={{ paddingHorizontal: 24, paddingBottom: 24, gap: 14 }}>
                <Text style={t.displayL} accessibilityRole="header">
                    {copy.welcome.titleStart}<Text style={{ color: c.textTertiary }}>{copy.welcome.titleEnd}</Text>
                </Text>
                <Text style={[t.bodyL, { color: c.textSecondary }]}>{copy.welcome.body}</Text>
            </View>
            <View style={{ paddingHorizontal: 24, gap: 6 }}>
                <Button label={copy.welcome.start} onPress={onStart} />
                <Button label={copy.welcome.haveAccount} variant="ghost" onPress={onSignIn} />
            </View>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    stage: { paddingHorizontal: 24 },
    options: { gap: 10, paddingHorizontal: 24 },
    platform: {
        flex: 1, alignItems: 'center', gap: 8, paddingTop: 14, paddingBottom: 12, borderRadius: 16,
        backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    platformOn: { backgroundColor: c.accentSoft, borderColor: c.accent, borderWidth: 2 },
    field: {
        height: 54, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 16,
        borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong,
    },
    input: { flex: 1, height: 54, fontFamily: font.sansMedium, fontSize: 17 },
});
