// app/hand/tell.tsx
//
// Tell a hand (Figma 337:215): a table replay starts from words, not a clip.
// The player types the hand, or holds the mic and says it (recorded, then
// written down by /api/voice/transcribe into the box, to check and fix), the
// way they'd tell a friend. Build the replay has the backend read only what
// was said (/api/hand/replay), then Check the hand (app/hand/told.tsx) shows
// what it filled in. "Try an example" fills in a told hand and its read, so it
// works without asking the backend. Opened from the Add sheet, onto its event.

import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { NavBar } from '@/components/cs/layout';
import { readTold, transcribeTold } from '@/lib/replay/api';
import { EXAMPLE_TOLD } from '@/lib/replay/example';
import { setPendingHand } from '@/lib/replay/pending';
import { REPLAY_ROUTES } from '@/lib/replay/routes';
import { t as tr } from '@/lib/i18n';

const MIN = 12;
const MAX = 2000;

export default function TellRoute() {
    return (
        <AppThemeProvider>
            <Tell />
        </AppThemeProvider>
    );
}

function Tell() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const { eventId, eventName } = useLocalSearchParams<{ eventId?: string; eventName?: string }>();
    const copy = tr.replay.tell;

    const [text, setText] = useState('');
    const [busy, setBusy] = useState<'listening' | 'writing' | 'reading' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
    const recording = useRef(false);

    useEffect(() => () => { if (recording.current) void recorder.stop().catch(() => undefined); }, [recorder]);

    async function startTalk() {
        if (busy) return;
        setError(null);
        const { granted } = await requestRecordingPermissionsAsync();
        if (!granted) { setError(copy.micDenied); return; }
        try {
            await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
            await recorder.prepareToRecordAsync();
            recorder.record();
            recording.current = true;
            setBusy('listening');
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        } catch {
            setError(copy.failed);
        }
    }

    async function stopTalk() {
        if (!recording.current) return;
        recording.current = false;
        try {
            await recorder.stop();
            await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
            const uri = recorder.uri;
            if (!uri) { setBusy(null); return; }
            setBusy('writing');
            const said = await transcribeTold(uri);
            setText((x) => `${x.trim()}${x.trim() ? ' ' : ''}${said}`.slice(0, MAX));
        } catch (e) {
            setError(e instanceof Error ? e.message : copy.failed);
        } finally {
            setBusy(null);
        }
    }

    async function build() {
        const said = text.trim();
        if (said.length < MIN) { setError(copy.tooShort); return; }
        setError(null);
        setBusy('reading');
        try {
            // The example's words, unchanged, need no read.
            const told = said === EXAMPLE_TOLD.text ? EXAMPLE_TOLD : await readTold(said);
            setPendingHand({ told: { ...told, text: said }, event: eventId ? { id: eventId, name: eventName ?? '', location: null, meStackAt: null } : null });
            router.push(REPLAY_ROUTES.check);
        } catch (e) {
            setError(e instanceof Error ? e.message : copy.failed);
        } finally {
            setBusy(null);
        }
    }

    return (
        <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={{ paddingTop: insets.top + 4 }}>
                <NavBar title={copy.title} subtitle={eventName || undefined} onBack={() => router.back()} />
            </View>
            <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
                <Text style={[t.bodyM, { color: c.textSecondary }]}>{copy.intro}</Text>
                <View style={s.box}>
                    <TextInput
                        value={text}
                        onChangeText={(v) => setText(v.slice(0, MAX))}
                        placeholder={copy.placeholder}
                        placeholderTextColor={c.textTertiary}
                        multiline
                        textAlignVertical="top"
                        style={[t.bodyL, s.input]}
                        editable={busy !== 'reading'}
                        accessibilityLabel={copy.title}
                    />
                    <View style={s.boxRow}>
                        <Pressable
                            onPressIn={() => void startTalk()}
                            onPressOut={() => void stopTalk()}
                            disabled={busy === 'reading' || busy === 'writing'}
                            accessibilityRole="button"
                            accessibilityLabel={copy.hold}
                            style={({ pressed }) => [s.mic, busy === 'listening' && s.micOn, pressed && { transform: [{ scale: 0.96 }] }]}
                        >
                            <Icon name="mic" size={22} color="#FFFFFF" />
                        </Pressable>
                        <Text style={[t.labelM, { color: busy === 'listening' ? c.accentInk : c.textSecondary, flex: 1 }]} numberOfLines={2}>
                            {busy === 'listening' ? copy.listening : busy === 'writing' ? copy.writing : copy.hold}
                        </Text>
                        {!text.trim() ? (
                            <Pressable onPress={() => setText(EXAMPLE_TOLD.text)} accessibilityRole="button" style={({ pressed }) => [s.example, pressed && { opacity: 0.7 }]}>
                                <Icon name="sparkles" size={14} color={c.textSecondary} />
                                <Text style={[t.labelS, { color: c.textSecondary }]}>{copy.example}</Text>
                            </Pressable>
                        ) : null}
                    </View>
                </View>
                {error ? (
                    <View style={s.error}>
                        <Icon name="alert" size={16} color={c.amber} />
                        <Text style={[t.bodyS, { color: c.textSecondary, flex: 1 }]}>{error}</Text>
                    </View>
                ) : null}
            </ScrollView>
            <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
                <Button
                    label={busy === 'reading' ? copy.reading : copy.build}
                    loading={busy === 'reading'}
                    disabled={text.trim().length < MIN || busy === 'listening' || busy === 'writing'}
                    onPress={() => void build()}
                />
            </View>
        </KeyboardAvoidingView>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    content: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24, gap: 16 },
    box: { backgroundColor: c.surface, borderRadius: radius.xl, borderWidth: 1.5, borderColor: c.accentSoft, padding: 18, gap: 14, minHeight: 230 },
    input: { minHeight: 150, color: c.text, padding: 0 },
    boxRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    mic: { width: 46, height: 46, borderRadius: 23, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
    micOn: { backgroundColor: c.negative },
    example: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: c.borderSubtle },
    error: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 12, borderRadius: radius.md, backgroundColor: c.amberSoft },
    footer: { paddingHorizontal: 24, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderSubtle, backgroundColor: c.canvas },
});
