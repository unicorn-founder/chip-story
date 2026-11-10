// components/hand/brand-chat-sheet.tsx
//
// Profile → Your brand: designing the end card by chat ("make it a high roller
// Vegas night, gold and black"). The answer changes the profile being edited at
// once — template, call to action, line, colours, a background drawn with Nano
// Banana (lib/hand/end-card-chat) — shown on the preview at the top, as change
// rows with one Undo, like the hand chat. Nothing is kept until the screen's
// Save.
// Full screen, with See it to step out and look, as in the hand chat.

import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { font, radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';
import { SheetModal } from '@/components/cs/sheet-modal';
import { ChatPeek } from '@/components/hand/chat-peek';
import { SeeIt } from '@/components/hand/hand-chat-sheet';
import { Preview } from '@/components/hand/creator-form';
import { animateEndCardArt, applyEndCard, changesAnything, drawEndCardArt, endCardRows, sendBrandChat, type BrandTurn } from '@/lib/hand/end-card-chat';
import { cleanHandle, type CreatorProfile } from '@/lib/hand/creator';
import type { ReelStyle } from '@/lib/hand/style';
import { t as tr } from '@/lib/i18n';

interface Message {
    role: 'user' | 'assistant';
    text: string;
    changes?: { title: string; detail: string }[];
    before?: CreatorProfile;
    after?: CreatorProfile;
    undone?: boolean;
    failed?: string;
}

export function BrandChatSheet({ visible, value, onChange, background, reelStyle, onClose, editor = false }: {
    visible: boolean;
    /** The profile being edited on the screen. */
    value: CreatorProfile;
    onChange: (next: CreatorProfile) => void;
    background: string | null;
    reelStyle?: ReelStyle;
    onClose: () => void;
    /** In the end card editor: also music, sounds and animations, and the editor's Save keeps it. */
    editor?: boolean;
}) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    const [messages, setMessages] = useState<Message[]>([]);
    const [suggestions, setSuggestions] = useState<string[]>([]);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const [drawing, setDrawing] = useState(false);
    const [animating, setAnimating] = useState(false);
    // The message whose changes the player stepped out to see (ChatPeek).
    const [peek, setPeek] = useState<number | null>(null);
    const scroll = useRef<ScrollView>(null);
    const input = useRef<TextInput>(null);
    // The latest profile, so an answer applies to what's on screen when it lands.
    const current = useRef(value);
    current.current = value;
    const w = tr.hand.brandChat;

    async function send(said = text.trim()) {
        if (!said || busy) return;
        void Haptics.selectionAsync();
        const turns: BrandTurn[] = [...messages.map((m) => ({ role: m.role, text: m.text })), { role: 'user', text: said }];
        setMessages((m) => [...m, { role: 'user', text: said }]);
        setText('');
        setSuggestions([]);
        setBusy(true);
        let msg: Message;
        try {
            const answer = await sendBrandChat(current.current, turns);
            let ch = answer.change;
            let failed: string | undefined;
            if (ch.art) {
                setDrawing(true);
                try { ch = await drawEndCardArt(ch); } catch (e) { failed = e instanceof Error ? e.message : tr.hand.chat.drawFailed; }
                setDrawing(false);
            }
            // Bringing the background to life, on the art as this change leaves it.
            if (ch.bgAnimate && ch.bgAnimate !== 'none') {
                setAnimating(true);
                try { ch = await animateEndCardArt(applyEndCard(current.current, ch) ?? current.current, ch); } catch (e) { failed = e instanceof Error ? e.message : tr.hand.endCard.bg.failed; }
                setAnimating(false);
            }
            const before = current.current;
            const after = changesAnything(ch) ? applyEndCard(before, ch) : null;
            if (after) {
                onChange(after);
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            }
            msg = { role: 'assistant', text: answer.reply, failed, ...(after ? { changes: endCardRows(ch), before, after } : {}) };
            setSuggestions(answer.suggestions);
        } catch (e) {
            msg = { role: 'assistant', text: e instanceof Error ? e.message : tr.hand.chat.failed };
        }
        setBusy(false);
        setMessages((m) => [...m, msg]);
    }

    function undo(k: number) {
        const m = messages[k];
        if (!m?.before) return;
        void Haptics.selectionAsync();
        onChange(m.before);
        setMessages((all) => all.map((x, i) => (i === k ? { ...x, undone: true } : x)));
    }

    function prefill(start: string) {
        void Haptics.selectionAsync();
        setText(start);
        input.current?.focus();
    }

    const chips = messages.length === 0 ? (editor ? w.editorStarters : w.starters).map((x) => ({ label: x.label, text: x.text })) : suggestions.map((x) => ({ label: x, text: x }));
    const shown: CreatorProfile = { ...value, handle: cleanHandle(value.handle) || tr.hand.creator.sampleHandle };

    const close = () => { setPeek(null); onClose(); };
    const peeked = peek !== null ? messages[peek] : undefined;
    const undoable = (m: Message) => !m.undone && !!m.after && value === m.after;

    return (
        <>
        <SheetModal visible={visible && peek === null} onClose={close} onShown={() => { if (!messages.length) input.current?.focus(); }} avoidKeyboard style={{ paddingTop: insets.top + 8 }}>
            <View style={[s.sheet, { flex: 1, paddingBottom: insets.bottom + 12 }]}>
                <SheetGrabber />
                <View style={s.head}>
                    <Icon name="sparkles" size={18} color={c.text} />
                    <Text style={[t.titleM, { flex: 1 }]} numberOfLines={1}>{w.title}</Text>
                    <IconButton icon="close" variant="plain" size={36} onPress={close} accessibilityLabel={tr.common.close} />
                </View>
                <View style={s.previewRow}>
                    <Preview creator={shown} width={92} background={background} reelStyle={reelStyle} />
                    <Text style={[t.bodyS, { color: c.textSecondary, flex: 1 }]}>{editor ? w.editorIntro : w.intro}</Text>
                </View>
                <ScrollView
                    ref={scroll}
                    style={{ flex: 1 }}
                    contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', gap: 10, paddingBottom: 4 }}
                    onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
                    keyboardShouldPersistTaps="handled"
                >
                    {messages.map((m, k) => (m.role === 'user' ? (
                        <View key={k} style={[s.bubble, s.mine]}><Text style={[t.bodyM, { color: c.onAccent }]}>{m.text}</Text></View>
                    ) : (
                        <View key={k} style={{ gap: 6, alignSelf: 'flex-start', maxWidth: '88%' }}>
                            <View style={[s.bubble, s.theirs]}><Text style={t.bodyM}>{m.text}</Text></View>
                            {m.changes?.map((ch, i) => (
                                <View key={i} style={[s.change, m.undone && { opacity: 0.45 }]}>
                                    <View style={[s.dot, { backgroundColor: m.undone ? c.textTertiary : c.positive }]} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={s.changeTitle} numberOfLines={1}>{ch.title}</Text>
                                        {ch.detail ? <Text style={s.changeDetail} numberOfLines={2}>{ch.detail}</Text> : null}
                                    </View>
                                </View>
                            ))}
                            {m.failed ? <Text style={[t.bodyS, { color: c.negative }]}>{m.failed}</Text> : null}
                            {m.changes?.length ? (
                                <View style={s.after}>
                                    {!m.undone ? <SeeIt onPress={() => { void Haptics.selectionAsync(); setPeek(k); }} /> : null}
                                    {m.undone ? <Text style={[s.undoText, { color: c.textTertiary }]}>{tr.hand.chat.undone}</Text>
                                        : undoable(m) ? (
                                            <Pressable onPress={() => undo(k)} hitSlop={8} accessibilityRole="button" style={s.undo}>
                                                <Icon name="undo" size={14} color={c.accentInk} />
                                                <Text style={[s.undoText, { color: c.accentInk }]}>{tr.hand.chat.undo}</Text>
                                            </Pressable>
                                        ) : null}
                                </View>
                            ) : null}
                        </View>
                    )))}
                    {busy ? (
                        <View style={[s.bubble, s.theirs, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                            <ActivityIndicator size="small" color={c.accentInk} />
                            <Text style={[t.bodyM, { color: c.textSecondary }]}>{animating ? tr.hand.endCard.bg.working : drawing ? tr.hand.chat.drawing : tr.hand.chat.thinking}</Text>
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
                        accessibilityLabel={w.placeholder}
                    />
                    <Pressable onPress={() => void send()} disabled={!text.trim() || busy} accessibilityRole="button" accessibilityLabel={tr.hand.chat.send}
                        style={({ pressed }) => [s.send, (!text.trim() || busy) && { opacity: 0.4 }, pressed && { opacity: 0.8 }]}>
                        <Icon name="send" size={17} color={c.onAccent} />
                    </Pressable>
                </View>
                <Text style={[t.caption, { color: c.textTertiary, textAlign: 'center' }]}>{editor ? w.editorSaveNote : w.saveNote}</Text>
            </View>
        </SheetModal>
        {visible && peeked ? (
            <ChatPeek changes={(peeked.changes ?? []).map((x) => x.title)} onBack={() => setPeek(null)}
                onUndo={undoable(peeked) ? () => undo(peek!) : undefined} onClose={close} />
        ) : null}
        </>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: { backgroundColor: c.surface, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingTop: 6, paddingHorizontal: 20, gap: 12 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
    previewRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    bubble: { maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 11, borderRadius: radius.lg, gap: 10 },
    mine: { alignSelf: 'flex-end', maxWidth: '75%', backgroundColor: c.accent, borderBottomRightRadius: radius.xs },
    theirs: { alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong, borderBottomLeftRadius: radius.xs },
    change: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: radius.sm, backgroundColor: c.raised },
    dot: { width: 8, height: 8, borderRadius: 4 },
    changeTitle: { fontFamily: font.sansSemiBold, fontSize: 13, lineHeight: 16, color: c.text },
    changeDetail: { fontFamily: font.sansMedium, fontSize: 12, lineHeight: 16, color: c.textTertiary },
    undo: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    after: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    undoText: { fontFamily: font.sansSemiBold, fontSize: 13 },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.full, borderWidth: 1, borderColor: c.borderStrong },
    chipText: { fontFamily: font.sansMedium, fontSize: 13, color: c.textSecondary },
    field: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 6, paddingLeft: 14, borderRadius: 23, backgroundColor: c.sunken },
    input: { flex: 1, minHeight: 34, maxHeight: 120, paddingTop: 7, paddingBottom: 7, color: c.text },
    send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent },
});
