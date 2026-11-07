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
import { Animated, BackHandler, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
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
import { purchasesAvailable } from '@/services/purchases';
import { isTestFlight } from '@/modules/testflight';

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

const SAID: Record<Blocker, string> = {
    editing: 'editing',
    details: 'getting the details right',
    ideas: 'not knowing what to post',
    busy: 'having no time while you play',
};

function insightBody(blockers: Blocker[]): string {
    const said = blockers.map((b) => SAID[b]);
    const list = said.length < 2 ? said[0] ?? '' : `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`;
    return `You said ${list}. Poker Creator AI reads the cards, counts the chips and cuts the post. You check it and share.`;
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
    const enter = useRef(new Animated.Value(1)).current;
    const direction = useRef(1);

    const id: StepId = STEPS[step];
    const stageW = width - 48;
    const handle = cleanHandle(answers.handle);
    const platform = answers.platform ?? 'instagram';

    useEffect(() => {
        void analytics.track('onboarding_step_viewed', { step: id, index: step });
        enter.setValue(0);
        Animated.timing(enter, { toValue: 1, duration: 320, useNativeDriver: true }).start();
    }, [step, id, enter]);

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
        // and TestFlight builds skip it.
        router.push(purchasesAvailable && !isTestFlight ? '/paywall' : { pathname: '/login', params: { mode: 'signup' } });
    }

    const shell = {
        progress: step / LAST,
        onBack: back,
        onSkip: step >= at('q-blockers') && step < at('q-games') ? skip : undefined,
    };
    const animated = {
        flex: 1,
        opacity: enter,
        transform: [{ translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [24 * direction.current, 0] }) }],
    };
    const stage = (children: React.ReactNode) => <View style={styles.stage}>{children}</View>;

    let content: React.ReactNode;
    switch (id) {
        case 'welcome':
            return <Welcome width={stageW} onStart={next} onSignIn={() => router.push({ pathname: '/login', params: { mode: 'signin' } })} />;

        case 'problem':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <StepCopy
                        overline="The problem" overlineColor={c.amber}
                        title={'Great moments.\nNone of them posted.'}
                        body="The double-up, the cooler, the deep run. By the time you’re home the hand has gone cold, and the clip is buried in your camera roll."
                    />
                    {stage(<ProblemMoments />)}
                </StepShell>
            );
            break;

        case 'q-blockers': {
            const pick = (b: Blocker) => setAnswers((a) => ({ ...a, blockers: toggle(a.blockers, b) }));
            const options: [Blocker, IconName, string, string][] = [
                ['editing', 'clock', 'Editing takes too long', 'Cutting, captions, graphics'],
                ['details', 'spade', 'Getting the details right', 'Cards, chip counts, the equity'],
                ['ideas', 'sparkles', 'Not sure what to post', 'What’s worth sharing from a day'],
                ['busy', 'zap', 'I’m busy playing', 'No time between levels'],
            ];
            content = (
                <StepShell {...shell} cta="Continue" onNext={next} ctaDisabled={answers.blockers.length === 0}>
                    <StepCopy overline="1 of 3 · What stops you" title={'What stops you\nposting?'} body="Pick all that apply. We’ll show you how each one goes away." />
                    <View style={styles.options}>
                        {options.map(([b, icon, title, subtitle]) => (
                            <OptionCard key={b} icon={icon} title={title} subtitle={subtitle} selected={answers.blockers.includes(b)} onPress={() => pick(b)} />
                        ))}
                    </View>
                </StepShell>
            );
            break;
        }

        case 'insight':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <StepCopy overline="Good news" title={'That’s the part\nwe do for you.'} body={insightBody(answers.blockers)} />
                    {stage(<InsightVisual blockers={answers.blockers} />)}
                </StepShell>
            );
            break;

        case 'formats':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <StepCopy overline="What you can make" title={'Every kind of\npoker post.'} body="From a 20-second all-in to the story of the whole day. Pick a format; the app knows what goes in it." />
                    {stage(<FormatsGrid width={stageW} />)}
                </StepShell>
            );
            break;

        case 'read':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <StepCopy overline="AI does the poker part" title={'We read the cards\nand count the chips.'} body="AI reads the hands, the board and the equity from your clip, and counts every chip from one photo. You just check." />
                    {stage(<ReadVisual />)}
                </StepShell>
            );
            break;

        case 'timeline':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <StepCopy overline="Live events" title={'Your tournament\nbuilds itself.'} body="Every hand, stack and photo lands on the event’s timeline as you play. At the end of the day, it’s a recap in one tap." />
                    {stage(<TimelineVisual />)}
                </StepShell>
            );
            break;

        case 'q-games': {
            const pick = (g: GameType) => setAnswers((a) => ({ ...a, games: toggle(a.games, g) }));
            content = (
                <StepShell {...shell} cta="Continue" onNext={next} ctaDisabled={answers.games.length === 0}>
                    <StepCopy overline="2 of 3 · Your game" title="What do you play?" body="Pick all that apply. We set up your events to match." />
                    <View style={styles.options}>
                        <OptionCard icon="trophy" title="Tournaments" subtitle="Live events, from local to the WSOP" selected={answers.games.includes('tournaments')} onPress={() => pick('tournaments')} />
                        <OptionCard icon="spade" title="Cash games" subtitle="Sessions at the casino or card room" selected={answers.games.includes('cash')} onPress={() => pick('cash')} />
                        <OptionCard icon="users" title="Home games" subtitle="Friends, your chips, your rules" selected={answers.games.includes('home')} onPress={() => pick('home')} />
                    </View>
                </StepShell>
            );
            break;
        }

        case 'handle':
            content = (
                <StepShell
                    {...shell}
                    cta="Continue" onNext={() => void findProfile()} ctaDisabled={!handle}
                    secondary={{ label: 'I don’t post yet', onPress: noHandle }}
                >
                    <StepCopy overline="3 of 3 · Your channel" title={'Where can people\nfind you?'} body="Pick where you post and enter your handle. We grab your profile photo and take your colours from it." />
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
                    cta={found ? 'Yes, that’s me' : state === 'missing' ? 'Pick a photo' : 'Yes, that’s me'}
                    ctaDisabled={state === 'loading'}
                    ctaLoading={busy}
                    onNext={() => (found ? confirmProfile(photo) : void choosePhoto())}
                    secondary={state === 'loading' ? undefined : found
                        ? { label: 'Change photo', onPress: () => void choosePhoto(), disabled: busy }
                        : { label: 'Use the default look', onPress: () => confirmProfile(null) }}
                >
                    {found || state === 'loading' ? (
                        <StepCopy overline="Found you" title="Is this you?" body="We sign your posts with this and give them a look from the colours in your photo. Change it any time in Your brand." />
                    ) : (
                        <StepCopy overline="Almost there" title="Add your photo" body={`We couldn’t get your photo from ${PLATFORM_NAME[platform]}. Pick it from your camera roll and we’ll take your colours from it.`} />
                    )}
                    {stage(<ConfirmVisual state={state} handle={handle} platformName={PLATFORM_NAME[platform]} avatar={photo?.avatar ?? null} colors={colors} />)}
                </StepShell>
            );
            break;
        }

        case 'notifications':
            content = (
                <StepShell {...shell} cta="Turn on notifications" onNext={() => void allowNotifications()} secondary={{ label: 'Not now', onPress: finish }}>
                    <StepCopy overline="One last thing" title={'Get a ping when\nit’s ready to post.'} body="Hand reels finish in the background. Put your phone away and play; we’ll tell you when they’re ready to post." />
                    {stage(<LockScreenVisual width={stageW} />)}
                </StepShell>
            );
            break;
    }

    return <Animated.View style={[{ backgroundColor: c.canvas }, animated]}>{content}</Animated.View>;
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
                <Text style={[t.overline, { color: c.textTertiary }]}>{`Your ${PLATFORM_NAME[platform]} handle`}</Text>
                <View style={[styles.field, focused && { borderColor: c.accent, borderWidth: 1.5 }]}>
                    <Text style={[t.labelL, { fontFamily: font.sansMedium, color: c.textTertiary }]}>@</Text>
                    <TextInput
                        value={handle.replace(/^@+/, '')}
                        onChangeText={onHandle}
                        onFocus={() => setFocused(true)}
                        onBlur={() => setFocused(false)}
                        onSubmitEditing={onSubmit}
                        placeholder="yourname"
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
                <Text style={[t.bodyS, { flex: 1, color: c.textTertiary }]}>We only look up your public profile photo. We never post for you.</Text>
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
                    {'Every tournament,\n'}<Text style={{ color: c.textTertiary }}>ready to post.</Text>
                </Text>
                <Text style={[t.bodyL, { color: c.textSecondary }]}>
                    Hand reels, stack updates, recaps and vlogs from the phone in your pocket. AI does the editing; you keep playing.
                </Text>
            </View>
            <View style={{ paddingHorizontal: 24, gap: 6 }}>
                <Button label="Get started" onPress={onStart} />
                <Button label="I already have an account" variant="ghost" onPress={onSignIn} />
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
