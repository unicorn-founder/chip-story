// app/onboarding.tsx
//
// First run for a signed-out user. The root layout routes here whenever there
// is no session and no subscription; this screen hands over itself, to the
// paywall at the end of the flow or to sign-in (returning players, from Welcome).
//
// The flow follows the problem → questions → solution → plan order:
//   welcome · 2 problem steps · 3 questions (+ an insight on the 2nd answer)
//   · 3 solution steps · a summary of their setup · then the paywall, and
//   sign-up once they have subscribed.
// Only questions whose answers the app uses are asked: what they play (event
// wording), how they track today (the insight copy) and their currency
// (pre-fills Add event).

import React, { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { color, type } from '@/constants/design';
import { Button, OptionCard } from '@/components/cs/controls';
import { BrandChip } from '@/components/cs/art';
import { Icon } from '@/components/cs/icon';
import { Headline, StepCopy, StepShell } from '@/components/onboarding/step-shell';
import {
    CountVisual, GuessworkVisual, INSIGHT_COPY, InsightVisual, LostStoryVisual, SetupVisual, ShareVisual,
    STACK_PHOTO, TrackVisual,
} from '@/components/onboarding/visuals';
import {
    CURRENCIES, CURRENCY_SYMBOL, DEFAULT_ANSWERS, markFreshFromOnboarding, saveOnboardingAnswers,
    type GameType, type OnboardingAnswers, type TrackingHabit,
} from '@/services/onboarding';
import { analytics } from '@/services/mixpanel';
import { purchasesAvailable } from '@/services/purchases';
import { isTestFlight } from '@/modules/testflight';

const STEPS = [
    'welcome', 'problem-count', 'problem-story',
    'q-games', 'q-tracking', 'insight', 'q-currency',
    'count', 'track', 'share', 'setup',
] as const;
type StepId = (typeof STEPS)[number];

const LAST = STEPS.length - 1;
const SETUP = STEPS.indexOf('setup');

// Shown when a screenshot build opens a step by deep link (services/screenshot-mode.ts).
const SAMPLE_ANSWERS: OnboardingAnswers = { games: ['tournaments', 'home'], tracking: 'hand', currency: 'USD' };

export default function OnboardingScreen() {
    const router = useRouter();
    const { width, height } = useWindowDimensions();
    const params = useLocalSearchParams<{ step?: string; tracking?: string }>();
    const linkedStep = SCREENSHOT_MODE ? STEPS.indexOf(params.step as StepId) : -1;
    const [step, setStep] = useState(Math.max(0, linkedStep));
    const [answers, setAnswers] = useState<OnboardingAnswers>(
        linkedStep >= 0 ? { ...SAMPLE_ANSWERS, tracking: (params.tracking as TrackingHabit) ?? 'hand' } : DEFAULT_ANSWERS,
    );
    const enter = useRef(new Animated.Value(1)).current;
    const direction = useRef(1);

    const id: StepId = STEPS[step];
    const stageW = width - 48;
    const stageH = Math.round(Math.min(372, Math.max(220, height * 0.42)));

    useEffect(() => {
        void analytics.track('onboarding_step_viewed', { step: id, index: step });
        enter.setValue(0);
        Animated.timing(enter, { toValue: 1, duration: 320, useNativeDriver: true }).start();
    }, [step, id, enter]);

    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (step === 0) return false;
            direction.current = -1;
            setStep(step - 1);
            return true;
        });
        return () => sub.remove();
    }, [step]);

    function go(to: number) {
        direction.current = to >= step ? 1 : -1;
        setStep(Math.max(0, Math.min(LAST, to)));
    }

    const next = () => go(step + 1);
    const back = () => go(step - 1);
    const skip = () => {
        void analytics.track('onboarding_skipped', { from: id });
        go(SETUP);
    };

    function finish() {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        void saveOnboardingAnswers(answers);
        void analytics.track('onboarding_completed', { games: answers.games, tracking: answers.tracking, currency: answers.currency });
        markFreshFromOnboarding();
        // Without a RevenueCat key (development) there is no paywall to show,
        // and TestFlight builds skip it.
        router.push(purchasesAvailable && !isTestFlight ? '/paywall' : { pathname: '/login', params: { mode: 'signup' } });
    }

    function toggleGame(g: GameType) {
        setAnswers((a) => ({ ...a, games: a.games.includes(g) ? a.games.filter((x) => x !== g) : [...a.games, g] }));
    }

    const progress = step / SETUP;
    const shell = { progress, onBack: back, onSkip: step >= 2 && step < SETUP ? skip : undefined };
    const animated = {
        flex: 1,
        opacity: enter,
        transform: [{ translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [24 * direction.current, 0] }) }],
    };

    let content: React.ReactNode;
    switch (id) {
        case 'welcome':
            return <Welcome onStart={next} onSignIn={() => router.push({ pathname: '/login', params: { mode: 'signin' } })} />;

        case 'problem-count':
            content = (
                <StepShell {...shell} onSkip={undefined} cta="Continue" onNext={next}>
                    <View style={styles.stage}><GuessworkVisual width={stageW} height={stageH} /></View>
                    <StepCopy
                        overline="The problem" overlineColor={color.amber} accent={color.amber}
                        title={'Counting chips is\na guessing game.'} italic="guessing game."
                        body="Mixed colours, a ticking clock and a dealer waiting on you. So most players eyeball it — and get it wrong."
                    />
                </StepShell>
            );
            break;

        case 'problem-story':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <View style={styles.stage}><LostStoryVisual width={stageW} height={stageH} /></View>
                    <StepCopy
                        overline="The problem" overlineColor={color.amber} accent={color.amber}
                        title={'And the story of\nyour night is gone.'} italic="is gone."
                        body="Big pots, cold decks, the comeback from 8 big blinds — scattered across notes, texts and your camera roll. Forgotten by Day 2."
                    />
                </StepShell>
            );
            break;

        case 'q-games':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next} ctaDisabled={answers.games.length === 0}>
                    <QuestionHeader n={1} title={'What do you\nusually play?'} italic="usually play?" body="Pick all that apply — we’ll set up your events to match." />
                    <View style={styles.options}>
                        <OptionCard icon="trophy" title="Tournaments" subtitle="MTTs, satellites, live series" selected={answers.games.includes('tournaments')} onPress={() => toggleGame('tournaments')} />
                        <OptionCard icon="banknote" title="Cash games" subtitle="Sessions with rebuys and top-ups" selected={answers.games.includes('cash')} onPress={() => toggleGame('cash')} />
                        <OptionCard icon="home-game" title="Home games" subtitle="Friday nights with friends" selected={answers.games.includes('home')} onPress={() => toggleGame('home')} />
                    </View>
                </StepShell>
            );
            break;

        case 'q-tracking': {
            const pick = (t: TrackingHabit) => setAnswers((a) => ({ ...a, tracking: t }));
            content = (
                <StepShell {...shell} cta="Continue" onNext={next} ctaDisabled={!answers.tracking}>
                    <QuestionHeader n={2} title={'How do you keep\ntrack of your stack?'} italic="your stack?" />
                    <View style={styles.options}>
                        <OptionCard kind="radio" icon="hand" title="I count by hand" selected={answers.tracking === 'hand'} onPress={() => pick('hand')} />
                        <OptionCard kind="radio" icon="notebook" title="Notes app or spreadsheet" selected={answers.tracking === 'notes'} onPress={() => pick('notes')} />
                        <OptionCard kind="radio" icon="image" title="Photos in my camera roll" selected={answers.tracking === 'photos'} onPress={() => pick('photos')} />
                        <OptionCard kind="radio" icon="help" title="I don’t really track it" selected={answers.tracking === 'none'} onPress={() => pick('none')} />
                    </View>
                </StepShell>
            );
            break;
        }

        case 'insight': {
            const habit = answers.tracking ?? 'hand';
            const copy = INSIGHT_COPY[habit];
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <View style={[styles.stage, { paddingTop: 6 }]}><InsightVisual width={stageW} habit={habit} /></View>
                    <StepCopy overline="Good to know" title={copy.title} italic={copy.italic} body={copy.body} />
                </StepShell>
            );
            break;
        }

        case 'q-currency':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <QuestionHeader n={3} title={'Which currency\ndo you play in?'} italic="play in?" body="We’ll pre-fill it every time you create an event." />
                    <View style={styles.currencies}>
                        {CURRENCIES.map((c) => {
                            const selected = answers.currency === c;
                            return (
                                <Pressable
                                    key={c}
                                    onPress={() => {
                                        void Haptics.selectionAsync();
                                        setAnswers((a) => ({ ...a, currency: c }));
                                    }}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: selected }}
                                    style={[styles.currency, { width: (stageW - 10) / 2 }, selected && styles.currencySelected]}
                                >
                                    <Text style={[type.displayM, { color: selected ? color.accentInk : color.text }]}>{CURRENCY_SYMBOL[c]}</Text>
                                    <Text style={[type.numM, { flex: 1, color: selected ? color.text : color.textSecondary }]}>{c}</Text>
                                    {selected && <View style={styles.currencyCheck}><Icon name="check" size={14} color={color.onAccent} /></View>}
                                </Pressable>
                            );
                        })}
                    </View>
                </StepShell>
            );
            break;

        case 'count':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <View style={styles.stage}><CountVisual width={stageW} height={stageH} /></View>
                    <StepCopy overline="How it works · Count" title={'Count a stack\nin one photo.'} italic="one photo." body="Line your stacks up in a row and snap once. We count every chip and add up the value." />
                </StepShell>
            );
            break;

        case 'track':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <View style={styles.stage}><TrackVisual width={stageW} height={stageH} /></View>
                    <StepCopy overline="How it works · Track" title={'Watch your stack\nmove all night.'} italic="all night." body="Every snapshot lands on the event timeline — peaks, dips, big blinds and players left." />
                </StepShell>
            );
            break;

        case 'share':
            content = (
                <StepShell {...shell} cta="Continue" onNext={next}>
                    <View style={[styles.stage, { paddingHorizontal: 0 }]}><ShareVisual width={width} height={stageH} /></View>
                    <StepCopy overline="How it works · Share" title={'Tell the story\nof your run.'} italic="your run." body="Turn any snapshot into a story for Instagram, WhatsApp, Telegram or Discord — stickers, GIFs and all." />
                </StepShell>
            );
            break;

        case 'setup':
            content = (
                <StepShell {...shell} cta="Continue" onNext={finish}>
                    <View style={[styles.stage, { paddingTop: 6 }]}><SetupVisual width={stageW} answers={answers} /></View>
                    <StepCopy overline="All set" title={'Your setup is ready.\nLet’s get started.'} italic="get started." body="Pick your plan, then create your account so your events, snapshots and stories sync across devices." />
                </StepShell>
            );
            break;
    }

    return <Animated.View style={[{ backgroundColor: color.canvas }, animated]}>{content}</Animated.View>;
}

function QuestionHeader({ n, title, italic, body }: { n: number; title: string; italic: string; body?: string }) {
    return (
        <View style={styles.question}>
            <Text style={[type.overline, { color: color.accentInk }]}>{`Quick question · ${n} of 3`}</Text>
            <Headline text={title} italic={italic} />
            {body ? <Text style={[type.bodyM, { color: color.textSecondary }]}>{body}</Text> : null}
        </View>
    );
}

function Welcome({ onStart, onSignIn }: { onStart: () => void; onSignIn: () => void }) {
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const photoH = height * 0.66;
    return (
        <View style={styles.welcome}>
            <Image source={STACK_PHOTO} contentFit="cover" style={{ position: 'absolute', top: -20, left: 0, right: 0, height: photoH }} />
            <LinearGradient
                colors={['rgba(11,14,12,0.55)', 'rgba(11,14,12,0.1)', 'rgba(11,14,12,0.55)', color.canvas]}
                locations={[0, 0.25, 0.62, 0.9]}
                style={{ position: 'absolute', top: -20, left: 0, right: 0, height: photoH + 2 }}
            />
            <View style={[styles.logo, { paddingTop: insets.top + 8 }]}>
                <BrandChip size={26} />
                <Text style={type.labelL}>Poker Creator AI</Text>
            </View>
            <View style={{ flex: 1 }} />
            <View style={{ paddingHorizontal: 24, paddingBottom: 28, gap: 16 }}>
                <Headline text={'Every stack\ntells a story.'} italic="story." style={type.displayXL} />
                <Text style={[type.bodyL, { color: color.textSecondary }]}>
                    Snap your chips. Get the count, the value and the story of your night — level by level.
                </Text>
            </View>
            <View style={{ paddingHorizontal: 24, paddingBottom: Math.max(insets.bottom, 16), gap: 6 }}>
                <Button label="Get started" onPress={onStart} />
                <Button label="I already have an account" variant="ghost" onPress={onSignIn} />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    stage: { paddingHorizontal: 24 },
    options: { gap: 10, paddingHorizontal: 24 },
    question: { gap: 10, paddingHorizontal: 24, paddingTop: 18, paddingBottom: 24 },
    currencies: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 24 },
    currency: {
        height: 64, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16,
        borderRadius: 18, backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderSubtle,
    },
    currencySelected: { backgroundColor: color.raised, borderColor: color.accentInk, borderWidth: 1.5 },
    currencyCheck: { width: 22, height: 22, borderRadius: 11, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
    welcome: { flex: 1, backgroundColor: color.canvas, overflow: 'hidden' },
    logo: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 24 },
});
