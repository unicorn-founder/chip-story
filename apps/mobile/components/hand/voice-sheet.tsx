// components/hand/voice-sheet.tsx
//
// "Voice-over in your voice" (reel editor → Audio → Your voice): voice-overs in
// the creator's own voice, with subtitles (lib/hand/voice.ts), as the web
// studio's Audio panel makes them (apps/web components/editor/VoicePanel.tsx).
//
// Once: they read five short lines aloud, each in its mood (calm, hyped,
// gutted, annoyed, calm; the first says it's their voice), into the phone's own
// microphone, hear the take back, tick "This is my own voice" and keep it. The
// clone copies how they speak as well as the voice, so acting the moods out is
// what lets a voice-over sound excited or gutted later. The recording is kept
// privately and only used to speak their voice-overs; Record again replaces it
// and Delete removes it.
//
// After that: a script — written from the hand ("Write it for me", one chat
// message, sized to what's left of the clip after the playhead) or typed, with
// mood tags put in at the cursor that the voice acts and never says — and Make
// the voice-over, which speaks it in their voice (one drawing, about ten
// seconds). The editor puts it on the reel at the playhead with its subtitles
// and closes the sheet. Whether they have a voice is asked each time it opens.

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import {
    requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState,
} from 'expo-audio';
import { font, radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { IconButton } from '@/components/cs/controls';
import { Icon, type IconName } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';
import { SheetModal } from '@/components/cs/sheet-modal';
import { clock } from '@/lib/hand/timeline';
import {
    MAX_SCRIPT, MAX_TAKE_S, MOOD_TAGS, SAMPLE_RECORDING, VOICE_TONES, VoiceCallError, WORDS_PER_SECOND,
    deleteVoice, getVoice, keepVoice, makeVoiceOver, sampleFrom, spokenSeconds, writeVoiceScript,
    type VoiceOver, type VoiceStatus, type VoiceTone,
} from '@/lib/hand/voice';
import { formatDate, formatNumber, t as tr } from '@/lib/i18n';

type Problem = { text: string; upgrade: boolean } | null;

/** What went wrong, in words to show: a voice call's own, else `fallback`. */
const problemOf = (e: unknown, fallback: string): Problem => ({
    text: e instanceof VoiceCallError ? e.message : fallback,
    upgrade: e instanceof VoiceCallError && e.upgrade,
});

export function VoiceSheet({ visible, onClose, story, seconds, script, onScript, onVoiceOver }: {
    visible: boolean;
    onClose: () => void;
    /** The hand in plain lines (lib/hand/voice storyOf), for "Write it for me". */
    story: string;
    /** How long a voice-over may run from the playhead. */
    seconds: number;
    /** The script, kept by the editor while the sheet is closed. */
    script: string;
    onScript: (s: string) => void;
    /** Puts the voice-over on the reel; throws when it can't. */
    onVoiceOver: (v: VoiceOver) => Promise<void>;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    /** undefined until known; null without a voice. */
    const [voice, setVoice] = useState<VoiceStatus | null | undefined>(undefined);
    const [redo, setRedo] = useState(false);
    const [problem, setProblem] = useState<Problem>(null);

    // Asked each time it opens; what was known shows meanwhile.
    useEffect(() => {
        if (!visible) return;
        let live = true;
        setRedo(false);
        setProblem(null);
        getVoice()
            .then((r) => { if (live) setVoice(r.voice); })
            .catch((e) => {
                if (!live) return;
                setVoice((v) => (v === undefined ? null : v));
                setProblem(problemOf(e, tr.hand.ownVoice.checkFailed));
            });
        return () => { live = false; };
    }, [visible]);

    const L = tr.hand.ownVoice;
    return (
        <SheetModal visible={visible} onClose={onClose} avoidKeyboard style={{ paddingTop: insets.top + 8 }}>
            <View style={[s.sheet, { paddingBottom: insets.bottom + 12 }]}>
                <SheetGrabber />
                <View style={s.head}>
                    <Icon name="mic" size={18} color={c.text} />
                    <Text style={[t.titleM, { flex: 1 }]} numberOfLines={1}>{L.title}</Text>
                    <IconButton icon="close" variant="plain" size={36} onPress={onClose} accessibilityLabel={tr.common.close} />
                </View>
                <ScrollView style={s.scroll} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                    {voice === undefined ? (
                        <View style={s.row}>
                            <ActivityIndicator color={c.textSecondary} />
                            <Text style={[t.bodyS, { color: c.textSecondary }]}>{L.checking}</Text>
                        </View>
                    ) : voice && !redo ? (
                        <Speak
                            story={story} seconds={seconds} voice={voice} script={script} onScript={onScript} onVoiceOver={onVoiceOver}
                            onRedo={() => setRedo(true)}
                            onDeleted={() => setVoice(null)}
                        />
                    ) : (
                        <Record
                            again={!!voice}
                            onKept={(v) => { setVoice(v); setRedo(false); setProblem(null); }}
                            onCancel={voice ? () => setRedo(false) : null}
                        />
                    )}
                    <ProblemLine problem={problem} />
                </ScrollView>
            </View>
        </SheetModal>
    );
}

// ── Recording the voice ───────────────────────────────────────────────

type Phase = 'idle' | 'starting' | 'recording' | 'preparing' | 'keeping';

function Record({ again, onKept, onCancel }: {
    /** A voice exists: this take replaces it. */
    again: boolean;
    onKept: (v: VoiceStatus) => void;
    /** Back to the voice already kept; null without one. */
    onCancel: (() => void) | null;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const L = tr.hand.ownVoice;
    const recorder = useAudioRecorder(SAMPLE_RECORDING);
    const rec = useAudioRecorderState(recorder, 250);
    const player = useAudioPlayer(null);
    const heard = useAudioPlayerStatus(player);
    const [phase, setPhase] = useState<Phase>('idle');
    const [take, setTake] = useState<{ base64: string; seconds: number; uri: string } | null>(null);
    const [mine, setMine] = useState(false);
    const [problem, setProblem] = useState<Problem>(null);
    const live = useRef(phase);
    live.current = phase;
    const loaded = useRef<string | null>(null);

    async function start() {
        if (live.current !== 'idle') return;
        setProblem(null);
        setMine(false);
        player.pause();
        setPhase('starting');
        live.current = 'starting';
        const { granted } = await requestRecordingPermissionsAsync().catch(() => ({ granted: false }));
        if (!granted) { setPhase('idle'); setProblem({ text: L.denied, upgrade: false }); return; }
        try {
            // The plain session mode (expo-audio records in .default, never voice chat): the voice as it is.
            await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
            await recorder.prepareToRecordAsync();
            // The phone's own microphone even with AirPods in: a headset's call microphone makes a thin clone.
            try {
                const own = recorder.getAvailableInputs().find((i) => /MicrophoneBuiltIn/i.test(String(i.type)) || /built-?in/i.test(i.uid));
                if (own) recorder.setInput(own.uid);
            } catch { /* the default input, then */ }
            recorder.record();
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            setTake(null);
            setPhase('recording');
        } catch {
            setPhase('idle');
            setProblem({ text: L.micFailed, upgrade: false });
        }
    }

    async function stop() {
        if (live.current !== 'recording') return;
        setPhase('preparing');
        live.current = 'preparing';
        try { await recorder.stop(); } catch { /* what was recorded stays in the file */ }
        // Playback through the speaker again, not the earpiece.
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
        try {
            if (!recorder.uri) throw new VoiceCallError(L.unreadable);
            const next = await sampleFrom(recorder.uri, `${FileSystem.cacheDirectory}voice-sample-${Date.now()}.wav`);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setTake(next);
        } catch (e) {
            setProblem(problemOf(e, L.unreadable));
        } finally {
            setPhase('idle');
        }
    }

    // A take stops by itself at MAX_TAKE_S: only 30 s of it are kept.
    const secs = Math.floor(rec.durationMillis / 1000);
    useEffect(() => { if (phase === 'recording' && secs >= MAX_TAKE_S) void stop(); });
    // An old take's file goes once there's another, or the sheet closes.
    useEffect(() => () => { if (take) void FileSystem.deleteAsync(take.uri, { idempotent: true }).catch(() => {}); }, [take]);
    // Closing mid-take throws it away and gives the speaker back.
    useEffect(() => () => {
        if (live.current !== 'recording') return;
        try { void recorder.stop().catch(() => {}); } catch { /* already released */ }
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }, [recorder]);

    function hear() {
        if (!take) return;
        void Haptics.selectionAsync();
        if (heard.playing) { player.pause(); return; }
        if (loaded.current !== take.uri) { player.replace({ uri: take.uri }); loaded.current = take.uri; }
        else if (heard.didJustFinish || (heard.duration > 0 && heard.currentTime >= heard.duration - 0.05)) void player.seekTo(0);
        player.play();
    }

    async function keep() {
        if (!take || !mine) return;
        player.pause();
        setPhase('keeping');
        setProblem(null);
        try {
            const { voice } = await keepVoice(take.base64);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onKept(voice);
        } catch (e) {
            setProblem(problemOf(e, L.keepFailed));
            setPhase('idle');
        }
    }

    const recording = phase === 'recording';
    return (
        <View style={{ gap: 14 }}>
            <Text style={[t.bodyS, { color: c.textSecondary }]}>
                {again ? L.introAgain : L.intro} <Text style={{ fontFamily: font.sansSemiBold, color: c.text }}>{L.actItOut}</Text> {L.micTip}
            </Text>
            <View style={s.lines}>
                {L.lines.map((l, i) => (
                    <View key={i} style={s.line}>
                        <Text style={s.mood}>
                            <Text style={{ color: toneColor(VOICE_TONES[i] ?? 'calm', c) }}>{l.mood.toUpperCase()}</Text>
                            <Text style={s.cue}>{` · ${l.cue}`}</Text>
                        </Text>
                        <Text style={[t.bodyM, { color: c.text }]}>{l.text}</Text>
                    </View>
                ))}
            </View>
            {recording ? (
                <Pressable onPress={() => void stop()} accessibilityRole="button" accessibilityLabel={L.stop(clock(secs))}
                    style={({ pressed }) => [s.big, { backgroundColor: c.negativeSoft }, pressed && { opacity: 0.85 }]}>
                    <View style={[s.recDot, { backgroundColor: c.negative }]} />
                    <Text style={[s.bigText, { color: c.negative }]}>{L.stop(clock(secs))}</Text>
                </Pressable>
            ) : (
                <Action icon="mic" label={phase === 'preparing' ? L.preparing : take ? L.recordTake : L.record} busy={phase === 'starting' || phase === 'preparing'}
                    disabled={phase !== 'idle'} variant={take ? 'secondary' : 'primary'} onPress={() => void start()} />
            )}
            {take && !recording ? (
                <>
                    <Action icon={heard.playing ? 'pause' : 'play'} label={heard.playing ? L.pause : `${L.play} · ${formatNumber(Math.round(take.seconds))} s`}
                        variant="secondary" small onPress={hear} disabled={phase !== 'idle'} />
                    <Pressable onPress={() => { void Haptics.selectionAsync(); setMine((m) => !m); }} accessibilityRole="checkbox" accessibilityState={{ checked: mine }}
                        style={s.consent}>
                        <View style={[s.box, mine ? { backgroundColor: c.accent, borderColor: c.accent } : { borderColor: c.borderStrong }]}>
                            {mine ? <Icon name="check" size={14} color={c.onAccent} /> : null}
                        </View>
                        <Text style={[t.bodyS, { color: c.text, flex: 1 }]}>
                            <Text style={{ fontFamily: font.sansSemiBold }}>{L.consentLead}</Text> {L.consent}
                        </Text>
                    </Pressable>
                    <Action icon="check" label={phase === 'keeping' ? L.keeping : L.keep(formatNumber(Math.round(take.seconds)))} busy={phase === 'keeping'}
                        disabled={!mine || phase !== 'idle'} onPress={() => void keep()} />
                </>
            ) : null}
            {onCancel && !recording ? (
                <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
                    <Text style={[t.labelS, { color: c.accentInk }]}>{L.keepOld}</Text>
                </Pressable>
            ) : null}
            <Text style={[t.caption, { color: c.textTertiary }]}>{L.privacy}</Text>
            <ProblemLine problem={problem} />
        </View>
    );
}

// ── Speaking a script ─────────────────────────────────────────────────

function Speak({ story, seconds, voice, script, onScript, onVoiceOver, onRedo, onDeleted }: {
    story: string;
    seconds: number;
    voice: VoiceStatus;
    script: string;
    onScript: (s: string) => void;
    onVoiceOver: (v: VoiceOver) => Promise<void>;
    onRedo: () => void;
    onDeleted: () => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const L = tr.hand.ownVoice;
    const [busy, setBusy] = useState<'writing' | 'speaking' | 'deleting' | null>(null);
    const [problem, setProblem] = useState<Problem>(null);
    const input = useRef<TextInput>(null);
    /** Where the cursor is, for a mood tag. */
    const sel = useRef({ start: script.length, end: script.length });
    /** A voice-over made (a drawing used) that couldn't go on the reel: tried again before making another. */
    const unplaced = useRef<{ script: string; v: VoiceOver } | null>(null);
    const long = spokenSeconds(script);
    // The writer's bounds: 5 to 60 s.
    const fit = Math.max(5, Math.min(60, Math.floor(seconds)));

    /** A mood tag at the cursor, for the words after it. */
    function mood(tag: string) {
        void Haptics.selectionAsync();
        const at = Math.min(sel.current.start, script.length);
        const before = script.slice(0, at);
        const insert = `${before && !/\s$/.test(before) ? ' ' : ''}[${tag}] `;
        const next = `${before}${insert}${script.slice(at).replace(/^\s+/, '')}`.slice(0, MAX_SCRIPT);
        const caret = Math.min(next.length, at + insert.length);
        onScript(next);
        sel.current = { start: caret, end: caret };
        requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelection(caret, caret); });
    }

    async function write() {
        void Haptics.selectionAsync();
        setBusy('writing');
        setProblem(null);
        try {
            const { script: written } = await writeVoiceScript(story, fit);
            const next = written.slice(0, MAX_SCRIPT);
            onScript(next);
            sel.current = { start: next.length, end: next.length };
        } catch (e) {
            setProblem(problemOf(e, L.writeFailed));
        } finally {
            setBusy(null);
        }
    }

    async function speak() {
        Keyboard.dismiss();
        const text = script.trim();
        setBusy('speaking');
        setProblem(null);
        let v = unplaced.current?.script === text ? unplaced.current.v : null;
        try {
            v ??= await makeVoiceOver(text);
        } catch (e) {
            setProblem(problemOf(e, L.speakFailed));
            setBusy(null);
            return;
        }
        try {
            unplaced.current = { script: text, v };
            await onVoiceOver(v);
            unplaced.current = null;
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (e) {
            setProblem(problemOf(e, L.placeFailed));
        } finally {
            setBusy(null);
        }
    }

    function remove() {
        Alert.alert(L.deleteTitle, L.deleteBody, [
            { text: tr.common.cancel, style: 'cancel' },
            {
                text: L.delete, style: 'destructive', onPress: () => {
                    setBusy('deleting');
                    setProblem(null);
                    deleteVoice()
                        .then(() => onDeleted())
                        .catch((e) => { setProblem(problemOf(e, L.deleteFailed)); setBusy(null); });
                },
            },
        ]);
    }

    const over = script.trim() && long > seconds + 1;
    return (
        <View style={{ gap: 12 }}>
            <TextInput
                ref={input}
                value={script}
                onChangeText={onScript}
                onSelectionChange={(e) => { sel.current = e.nativeEvent.selection; }}
                placeholder={L.placeholder(Math.round(fit * WORDS_PER_SECOND), fit)}
                placeholderTextColor={c.textTertiary}
                style={[t.bodyM, s.input]}
                multiline
                maxLength={MAX_SCRIPT}
                editable={busy !== 'writing' && busy !== 'speaking'}
                accessibilityLabel={L.scriptLabel}
            />
            <View style={s.chips} accessibilityLabel={L.mood}>
                <Text style={[t.caption, { color: c.textSecondary }]}>{L.mood}</Text>
                {MOOD_TAGS.map((tag) => (
                    <Pressable key={tag} onPress={() => mood(tag)} disabled={!!busy} accessibilityRole="button"
                        style={({ pressed }) => [s.chip, (pressed || busy) && { opacity: 0.6 }]}>
                        <Text style={s.chipText}>[{tag}]</Text>
                    </Pressable>
                ))}
            </View>
            <Text style={[t.caption, { color: c.textTertiary }]}>{L.tagHint}</Text>
            <View style={s.row}>
                <Action icon="sparkles" label={busy === 'writing' ? L.writing : script.trim() ? L.writeAgain : L.write} busy={busy === 'writing'}
                    variant="secondary" small disabled={!!busy || story.length < 12} onPress={() => void write()} />
                {script.trim() ? (
                    <Text style={[t.caption, { color: over ? c.amber : c.textSecondary, flexShrink: 1 }]}>
                        {L.about(formatNumber(Math.round(long)))}{over ? ` · ${L.tooLong(formatNumber(Math.floor(seconds)))}` : ''}
                    </Text>
                ) : null}
            </View>
            <Action icon="mic" label={busy === 'speaking' ? L.speaking : L.make} busy={busy === 'speaking'}
                disabled={!!busy || script.trim().length < 3} onPress={() => void speak()} />
            <Text style={[t.caption, { color: c.textSecondary }]}>{L.placed}</Text>
            <ProblemLine problem={problem} />
            <View style={s.footer}>
                <Icon name="mic" size={14} color={c.textTertiary} />
                <Text style={[t.caption, { color: c.textTertiary, flex: 1 }]} numberOfLines={2}>
                    {L.yours(formatNumber(Math.round(voice.seconds)), formatDate(voice.at, { month: 'short', day: 'numeric' }))}
                </Text>
                <Pressable onPress={onRedo} disabled={!!busy} hitSlop={8} accessibilityRole="button">
                    <Text style={[t.labelS, { color: c.accentInk }, busy && { opacity: 0.5 }]}>{L.recordAgain}</Text>
                </Pressable>
                <Pressable onPress={remove} disabled={!!busy} hitSlop={8} accessibilityRole="button">
                    {busy === 'deleting' ? <ActivityIndicator size="small" color={c.negative} />
                        : <Text style={[t.labelS, { color: c.negative }, busy && { opacity: 0.5 }]}>{L.delete}</Text>}
                </Pressable>
            </View>
        </View>
    );
}

// ── Pieces ────────────────────────────────────────────────────────────

/** A capsule button that keeps its label beside the spinner while busy: these calls take a few seconds to twenty. */
function Action({ icon, label, onPress, busy = false, disabled = false, variant = 'primary', small = false }: {
    icon: IconName; label: string; onPress: () => void; busy?: boolean; disabled?: boolean; variant?: 'primary' | 'secondary'; small?: boolean;
}) {
    const { c } = useTheme();
    const s = useStyles(makeStyles);
    const fg = variant === 'primary' ? c.onAccent : c.text;
    return (
        <Pressable onPress={onPress} disabled={disabled || busy} accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, busy }}
            style={({ pressed }) => [
                small ? s.small : s.big,
                variant === 'primary' ? { backgroundColor: c.accent } : { backgroundColor: c.raised, borderWidth: 1, borderColor: c.borderStrong },
                disabled && !busy && { opacity: 0.4 }, pressed && { opacity: 0.85 },
            ]}>
            {busy ? <ActivityIndicator size="small" color={fg} /> : <Icon name={icon} size={small ? 16 : 18} color={fg} />}
            <Text style={[small ? s.smallText : s.bigText, { color: fg }]} numberOfLines={1}>{label}</Text>
        </Pressable>
    );
}

function ProblemLine({ problem }: { problem: Problem }) {
    const { c, t } = useTheme();
    if (!problem) return null;
    const color = problem.upgrade ? c.amber : c.negative;
    return (
        <View style={[styles.problem, { backgroundColor: problem.upgrade ? c.amberSoft : c.negativeSoft }]} accessibilityRole="alert">
            <Icon name="alert" size={15} color={color} />
            <Text style={[t.bodyS, { color, flex: 1 }]}>{problem.text}</Text>
        </View>
    );
}

/** The mood labels' colours, as the web has them: calm in the accent, hyped in the win colour, gutted muted, annoyed red. */
function toneColor(tone: VoiceTone, c: Palette): string {
    return tone === 'hyped' ? c.positive : tone === 'gutted' ? c.textSecondary : tone === 'annoyed' ? c.negative : c.accentInk;
}

const styles = StyleSheet.create({
    problem: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: radius.sm },
});

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: {
        backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 6, paddingHorizontal: 20, gap: 8, maxHeight: '100%',
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
    scroll: { flexGrow: 0, flexShrink: 1 },
    body: { gap: 14, paddingBottom: 8 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
    lines: { gap: 10, padding: 14, borderRadius: radius.md, backgroundColor: c.sunken },
    line: { gap: 3 },
    mood: { fontFamily: font.sansSemiBold, fontSize: 11, letterSpacing: 0.5 },
    cue: { fontFamily: font.sansMedium, letterSpacing: 0, color: c.textTertiary },
    big: { height: 50, borderRadius: radius.full, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18 },
    bigText: { fontFamily: font.sansSemiBold, fontSize: 16, flexShrink: 1 },
    small: { height: 38, borderRadius: radius.full, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, alignSelf: 'flex-start' },
    smallText: { fontFamily: font.sansSemiBold, fontSize: 14, flexShrink: 1 },
    recDot: { width: 12, height: 12, borderRadius: 3 },
    consent: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
    input: {
        minHeight: 110, maxHeight: 200, padding: 14, paddingTop: 12, borderRadius: radius.md, backgroundColor: c.sunken,
        color: c.text, textAlignVertical: 'top',
    },
    chips: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
    chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full, borderWidth: 1, borderColor: c.borderStrong },
    chipText: { fontFamily: font.monoMedium, fontSize: 12, color: c.textSecondary },
    footer: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderSubtle },
});
