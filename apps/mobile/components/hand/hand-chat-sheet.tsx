// components/hand/hand-chat-sheet.tsx
//
// The hand chat as a sheet ("Bring the reel to life", Figma HC 3–5): the player
// types or dictates the blinds, stacks and betting, and what replays cleanly
// (lib/hand/chat.ts) goes into the draft at once, listed as change rows with
// one Undo. When it doesn't add up the answer asks, with the likely answers to
// tap, and nothing changes until the player says. Opened from the editor's
// button on the stage and from the reading screen while the cards are read.

import React, { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { font, radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';
import { changesOf, sendChat, type ChatAnswer, type ChatChange, type ChatOp, type ChatTurn } from '@/lib/hand/chat';
import { rankLabel, suitSymbol, type CardCode } from '@/lib/hand/cards';
import { getDraft, useDraft, type HandDraft } from '@/lib/hand/store';
import { t as tr } from '@/lib/i18n';
import { playerName } from '@/lib/i18n/hand/names';
import { poker } from '@/lib/i18n/poker';

interface Message {
    role: 'user' | 'assistant';
    text: string;
    question?: boolean;
    headline?: string;
    choices?: string[];
    problems?: string[];
    /** What went into the draft, and the draft on either side of it for Undo. */
    changes?: ChatChange[];
    before?: HandDraft;
    after?: HandDraft;
    undone?: boolean;
}

export function HandChatSheet({ visible, draftId, onApply, onRestore, onClose }: {
    visible: boolean;
    draftId: string;
    /** Applies the edits to the draft as it is now (the editor through its undo history). */
    onApply: (ops: ChatOp[]) => void;
    /** Puts back the draft from before a message's edits: its Undo. */
    onRestore: (before: HandDraft) => void;
    onClose: () => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const { height: SH } = useWindowDimensions();
    const live = useDraft(draftId);
    const [messages, setMessages] = useState<Message[]>([]);
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const scroll = useRef<ScrollView>(null);
    const input = useRef<TextInput>(null);
    const w = tr.hand.chat;

    async function send(said = text.trim()) {
        const d = getDraft(draftId);
        if (!said || busy || !d) return;
        void Haptics.selectionAsync();
        const turns: ChatTurn[] = [...messages.map((m) => ({ role: m.role, text: m.text })), { role: 'user', text: said }];
        setMessages((m) => [...m, { role: 'user', text: said }]);
        setText('');
        setSuggestions([]);
        setBusy(true);
        let answer: ChatAnswer;
        try {
            answer = await sendChat(d, turns);
        } catch (e) {
            answer = { reply: e instanceof Error ? e.message : w.failed, question: false, choices: [], suggestions: [], ops: null, problems: [] };
        }
        setBusy(false);
        // Clean edits go in straight away, against the draft as it is now: a card read may have landed meanwhile.
        let applied: Pick<Message, 'changes' | 'before' | 'after'> = {};
        const before = getDraft(draftId);
        if (answer.ops && before) {
            onApply(answer.ops);
            const after = getDraft(draftId);
            if (after && after !== before) {
                applied = { changes: changesOf(before, after, answer.ops), before, after };
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            }
        }
        setMessages((m) => [...m, {
            role: 'assistant', text: answer.reply, question: answer.question, headline: answer.headline,
            choices: answer.choices, problems: answer.ops ? [] : answer.problems, ...applied,
        }]);
        setSuggestions(answer.suggestions);
    }

    function undo(k: number) {
        const m = messages[k];
        if (!m?.before) return;
        void Haptics.selectionAsync();
        onRestore(m.before);
        setMessages((all) => all.map((x, i) => (i === k ? { ...x, undone: true } : x)));
    }

    /** A chip's text into the field, to finish and send. */
    function prefill(start: string) {
        void Haptics.selectionAsync();
        setText(start);
        input.current?.focus();
    }

    const last = messages.length - 1;
    // Undo only while the draft is still the one that message left: nothing changed it since.
    const undoable = (m: Message) => !!m.after && !m.undone && live === m.after;
    const chips = messages.length === 0 ? w.starters.map((x) => ({ label: x.label, text: x.text })) : suggestions.map((x) => ({ label: x, text: x }));

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            {/* With the keyboard up the thread gives way, so the header stays below the status bar. */}
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end', paddingTop: insets.top + 8 }}>
                <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} accessibilityLabel={tr.common.close} />
                <View style={[s.sheet, { maxHeight: '100%', paddingBottom: insets.bottom + 12 }]}>
                    <SheetGrabber />
                    <View style={s.head}>
                        <Icon name="sparkles" size={18} color={c.text} />
                        <Text style={[t.titleM, { flex: 1 }]} numberOfLines={1}>{w.entry}</Text>
                        <IconButton icon="close" variant="plain" size={36} onPress={onClose} accessibilityLabel={tr.common.close} />
                    </View>
                    <ScrollView
                        ref={scroll}
                        style={{ maxHeight: Math.min(380, SH * 0.42), flexShrink: 1, flexGrow: 0 }}
                        contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', gap: 10, paddingBottom: 4 }}
                        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
                        keyboardShouldPersistTaps="handled"
                    >
                        {messages.length === 0 && live ? <Intro draft={live} /> : null}
                        {messages.map((m, k) => (m.role === 'user' ? (
                            <View key={k} style={[s.bubble, s.mine]}><Text style={[t.bodyM, { color: c.onAccent }]}>{m.text}</Text></View>
                        ) : (
                            <View key={k} style={{ gap: 6, alignSelf: 'flex-start', maxWidth: '88%' }}>
                                {m.question && (m.headline || m.choices?.length) ? (
                                    <View style={s.ask}>
                                        {m.headline ? <Text style={s.askTitle}>{m.headline}</Text> : null}
                                        <Text style={[t.bodyS, { color: c.textSecondary }]}>{m.text}</Text>
                                        {m.choices?.length ? (
                                            <View style={s.choices}>
                                                {m.choices.map((choice, i) => (
                                                    <Pressable key={i} disabled={k !== last || busy} onPress={() => void send(choice)} accessibilityRole="button"
                                                        style={({ pressed }) => [s.choice, i === 0 ? s.choiceMain : s.choiceOther, (k !== last) && { opacity: 0.45 }, pressed && { opacity: 0.8 }]}>
                                                        <Text style={[s.choiceText, { color: i === 0 ? c.onAccent : c.text }]}>{choice}</Text>
                                                    </Pressable>
                                                ))}
                                            </View>
                                        ) : null}
                                    </View>
                                ) : (
                                    <View style={[s.bubble, s.theirs]}>
                                        <Text style={t.bodyM}>{m.text}</Text>
                                        {m.problems?.length ? (
                                            <View style={{ gap: 2 }}>
                                                <Text style={[t.bodyS, { color: c.negative }]}>{w.refused}</Text>
                                                {m.problems.map((p, i) => <Text key={i} style={[t.bodyS, { color: c.textSecondary }]}>· {p}</Text>)}
                                            </View>
                                        ) : null}
                                    </View>
                                )}
                                {m.changes?.map((ch, i) => (
                                    <View key={i} style={[s.change, m.undone && { opacity: 0.45 }]}>
                                        <View style={[s.dot, { backgroundColor: m.undone ? c.textTertiary : c.positive }]} />
                                        <View style={{ flex: 1 }}>
                                            <Text style={s.changeTitle} numberOfLines={1}>{ch.title}</Text>
                                            {ch.detail ? <Text style={s.changeDetail} numberOfLines={2}>{ch.detail}</Text> : null}
                                        </View>
                                    </View>
                                ))}
                                {m.undone ? <Text style={[s.undoText, { color: c.textTertiary }]}>{w.undone}</Text>
                                    : undoable(m) ? (
                                        <Pressable onPress={() => undo(k)} hitSlop={8} accessibilityRole="button" style={s.undo}>
                                            <Icon name="undo" size={14} color={c.accentInk} />
                                            <Text style={[s.undoText, { color: c.accentInk }]}>{w.undo}</Text>
                                        </Pressable>
                                    ) : null}
                            </View>
                        )))}
                        {busy ? (
                            <View style={[s.bubble, s.theirs, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                                <ActivityIndicator size="small" color={c.accentInk} />
                                <Text style={[t.bodyM, { color: c.textSecondary }]}>{w.thinking}</Text>
                            </View>
                        ) : null}
                    </ScrollView>
                    {chips.length && !busy ? (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }} style={{ flexGrow: 0, flexShrink: 0 }}>
                            {chips.map((x, i) => (
                                <Pressable key={i} onPress={() => prefill(x.text)} accessibilityRole="button" style={({ pressed }) => [s.chip, pressed && { opacity: 0.7 }]}>
                                    <Text style={s.chipText}>{x.label}</Text>
                                </Pressable>
                            ))}
                        </ScrollView>
                    ) : null}
                    <View style={s.field}>
                        <TextInput
                            ref={input}
                            value={text}
                            onChangeText={setText}
                            placeholder={w.placeholder}
                            placeholderTextColor={c.textTertiary}
                            style={[t.bodyM, s.input]}
                            multiline
                            autoFocus
                            accessibilityLabel={w.placeholder}
                        />
                        <Pressable onPress={() => void send()} disabled={!text.trim() || busy} accessibilityRole="button" accessibilityLabel={w.send}
                            style={({ pressed }) => [s.send, (!text.trim() || busy) && { opacity: 0.4 }, pressed && { opacity: 0.8 }]}>
                            <Icon name="send" size={17} color={c.onAccent} />
                        </Pressable>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

// U+FE0E keeps ♥ and ♦ from turning into emoji.
const cardText = (x: CardCode | null) => (x ? `${rankLabel(x)}${suitSymbol(x)}\uFE0E` : '?');

/** The empty chat: how to tell it, an example, and what the video already gave. */
function Intro({ draft }: { draft: HandDraft }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const w = tr.hand.chat;
    const tags = [
        ...draft.players.filter((p) => p.cards.some(Boolean)).map((p) => `${p.me ? poker.you : playerName(p.name)} · ${p.cards.map(cardText).join(' ')}`),
        ...(draft.board.some(Boolean) ? [`${w.changes.board} · ${draft.board.filter(Boolean).map(cardText).join(' ')}`] : []),
    ];
    return (
        <View style={{ gap: 12 }}>
            <View style={{ gap: 6 }}>
                <Text style={t.titleM}>{w.introTitle}</Text>
                <Text style={[t.bodyS, { color: c.textSecondary }]}>{w.introBody}</Text>
            </View>
            <View style={s.example}>
                <Text style={[t.overline, { color: c.textTertiary }]}>{w.example}</Text>
                <Text style={[t.labelM, { color: c.text }]}>{w.exampleText}</Text>
            </View>
            {tags.length ? (
                <View style={{ gap: 6 }}>
                    <Text style={[t.overline, { color: c.textTertiary }]}>{w.alreadyRead}</Text>
                    <View style={s.tags}>
                        {tags.map((x, i) => <View key={i} style={s.tag}><Text style={s.tagText}>{x}</Text></View>)}
                    </View>
                </View>
            ) : null}
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: {
        backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 6, paddingHorizontal: 20, gap: 12,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
    bubble: { maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 11, borderRadius: radius.lg, gap: 10 },
    mine: { alignSelf: 'flex-end', maxWidth: '75%', backgroundColor: c.accent, borderBottomRightRadius: radius.xs },
    theirs: { alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong, borderBottomLeftRadius: radius.xs },
    ask: { padding: 14, paddingVertical: 12, gap: 8, borderRadius: radius.md, borderWidth: 1.5, borderColor: c.amber, backgroundColor: c.surface },
    askTitle: { fontFamily: font.sansSemiBold, fontSize: 15, lineHeight: 19, color: c.text },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 2 },
    choice: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.full },
    choiceMain: { backgroundColor: c.accent },
    choiceOther: { borderWidth: 1, borderColor: c.borderStrong },
    choiceText: { fontFamily: font.sansSemiBold, fontSize: 13 },
    change: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: radius.sm, backgroundColor: c.raised },
    dot: { width: 8, height: 8, borderRadius: 4 },
    changeTitle: { fontFamily: font.sansSemiBold, fontSize: 13, lineHeight: 16, color: c.text },
    changeDetail: { fontFamily: font.sansMedium, fontSize: 12, lineHeight: 16, color: c.textTertiary },
    undo: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
    undoText: { fontFamily: font.sansSemiBold, fontSize: 13 },
    example: { gap: 6, paddingVertical: 12, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: c.raised },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    tag: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.full, backgroundColor: c.accentSoft },
    tagText: { fontFamily: font.sansMedium, fontSize: 12, color: c.accentInk },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.full, borderWidth: 1, borderColor: c.borderStrong },
    chipText: { fontFamily: font.sansMedium, fontSize: 13, color: c.textSecondary },
    field: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 6, paddingLeft: 14, borderRadius: 23, backgroundColor: c.sunken },
    input: { flex: 1, minHeight: 34, maxHeight: 120, paddingTop: 7, paddingBottom: 7, color: c.text },
    send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
});
