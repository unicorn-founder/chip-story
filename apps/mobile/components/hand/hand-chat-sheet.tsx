// components/hand/hand-chat-sheet.tsx
//
// The hand chat as a sheet: the player types or dictates the blinds, stacks and
// betting, the answer says what it would change, and Apply puts it into the
// draft (lib/hand/chat.ts checks every edit against the betting replay first).
// Opened from the editor's chat bar and from the reading screen while the
// cards are read.

import React, { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Button, IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';
import { sendChat, type ChatAnswer, type ChatOp, type ChatTurn } from '@/lib/hand/chat';
import { getDraft } from '@/lib/hand/store';
import { t as tr } from '@/lib/i18n';

interface Message { role: 'user' | 'assistant'; text: string; ops?: ChatOp[] | null; problems?: string[]; applied?: boolean }

export function HandChatSheet({ visible, draftId, onApply, onClose }: {
    visible: boolean;
    draftId: string;
    /** Applies the edits to the draft as it is now (the editor through its undo history). */
    onApply: (ops: ChatOp[]) => void;
    onClose: () => void;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const [messages, setMessages] = useState<Message[]>([]);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const scroll = useRef<ScrollView>(null);
    const w = tr.hand.chat;

    async function send() {
        const said = text.trim();
        const d = getDraft(draftId);
        if (!said || busy || !d) return;
        void Haptics.selectionAsync();
        const turns: ChatTurn[] = [...messages.map((m) => ({ role: m.role, text: m.text })), { role: 'user', text: said }];
        setMessages((m) => [...m, { role: 'user', text: said }]);
        setText('');
        setBusy(true);
        let answer: ChatAnswer;
        try {
            answer = await sendChat(d, turns);
        } catch (e) {
            answer = { reply: e instanceof Error ? e.message : w.failed, question: false, ops: null, problems: [] };
        }
        setBusy(false);
        setMessages((m) => [...m, { role: 'assistant', text: answer.reply, ops: answer.ops, problems: answer.problems }]);
    }

    function apply(k: number) {
        const m = messages[k];
        if (!m?.ops || m.applied) return;
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onApply(m.ops);
        setMessages((all) => all.map((x, i) => (i === k ? { ...x, applied: true } : x)));
    }

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
                <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} accessibilityLabel={tr.common.close} />
                <View style={[s.sheet, { paddingBottom: insets.bottom + 12 }]}>
                    <SheetGrabber />
                    <View style={s.head}>
                        <View style={s.badge}><Icon name="sparkles" size={16} color={c.onAccent} /></View>
                        <Text style={[t.titleL, { flex: 1 }]}>{w.entry}</Text>
                        <IconButton icon="close" variant="plain" onPress={onClose} accessibilityLabel={tr.common.close} />
                    </View>
                    <ScrollView
                        ref={scroll}
                        style={{ maxHeight: 380 }}
                        contentContainerStyle={{ gap: 10, paddingBottom: 4 }}
                        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
                        keyboardShouldPersistTaps="handled"
                    >
                        {messages.length === 0 ? <Text style={[t.bodyM, { color: c.textSecondary }]}>{w.intro}</Text> : null}
                        {messages.map((m, k) => (m.role === 'user' ? (
                            <View key={k} style={[s.bubble, s.mine]}><Text style={[t.bodyM, { color: c.onAccent }]}>{m.text}</Text></View>
                        ) : (
                            <View key={k} style={[s.bubble, s.theirs]}>
                                <Text style={t.bodyM}>{m.text}</Text>
                                {m.problems?.length && !m.ops ? (
                                    <View style={{ gap: 2 }}>
                                        <Text style={[t.bodyS, { color: c.negative }]}>{w.refused}</Text>
                                        {m.problems.map((p, i) => <Text key={i} style={[t.bodyS, { color: c.textSecondary }]}>· {p}</Text>)}
                                    </View>
                                ) : null}
                                {m.ops ? (
                                    <Button
                                        label={m.applied ? w.applied : w.apply}
                                        icon={m.applied ? 'check' : undefined}
                                        size="sm"
                                        variant={m.applied ? 'secondary' : 'primary'}
                                        disabled={m.applied}
                                        onPress={() => apply(k)}
                                        style={{ alignSelf: 'flex-start' }}
                                    />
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
                    <View style={s.inputRow}>
                        <TextInput
                            value={text}
                            onChangeText={setText}
                            placeholder={w.placeholder}
                            placeholderTextColor={c.textTertiary}
                            style={[t.bodyM, s.input]}
                            multiline
                            autoFocus
                            accessibilityLabel={w.placeholder}
                        />
                        <IconButton icon="send" variant="accent" onPress={() => void send()} accessibilityLabel={w.send} />
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: {
        backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 10, paddingHorizontal: 20, gap: 14,
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    badge: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
    bubble: { maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg, gap: 10 },
    mine: { alignSelf: 'flex-end', backgroundColor: c.accent, borderBottomRightRadius: radius.xs },
    theirs: { alignSelf: 'flex-start', backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, borderBottomLeftRadius: radius.xs },
    inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
    input: {
        flex: 1, minHeight: 44, maxHeight: 120, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11,
        borderRadius: radius.lg, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle, color: c.text,
    },
});
