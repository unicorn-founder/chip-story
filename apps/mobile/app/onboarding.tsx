// app/onboarding.tsx
//
// First run for a signed-out user. The root layout routes here whenever there
// is no session and no subscription; this screen hands over itself, to the
// paywall at the end of the flow (sign-up on TestFlight, which skips it) or to
// sign-in (returning players, from Welcome).
//
// The flow is Figma "Onboarding v5 — shorter, from the cofounder notes":
//   welcome · great hands, no time to edit · boring clip in, great reel out ·
//   snap your stack at every break · your tournament in a timeline · we'll
//   remind you before your trial ends.
// It asks nothing. The last step asks for notifications for the trial reminder
// only, so it shows only when the store offers a trial this user can take;
// without one the flow ends on the timeline. The currency for new events is
// taken from the phone's region.

import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import Purchases from 'react-native-purchases';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { StepCopy, StepShell } from '@/components/onboarding/step-shell';
import { ExampleVisual, LockScreenVisual, SnapVisual, TimelineVisual, TimeToPost, WelcomeHero } from '@/components/onboarding/visuals';
import { markFreshFromOnboarding, regionCurrency, saveOnboardingAnswers } from '@/services/onboarding';
import { reminderDate, requestReminderPermission, trialOffer, type TrialOffer } from '@/services/trial';
import { analytics } from '@/services/mixpanel';
import { configureAnonymousPurchaser, paywallSkipped, purchasesAvailable } from '@/services/purchases';
import { formatDate, t as i18n } from '@/lib/i18n';

const copy = i18n.account.onboarding;

const STEPS = ['welcome', 'time', 'example', 'snap', 'timeline', 'reminder'] as const;
type StepId = (typeof STEPS)[number];

// Shown when a screenshot build opens a step by deep link (services/screenshot-mode.ts).
const SAMPLE_TRIAL: TrialOffer = { days: 7, priceString: '$99.99', reminderDay: 5 };

const DAY_MS = 24 * 60 * 60 * 1000;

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
    const { width } = useWindowDimensions();
    const params = useLocalSearchParams<{ step?: string }>();
    const linkedStep = SCREENSHOT_MODE ? STEPS.indexOf(params.step as StepId) : -1;
    const [step, setStep] = useState(Math.max(0, linkedStep));
    // The free trial the paywall will offer, if any; the last step is its reminder.
    const [trial, setTrial] = useState<TrialOffer | null>(linkedStep >= 0 ? SAMPLE_TRIAL : null);
    const direction = useRef<1 | -1>(1);

    const steps: readonly StepId[] = trial ? STEPS : STEPS.filter((s) => s !== 'reminder');
    const last = steps.length - 1;
    const id = steps[Math.min(step, last)];
    const stageW = width - 48;

    // The paywall loads the same offering, so asking now also has it ready by then.
    useEffect(() => {
        if (linkedStep >= 0 || !purchasesAvailable || paywallSkipped) return;
        let cancelled = false;
        configureAnonymousPurchaser();
        Purchases.getOfferings()
            .then((offerings) => trialOffer(offerings.current?.annual))
            .then((offer) => { if (!cancelled) setTrial(offer); })
            .catch((e) => console.warn('[onboarding] Could not load the trial offer:', e));
        return () => { cancelled = true; };
    }, [linkedStep]);

    useEffect(() => {
        void analytics.track('onboarding_step_viewed', { step: id, index: step });
    }, [step, id]);

    function go(to: number) {
        direction.current = to >= step ? 1 : -1;
        setStep(Math.max(0, Math.min(last, to)));
    }

    const back = () => go(step - 1);
    const next = () => (step >= last ? finish() : go(step + 1));

    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (step === 0) return false;
            back();
            return true;
        });
        return () => sub.remove();
    });

    // Skip goes to the trial reminder, or straight on without one.
    const skip = () => {
        void analytics.track('onboarding_skipped', { from: id });
        if (trial) go(steps.indexOf('reminder'));
        else finish();
    };

    async function remindMe() {
        const granted = await requestReminderPermission();
        void analytics.track('trial_reminder_permission', { granted, from: 'onboarding' });
        finish();
    }

    function finish() {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        void saveOnboardingAnswers({ currency: regionCurrency() });
        void analytics.track('onboarding_completed', { trial: !!trial });
        markFreshFromOnboarding();
        // Without a RevenueCat key (development) there is no paywall to show,
        // and TestFlight builds skip it while services/purchases.ts says so.
        router.push(purchasesAvailable && !paywallSkipped ? '/paywall' : { pathname: '/login', params: { mode: 'signup' } });
    }

    const shell = {
        progress: step / last,
        onBack: back,
        onSkip: id !== 'reminder' ? skip : undefined,
        stepKey: id,
        direction: direction.current,
    };
    const stage = (children: React.ReactNode) => <View style={styles.stage}>{children}</View>;

    let content: React.ReactNode;
    switch (id) {
        case 'welcome':
            return <Welcome width={stageW} onStart={next} onSignIn={() => router.push({ pathname: '/login', params: { mode: 'signin' } })} />;

        case 'time':
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next}>
                    <StepCopy overline={copy.time.overline} title={copy.time.title} body={copy.time.body} />
                    {stage(<TimeToPost />)}
                </StepShell>
            );
            break;

        case 'example':
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next}>
                    <StepCopy overline={copy.example.overline} title={copy.example.title} body={copy.example.body} />
                    {stage(<ExampleVisual width={stageW} />)}
                </StepShell>
            );
            break;

        case 'snap':
            content = (
                <StepShell {...shell} cta={i18n.common.continue} onNext={next}>
                    <StepCopy overline={copy.snap.overline} title={copy.snap.title} body={copy.snap.body} />
                    {stage(<SnapVisual />)}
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

        case 'reminder': {
            if (!trial) break;
            // The reminder as the app will send it (services/trial.ts), two days before the trial ends.
            const ends = new Date(Date.now() + trial.days * DAY_MS);
            content = (
                <StepShell {...shell} cta={copy.reminder.cta} onNext={() => void remindMe()} secondary={{ label: i18n.common.notNow, onPress: finish }}>
                    <StepCopy overline={copy.reminder.overline} title={copy.reminder.title} body={copy.reminder.body(trial.days)} />
                    {stage(
                        <LockScreenVisual
                            width={stageW}
                            date={formatDate(reminderDate(ends), { weekday: 'long', day: 'numeric', month: 'long' })}
                            title={i18n.account.trialReminder.title}
                            body={i18n.account.trialReminder.body(formatDate(ends, { month: 'short', day: 'numeric' }), trial.priceString)}
                        />,
                    )}
                </StepShell>
            );
            break;
        }
    }

    return <View style={{ flex: 1, backgroundColor: c.canvas }}>{content}</View>;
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

const styles = StyleSheet.create({
    stage: { paddingHorizontal: 24 },
});
