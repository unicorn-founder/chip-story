// components/hand/check-read.tsx
//
// Hand reel — check the read (Figma "v3 · Hand — check the read" 325:3048, and
// "…changing a card" 327:3063): the clip, played here rather than in Photos,
// with what the read went by, set out for a poker player rather than as a log.
//
//   - The clip fills its card with our own controls (components/hand/clip-player),
//     and under it the frames themselves are the scrubber, with a dot over each
//     moment the read found: green once its cards are all checked, amber until.
//   - One chip per moment (each hand turned face up, the flop, the turn, the
//     river). The selected one opens below as one card: its cards large, the
//     unsure ones ringed, and why the reader was unsure in one sentence of its
//     own (English) notes, with the frames it names as jumps.
//   - Tapping a card changes it right here: the clip jumps to where it's seen
//     and the card picker docks under it, undimmed, so the card can be read off
//     the frame. "Next card to check" walks through every card still unsure;
//     with none left it reads "Looks right" and goes back.
//   - An opponent's hand can be marked mucked from the picker: face down on the
//     reel, nothing left to check. Picking a card for it shows it again.
//
// The cards are the draft's, so a change shows at once and carries on to the
// fix-up and the editor. Full screen at app/hand/review, from "Watch the clip"
// on the reading and fix-up screens; in a sheet (CheckReadSheet) from the
// editor's Cards tool, where each change is one of the editor's undo steps.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVideoPlayer } from 'expo-video';
import { font, radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { SheetGrabber, StatePanel } from '@/components/cs/layout';
import { SheetModal } from '@/components/cs/sheet-modal';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { CardPickerPanel } from '@/components/hand/card-picker-sheet';
import { ClipPlayer, FrameScrubber, useClipClock } from '@/components/hand/clip-player';
import { HAND_ROUTES } from '@/lib/hand/routes';
import type { CardCode } from '@/lib/hand/equity';
import { setSlot, slotCard, updateHandDraft, useHandDraft, usedCards, type HandDraft, type RunoutResult, type Slot } from '@/lib/hand/store';
import { clock } from '@/lib/hand/timeline';
import { formatDate, lang, t as tr } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';
import { playerName } from '@/lib/i18n/hand/names';

const copy = tr.hand.review;
/** The top bar, the scrubber and the chips, for fitting the clip above the docked picker. */
const TOP_H = 56;
const SCRUB_H = 54;
const CHIPS_H = 36;
const GAP = 12;
/** In the sheet: the gap above it, and its grabber with the space around it. */
const SHEET_TOP = 8;
const GRABBER_H = 17;

type At = { frame: number; t: number };
/** `mucked`: the hand is marked face down, so its cards are nothing to check. */
type MomentCard = { code: CardCode | null; sure: boolean; mucked: boolean; slot: Slot };

interface Moment {
    key: string;
    title: string;
    /** A street is dealt, a hand is shown. */
    street: boolean;
    /** Where the read saw it; null when it never did. */
    at: At | null;
    /** The draft's cards for it now (the read's, as the user has corrected them), each with its slot. */
    cards: MomentCard[];
}

const isChecked = (c: MomentCard) => c.mucked || (!!c.code && c.sure);
const toCheck = (m: Moment) => m.cards.filter((c) => !isChecked(c)).length;
const sameSlot = (a: Slot, b: Slot) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Each hand turned face up and each street, in the order the clip shows them;
 * what was never seen last. Hands map to seats as lib/hand/store applyResult
 * placed them: near is seat 0, far seat 1, the others seats 2 and up.
 */
function momentsOf(d: HandDraft, r: RunoutResult): Moment[] {
    const me = d.players[0];
    const name = (i: number) => {
        const p = d.players[i];
        if (i === 0) return me?.me ? tr.hand.me : playerName(p?.name ?? '');
        return d.players.length > 2 || !me?.me ? playerName(p?.name ?? '') : tr.hand.opponent;
    };
    const seat = (i: number): MomentCard[] => [0, 1].map((index) => ({
        code: d.players[i]?.cards[index] ?? null, sure: !!d.players[i]?.sure[index], mucked: !!d.players[i]?.unknown, slot: { kind: 'player', seat: i, index },
    }));
    const board = (from: number, to: number): MomentCard[] => Array.from({ length: to - from }, (_, k) => from + k)
        .map((index) => ({ code: d.board[index] ?? null, sure: !!d.boardSure[index], mucked: false, slot: { kind: 'board', index } }));
    // A street already on the table when the clip starts has no reveal: it shows from the first frame.
    const dealt = (at: At | null, from: number, to: number) => at ?? (r.board.slice(from, to).some(Boolean) ? { frame: 0, t: 0 } : null);
    const list: Moment[] = [
        { key: 'near', title: name(0), street: false, at: r.shown.near, cards: seat(0) },
        { key: 'far', title: name(1), street: false, at: r.shown.far, cards: seat(1) },
        ...(r.others ?? []).map((o, k) => ({ key: `other-${k}`, title: name(k + 2), street: false, at: o.shown, cards: seat(k + 2) })),
        { key: 'flop', title: poker.flop, street: true, at: dealt(r.reveals.flop, 0, 3), cards: board(0, 3) },
        { key: 'turn', title: poker.turn, street: true, at: dealt(r.reveals.turn, 3, 4), cards: board(3, 4) },
        { key: 'river', title: poker.river, street: true, at: dealt(r.reveals.river, 4, 5), cards: board(4, 5) },
    ];
    return list.sort((a, b) => (a.at?.t ?? Infinity) - (b.at?.t ?? Infinity));
}

/** The frames a sentence names ("frame 84", "frames 108, 124 and 126", "frames 66-81": both ends), once each. */
function framesNamed(text: string, count: number): number[] {
    const out = new Set<number>();
    for (const m of text.matchAll(/\bframes?\s+(\d+(?:\s*(?:[-–]|,|and|&)\s*\d+)*)/gi)) {
        for (const n of m[1].matchAll(/\d+/g)) out.add(Number(n[0]));
    }
    return [...out].filter((f) => f >= 0 && f < count);
}

/**
 * Why the reader was unsure about a moment, in one sentence of its own notes
 * (English): the one that names that moment most specifically, ideally with the
 * frames it looked at. The last note is its closest look, so it's tried first.
 */
function whyUnsure(notes: string[], m: Moment): string | null {
    const words: RegExp[] = m.street ? [new RegExp(`\\b${m.key}\\b`, 'i'), /\bboard\b/i]
        : m.key === 'near' ? [/\bnear\b/i, /\byour (hand|cards)\b/i] : m.key === 'far' ? [/\bfar\b/i, /\bopponent/i] : [/\bthird\b|\bother\b/i];
    for (const note of [...notes].reverse()) {
        let best: { text: string; score: number } | null = null;
        for (const sentence of note.split(/(?<=[.!?])\s+/)) {
            if (!words.some((w) => w.test(sentence))) continue;
            const score = (words[0].test(sentence) ? 2 : 1) + (/\bframes?\s+\d/i.test(sentence) ? 1 : 0);
            if (!best || score > best.score) best = { text: sentence.trim(), score };
        }
        if (best) return best.text;
    }
    return null;
}

/** Check the read in a tall sheet over the editor. */
export function CheckReadSheet({ visible, onClose, apply }: {
    visible: boolean;
    onClose: () => void;
    /** Makes a change to the draft: the editor's, so it's one undo step. */
    apply: (fn: (x: HandDraft) => HandDraft) => void;
}) {
    const insets = useSafeAreaInsets();
    return (
        <SheetModal visible={visible} onClose={onClose} style={{ paddingTop: insets.top + SHEET_TOP }}>
            <CheckRead sheet onClose={onClose} apply={apply} />
        </SheetModal>
    );
}

export function CheckRead({ onClose, sheet = false, apply }: {
    /** Back where it was opened from: the "Looks right" at the end too. */
    onClose: () => void;
    /** In CheckReadSheet rather than full screen: a grabber and a close button instead of back. */
    sheet?: boolean;
    /** Makes a change to the draft; the draft store's own update when left out. */
    apply?: (fn: (x: HandDraft) => HandDraft) => void;
}) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const d = useHandDraft();
    const player = useVideoPlayer(d?.clip.uri ?? null, (p) => { p.loop = false; });
    const duration = d?.clip.duration ?? 0;
    const clipClock = useClipClock(player, duration);
    const scroll = useRef<ScrollView>(null);
    const [selKey, setSelKey] = useState<string | null>(null);
    /** The card being changed, and where its moment is in the clip. */
    const [editing, setEditing] = useState<{ slot: Slot; at: number | null } | null>(null);
    const [pickerH, setPickerH] = useState(420);

    const r = d?.read.result ?? null;
    const frames = d?.frames ?? null;
    const moments = useMemo(() => (d && r ? momentsOf(d, r) : []), [d, r]);
    const selected = moments.find((m) => m.key === selKey) ?? moments.find((m) => toCheck(m) > 0) ?? moments[0] ?? null;

    // Open on the first moment still to check, with the clip on its frame.
    const opened = useRef(false);
    useEffect(() => {
        if (opened.current || !selected) return;
        opened.current = true;
        setSelKey(selected.key);
        if (selected.at) clipClock.seek(selected.at.t);
    }, [selected, clipClock]);

    if (!d) {
        return (
            <View style={[s.container, { justifyContent: 'center', paddingTop: insets.top }]}>
                <StatePanel title={tr.hand.noHand} body={tr.hand.noHandBody} actionLabel={tr.hand.pickClip} onAction={() => router.replace(HAND_ROUTES.pick)} />
            </View>
        );
    }

    const all = moments.flatMap((m) => m.cards);
    const checkedCount = all.filter(isChecked).length;
    const fps = frames?.fps ?? 6;

    const select = (m: Moment) => {
        setSelKey(m.key);
        if (m.at) clipClock.seek(m.at.t);
    };
    /** Changes a card: the clip goes to where it's seen, the picker docks under it. */
    const edit = (m: Moment, slot: Slot) => {
        setSelKey(m.key);
        if (m.at) clipClock.seek(m.at.t);
        setEditing({ slot, at: m.at?.t ?? null });
        scroll.current?.scrollTo({ y: 0, animated: true });
    };
    const change = (fn: (x: HandDraft) => HandDraft) => (apply ? apply(fn) : updateHandDraft(fn, d.id));
    const pick = (card: CardCode) => {
        if (!editing) return;
        change((x) => setSlot(x, editing.slot, card));
        setEditing(null);
    };
    /** Face down on the reel, with nothing left to check; picking a card for it shows it again (setSlot). */
    const muck = (seat: number) => {
        change((x) => ({ ...x, players: x.players.map((p, i) => (i === seat ? { ...p, unknown: true, cards: [null, null], sure: [false, false] } : p)) }));
        setEditing(null);
    };
    /** The next card still to check, from the selected moment on; none left, back to where the user came from. */
    const next = () => {
        const from = Math.max(0, moments.findIndex((m) => m.key === selected?.key));
        for (const m of [...moments.slice(from), ...moments.slice(0, from)]) {
            const card = m.cards.find((x) => !isChecked(x));
            if (card) { edit(m, card.slot); return; }
        }
        onClose();
    };

    const editMoment = editing ? moments.find((m) => m.cards.some((x) => sameSlot(x.slot, editing.slot))) ?? null : null;
    const editIndex = editMoment && editing ? editMoment.cards.findIndex((x) => sameSlot(x.slot, editing.slot)) : -1;
    const editTitle = editMoment ? (editMoment.cards.length > 1 ? tr.reel.slot.title(editMoment.title, tr.reel.slot.card(editIndex + 1)) : editMoment.title) : '';

    // The clip as the design has it; with the picker docked, small enough that the clip, the frames and the chips stay above it.
    const clipH = Math.max(200, Math.min(280, height * 0.29));
    // The height from the top bar down: the screen's below the status bar, or the sheet's below its grabber.
    const room = height - insets.top - (sheet ? SHEET_TOP + GRABBER_H : 0);
    const shownH = editing
        ? Math.max(140, Math.min(clipH, room - TOP_H - SCRUB_H - CHIPS_H - GAP * 3 - pickerH - 8))
        : clipH;
    const editSeat = editing?.slot.kind === 'player' ? editing.slot.seat : null;
    const canMuck = editSeat !== null && !d.players[editSeat]?.me;
    const barH = 12 + 52 + insets.bottom + 12;
    const left = selected ? toCheck(selected) : 0;
    const why = selected && left && r ? whyUnsure(r.notes ?? [], selected) : null;
    const jumps = why && frames ? framesNamed(why, frames.count) : [];
    const subtitle = [d.event?.name, d.clip.createdAt ? formatDate(d.clip.createdAt, { month: 'short', day: 'numeric' }) : null, duration ? clock(duration) : null]
        .filter(Boolean).join(' · ');

    return (
        <View style={[s.container, sheet && s.sheet]}>
            {sheet ? <SheetGrabber style={{ marginTop: 6, marginBottom: 6 }} /> : null}
            <View style={[s.top, { paddingTop: sheet ? 0 : insets.top + 6 }]}>
                <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={sheet ? tr.common.close : tr.common.back} style={({ pressed }) => [s.back, pressed && { opacity: 0.7 }]}>
                    <Icon name={sheet ? 'close' : 'chevron-left'} size={sheet ? 18 : 22} color={c.text} />
                </Pressable>
                <View style={{ flex: 1, gap: 1 }}>
                    <Text style={t.titleM} numberOfLines={1}>{copy.title}</Text>
                    {subtitle ? <Text style={[t.overline, { color: c.textTertiary }]} numberOfLines={1}>{subtitle}</Text> : null}
                </View>
                {all.length ? (
                    <View style={s.progress} accessibilityLabel={copy.progress(checkedCount, all.length)}>
                        <Icon name="check" size={14} color={c.accentInk} />
                        <Text style={[s.mono, { color: c.accentInk, fontSize: 12 }]}>{`${checkedCount} / ${all.length}`}</Text>
                    </View>
                ) : null}
            </View>

            <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 2, paddingBottom: (editing ? pickerH : barH) + 24, gap: GAP }} scrollEnabled={!editing}>
                <ClipPlayer player={player} clock={clipClock} duration={duration} fps={fps} height={shownH} />
                {frames ? (
                    <FrameScrubber
                        time={clipClock.time} duration={duration} dir={frames.dir} count={frames.count}
                        marks={moments.flatMap((m) => (m.at ? [{ t: m.at.t, checked: toCheck(m) === 0 }] : []))}
                        onSeek={clipClock.seek}
                    />
                ) : null}

                {moments.length ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -24 }} contentContainerStyle={{ paddingHorizontal: 24, gap: 6 }}>
                        {moments.map((m) => {
                            const on = m.key === selected?.key;
                            return (
                                <Pressable key={m.key} onPress={() => select(m)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[s.chip, on && s.chipOn]}>
                                    <View style={[s.chipDot, { backgroundColor: toCheck(m) ? c.amber : c.positive }, on && { borderWidth: 1.5, borderColor: '#FFFFFF' }]} />
                                    <Text style={[t.labelM, { fontFamily: font.sansSemiBold, fontSize: 13, color: on ? c.onAccent : c.text }]}>{m.title}</Text>
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                ) : (
                    <Text style={[t.bodyM, { color: c.textSecondary }]}>{d.read.step === 'error' ? copy.failed : copy.stillReading}</Text>
                )}

                {selected && !editing ? (
                    <View style={s.card}>
                        <View style={s.cardHead}>
                            <View style={{ flex: 1, gap: 2 }}>
                                <Text style={[t.titleL, { fontFamily: font.display, fontSize: 22, lineHeight: 26 }]}>{selected.title}</Text>
                                <Text style={[t.overline, { color: c.textTertiary }]}>
                                    {selected.at ? (selected.street ? copy.dealtAt : copy.shownAt)(clock(selected.at.t), selected.at.frame) : copy.notSeen}
                                </Text>
                            </View>
                            <View style={[s.badge, { backgroundColor: left ? c.amberSoft : c.positiveSoft }]}>
                                <Text style={[t.overline, { color: left ? c.amber : c.positive }]}>{left ? copy.toCheck(left) : copy.checked}</Text>
                            </View>
                        </View>
                        <View style={s.cardsRow}>
                            <CardRow gap={12}>
                                {selected.cards.map((x, k) => (
                                    <PlayingCard key={k} code={x.code} size="xl" tone={x.mucked ? 'back' : 'needed'} flagged={!isChecked(x)} onPress={() => edit(selected, x.slot)} />
                                ))}
                            </CardRow>
                            <Text style={[t.bodyS, { flex: 1, color: c.textTertiary }]}>{copy.tapCard}</Text>
                        </View>
                        {why ? (
                            <View style={s.note}>
                                <View style={{ flexDirection: 'row', gap: 10 }}>
                                    <Icon name="sparkles" size={18} color={c.accentInk} />
                                    <Text style={[t.labelS, { flex: 1, color: c.accentInk, fontSize: 13, lineHeight: 18 }]}>{why}</Text>
                                </View>
                                {jumps.length || lang !== 'en' ? (
                                    <View style={s.jumps}>
                                        {jumps.map((f) => (
                                            <Pressable key={f} onPress={() => clipClock.seek(f / fps)} accessibilityRole="button" accessibilityLabel={copy.frameAt(f, clock(f / fps))} style={({ pressed }) => [s.jump, pressed && { opacity: 0.7 }]}>
                                                <Icon name="play" size={10} color={c.accentInk} />
                                                <Text style={[s.mono, { color: c.accentInk }]}>{f}</Text>
                                            </Pressable>
                                        ))}
                                        {lang !== 'en' ? <Text style={[t.overline, { color: c.accentInk, opacity: 0.7, fontSize: 10 }]}>{copy.inEnglish}</Text> : null}
                                    </View>
                                ) : null}
                            </View>
                        ) : null}
                    </View>
                ) : null}
            </ScrollView>

            {selected && !editing ? (
                <View style={[s.bar, { paddingBottom: insets.bottom + 12 }]}>
                    <Button label={checkedCount < all.length ? copy.next : copy.looksRight} onPress={next} />
                </View>
            ) : null}

            {editing && editMoment ? (
                <View style={s.dock} onLayout={(e) => setPickerH(e.nativeEvent.layout.height)}>
                    <CardPickerPanel
                        key={JSON.stringify(editing.slot)}
                        docked
                        title={editTitle}
                        subtitle={editing.at !== null ? copy.pickFromFrame(clock(editing.at)) : undefined}
                        initial={slotCard(d, editing.slot)}
                        used={usedCards(d)}
                        nextLabel={copy.useCard}
                        onPick={pick}
                        onClose={() => setEditing(null)}
                        extra={canMuck && editSeat !== null ? (
                            <Pressable onPress={() => muck(editSeat)} hitSlop={8} accessibilityRole="button" style={{ alignSelf: 'center' }}>
                                <Text style={[t.labelM, { color: c.accentInk }]}>{tr.hand.editor.mucked}</Text>
                            </Pressable>
                        ) : null}
                        slots={(
                            <CardRow gap={10}>
                                {editMoment.cards.map((x, k) => (
                                    <PlayingCard
                                        key={k} code={x.code} size="m" tone={x.mucked ? 'back' : 'needed'}
                                        selected={k === editIndex} flagged={!isChecked(x)}
                                        onPress={() => setEditing({ slot: x.slot, at: editing.at })}
                                    />
                                ))}
                            </CardRow>
                        )}
                    />
                </View>
            ) : null}
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    sheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, overflow: 'hidden' },
    top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 24, paddingBottom: 10 },
    back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle },
    progress: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, paddingRight: 12, paddingVertical: 6, borderRadius: radius.full, backgroundColor: c.accentSoft },
    mono: { fontFamily: font.monoMedium, fontSize: 11, letterSpacing: 0.4 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 11, paddingRight: 12, paddingVertical: 8, borderRadius: radius.full, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle },
    chipOn: { backgroundColor: c.accent, borderColor: c.accent },
    chipDot: { width: 8, height: 8, borderRadius: 4 },
    card: { gap: 14, padding: 16, borderRadius: radius.lg + 2, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle },
    cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    badge: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.full },
    cardsRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 4 },
    note: { gap: 10, padding: 12, borderRadius: radius.md, backgroundColor: c.accentSoft },
    jumps: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, paddingLeft: 28 },
    jump: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 8, paddingRight: 11, paddingVertical: 5, borderRadius: radius.full, backgroundColor: c.surface },
    bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 12, backgroundColor: c.canvas, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderSubtle },
    dock: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
