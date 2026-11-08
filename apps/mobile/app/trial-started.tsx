// app/trial-started.tsx
//
// The first screen after a new user subscribes (the root layout sends them here
// once, when they came through onboarding). It confirms what they bought, the
// trial dates if they are in a trial, and points them at their first event.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Purchases from 'react-native-purchases';
import * as Notifications from 'expo-notifications';
import { chipColor, radius, type Palette, type TypeScale } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button } from '@/components/cs/controls';
import { BrandChip, Glow, PokerChip } from '@/components/cs/art';
import { Icon, type IconName } from '@/components/cs/icon';
import { Headline } from '@/components/onboarding/step-shell';
import { activeTrial, reminderDate } from '@/services/trial';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { CURRENCY_SYMBOL, getOnboardingAnswers, type OnboardingAnswers } from '@/services/onboarding';

const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export default function TrialStartedScreen() {
    return (
        <AppThemeProvider>
            <TrialStarted />
        </AppThemeProvider>
    );
}

function TrialStarted() {
    const { c, t } = useTheme();
    const styles = useStyles(makeStyles);
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [trialEnds, setTrialEnds] = useState<Date | null>(null);
    const [reminderOn, setReminderOn] = useState(false);
    const [answers, setAnswers] = useState<OnboardingAnswers | null>(null);

    useEffect(() => {
        if (SCREENSHOT_MODE) {
            // A month-long trial that started today, with the reminder on.
            const ends = new Date();
            ends.setMonth(ends.getMonth() + 1);
            setTrialEnds(ends);
            setReminderOn(true);
            setAnswers({ blockers: ['editing'], games: ['tournaments', 'home'], platform: 'instagram', handle: 'riverrat', currency: 'USD' });
            return;
        }
        Purchases.getCustomerInfo()
            .then((info) => setTrialEnds(activeTrial(info)?.endsAt ?? null))
            .catch(() => {});
        Notifications.getPermissionsAsync().then((p) => setReminderOn(p.granted)).catch(() => {});
        void getOnboardingAnswers().then(setAnswers);
    }, []);

    const body = trialEnds
        ? reminderOn
            ? `Your trial runs until ${fmt(trialEnds)}. We’ll remind you on ${fmt(reminderDate(trialEnds))} — two days before it ends.`
            : `Your trial runs until ${fmt(trialEnds)}. Cancel any time before then in Settings.`
        : 'Your subscription is active and everything is unlocked.';

    const prefill: { icon: IconName; label: string }[] = [];
    if (answers) {
        prefill.push({ icon: 'banknote', label: `${answers.currency} (${CURRENCY_SYMBOL[answers.currency]})` });
        if (answers.games.includes('tournaments')) prefill.push({ icon: 'trophy', label: 'Tournaments' });
        if (answers.games.includes('home')) prefill.push({ icon: 'home-game', label: 'Home games' });
        if (answers.games.includes('cash')) prefill.push({ icon: 'banknote', label: 'Cash games' });
    }

    return (
        <View style={[styles.container, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }]}>
            <Glow width={340} height={280} tint={c.accentInk} opacity={0.12} style={{ left: 20, top: 40 }} />
            <Glow width={240} height={180} opacity={0.3} style={{ left: 80, top: 200 }} />
            <View style={styles.art}>
                <PokerChip base={chipColor.white} size={44} style={{ position: 'absolute', left: '18%', top: 30, transform: [{ rotate: '-8deg' }] }} />
                <PokerChip base={chipColor.yellow} size={48} style={{ position: 'absolute', right: '17%', top: 40, transform: [{ rotate: '10deg' }] }} />
                <PokerChip base={chipColor.red} size={70} style={{ position: 'absolute', left: '22%', top: 92, transform: [{ rotate: '18deg' }] }} />
                <PokerChip base={chipColor.blue} size={64} style={{ position: 'absolute', right: '20%', top: 102, transform: [{ rotate: '-20deg' }] }} />
                <BrandChip size={104} />
            </View>
            <View style={{ paddingHorizontal: 24, gap: 12 }}>
                <Badge label={trialEnds ? 'Trial started' : 'Pro unlocked'} tone="solid" />
                <Headline text={'You’re in. Let’s log\nyour first event.'} italic="first event." />
                <Text style={[t.bodyM, { color: c.textSecondary }]}>{body}</Text>
            </View>
            {prefill.length > 0 && (
                <View style={styles.prefill}>
                    <Text style={[t.overline, { color: c.textTertiary }]}>Ready from your setup</Text>
                    <View style={styles.chips}>
                        {prefill.map((p) => (
                            <View key={p.label} style={styles.chip}>
                                <Icon name={p.icon} size={16} color={c.accent} />
                                <Text style={t.labelS}>{p.label}</Text>
                            </View>
                        ))}
                    </View>
                </View>
            )}
            <View style={{ flex: 1 }} />
            <View style={{ paddingHorizontal: 24, gap: 6 }}>
                <Button
                    label="Create first event"
                    icon="plus"
                    onPress={() => {
                        router.replace('/');
                        router.push('/add-event');
                    }}
                />
                <Button label="Explore first" variant="ghost" onPress={() => router.replace('/')} />
            </View>
        </View>
    );
}

const makeStyles = (c: Palette, _t: TypeScale) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas, overflow: 'hidden' },
    art: { height: 230, alignItems: 'center', justifyContent: 'center' },
    prefill: {
        marginHorizontal: 24, marginTop: 22, gap: 12, padding: 18, borderRadius: radius.lg + 2,
        backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
        flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, paddingRight: 12, paddingVertical: 7,
        borderRadius: radius.full, backgroundColor: c.raised,
    },
});
