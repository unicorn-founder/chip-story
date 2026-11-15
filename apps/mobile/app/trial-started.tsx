// app/trial-started.tsx
//
// The first screen after a new user subscribes (the root layout sends them here
// once, when they came through onboarding): Figma "v5 · After paywall · Got a
// video already?". It confirms what they bought and the trial dates, then
// starts them on whichever they have: a clip from the camera roll becomes a
// hand reel now, otherwise their event, ready for the first stack snapshot at
// the next break.

import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Purchases from 'react-native-purchases';
import * as Notifications from 'expo-notifications';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Badge, Button, OptionCard } from '@/components/cs/controls';
import { Headline } from '@/components/onboarding/step-shell';
import { activeTrial, reminderDate } from '@/services/trial';
import { analytics } from '@/services/mixpanel';
import { SCREENSHOT_MODE } from '@/services/screenshot-mode';
import { HAND_REEL_ROUTE } from '@/lib/hand/routes';
import { formatDate, t as i18n } from '@/lib/i18n';

const fmt = (d: Date) => formatDate(d, { month: 'short', day: 'numeric' });
const copy = i18n.account.trialStarted;

type Start = 'clip' | 'event';

export default function TrialStartedScreen() {
    return (
        <AppThemeProvider>
            <TrialStarted />
        </AppThemeProvider>
    );
}

function TrialStarted() {
    const { c, t } = useTheme();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [trialEnds, setTrialEnds] = useState<Date | null>(null);
    const [reminderOn, setReminderOn] = useState(false);
    const [start, setStart] = useState<Start>('clip');

    useEffect(() => {
        if (SCREENSHOT_MODE) {
            // A week-long trial that started today, with the reminder on.
            setTrialEnds(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
            setReminderOn(true);
            return;
        }
        Purchases.getCustomerInfo()
            .then((info) => setTrialEnds(activeTrial(info)?.endsAt ?? null))
            .catch(() => {});
        Notifications.getPermissionsAsync().then((p) => setReminderOn(p.granted)).catch(() => {});
    }, []);

    const status = trialEnds
        ? reminderOn
            ? copy.trialWithReminder(fmt(trialEnds), fmt(reminderDate(trialEnds)))
            : copy.trial(fmt(trialEnds))
        : copy.active;

    function go() {
        void analytics.track('first_start_chosen', { start });
        router.replace('/');
        router.push(start === 'clip' ? HAND_REEL_ROUTE : '/add-event');
    }

    return (
        <View style={[styles.container, { backgroundColor: c.canvas, paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={{ paddingHorizontal: 24, gap: 12, alignItems: 'flex-start' }}>
                <Badge label={trialEnds ? copy.trialStarted : i18n.account.shared.proUnlocked} tone="solid" />
                <Headline text={copy.title} style={t.displayM} />
                <Text style={[t.bodyM, { color: c.textSecondary }]}>{copy.body}</Text>
            </View>
            <View style={{ paddingHorizontal: 24, paddingTop: 24, gap: 10 }}>
                <OptionCard kind="radio" icon="film" title={copy.haveClip.title} subtitle={copy.haveClip.subtitle} selected={start === 'clip'} onPress={() => setStart('clip')} />
                <OptionCard kind="radio" icon="layers" title={copy.notYet.title} subtitle={copy.notYet.subtitle} selected={start === 'event'} onPress={() => setStart('event')} />
            </View>
            <View style={{ flex: 1 }} />
            <View style={{ paddingHorizontal: 24, gap: 14 }}>
                <Text style={[t.bodyS, { color: c.textTertiary, textAlign: 'center' }]}>{status}</Text>
                <Button label={i18n.common.continue} onPress={go} />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
});
