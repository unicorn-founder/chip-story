// components/hand/betting-panel.tsx
//
// Hand reel — add the betting (Figma 65:2998), the Action tab of the editor's
// hand sheet (components/hand/hand-sheet): street tabs, the board and the pot
// going in and out, the street's actions with the moment each happens in the
// clip, and the composer — who is next to act, Check / Bet / All-in / Fold
// (Call / Raise when facing a bet), the amount with ½ · ⅔ · Pot sizes, and the
// time. Everything is replayed through hand.ts on each change; tap a row to
// edit or delete it. With no stack known yet it points to the Players tab
// first: the reel replays the betting from the stacks.

import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Button, IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Card, Pill, SectionLabel } from '@/components/cs/layout';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { ChipsInput } from '@/components/hand/chips-input';
import { frameAt } from '@/components/hand/reel-preview';
import { formatBB, formatChips, type Action, type ActionType, type Street } from '@/lib/hand/hand';
import { insertAction, openStreet, removeAction, replaceAction, streetView, type StreetView } from '@/lib/hand/betting';
import { BOARD_AT, STREETS, clock, clockTenths, hasStacks } from '@/lib/hand/timeline';
import { initials, updateHandDraft, useHandDraft, type HandDraft } from '@/lib/hand/store';
import { formatNumber, t as tr } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';
import { playerName } from '@/lib/i18n/hand/names';

const STREET_NAME: Record<Street, string> = {
    get preflop() { return poker.preflop; }, get flop() { return poker.flop; }, get turn() { return poker.turn; }, get river() { return poker.river; },
};
const SIZES = [{ label: '½', f: 1 / 2 }, { label: '⅔', f: 2 / 3 }, { get label() { return poker.pot; }, f: 1 }];

function revealOf(d: HandDraft, s: Street): number | null {
    return s === 'preflop' ? 0 : d.reveals[s];
}

/** Round a bet to something a dealer would say: a tenth of a big blind. */
function tidy(n: number, bb: number): number {
    const step = Math.max(1, bb / 10);
    return Math.round(n / step) * step;
}

function describe(a: Action, name: string): string {
    switch (a.type) {
        case 'bet': return `${name} · ${poker.bet} ${formatChips(a.to ?? 0)}`;
        case 'raise': return `${name} · ${poker.raiseTo} ${formatChips(a.to ?? 0)}`;
        case 'call': return `${name} · ${poker.call}`;
        case 'check': return `${name} · ${poker.check}`;
        case 'fold': return `${name} · ${poker.fold}`;
        case 'allin': return `${name} · ${poker.allIn}`;
        default: return `${name} · ${tr.hand.betting.post} ${formatChips(a.to ?? 0)}`;
    }
}

export function BettingPanel({ onDone, onPlayers }: {
    /** The hand is told: back to the editor. */
    onDone: () => void;
    /** To the Players tab, for the stacks the betting is replayed from. */
    onPlayers: () => void;
}) {
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const d = useHandDraft();
    const [street, setStreet] = useState<Street | null>(null);
    const [editIndex, setEditIndex] = useState<number | null>(null);
    const [seatOverride, setSeatOverride] = useState<number | null>(null);
    const [type, setType] = useState<ActionType | null>(null);
    const [amount, setAmount] = useState<number | null>(null);
    const [time, setTime] = useState<number | null>(null);
    const [amountKey, setAmountKey] = useState(0);

    if (!d) return null;

    const bb = d.blinds.bigBlind || 1;
    const current: Street = street ?? openStreet(d);
    const view: StreetView = streetView(d, current);
    const editing = editIndex !== null ? d.actions[editIndex] ?? null : null;
    const editState = editing ? view.acts.find((x) => x.index === editIndex)?.before ?? view.state : view.state;
    const seat = editing ? (seatOverride ?? editing.seat) : (seatOverride ?? view.next);
    const facing = editState.toCall[seat] ?? 0;
    const max = Math.max(...editState.streetIn);
    const pot = editState.pot;
    const stack = editState.stacks[seat] ?? 0;
    const inFront = editState.streetIn[seat] ?? 0;
    // A stack nobody entered covers the table (timeline.ts): there is no all-in to size.
    const stackKnown = !!d.players[seat]?.stack;
    const offered: { key: ActionType; label: string }[] = facing > 0
        ? [{ key: 'call', label: poker.call }, { key: 'raise', label: tr.hand.betting.raise }, { key: 'allin', label: poker.allIn }, { key: 'fold', label: poker.fold }]
        : [{ key: 'check', label: poker.check }, { key: 'bet', label: poker.bet }, { key: 'allin', label: poker.allIn }, { key: 'fold', label: poker.fold }];
    const types = offered.filter((x) => stackKnown || x.key !== 'allin');
    const chosen = type && types.some((x) => x.key === type) ? type : editing?.type ?? (facing > 0 ? 'call' : 'bet');
    const sizing = chosen === 'bet' || chosen === 'raise';
    const defaultTo = chosen === 'raise' ? tidy(max + (pot + facing) * 0.75, bb) : tidy(inFront + pot * 0.5, bb);
    const to = amount ?? editing?.to ?? defaultTo;
    const lastT = Math.max(0, ...d.actions.filter((a) => STREETS.indexOf(a.street) <= STREETS.indexOf(current)).map((a) => a.t ?? 0));
    const defaultT = Math.min(d.clip.duration, Math.max(revealOf(d, current) ?? 0, view.acts.length ? lastT + 2 : (revealOf(d, current) ?? lastT) + 1));
    const at = time ?? editing?.t ?? defaultT;
    const nextStreet = STREETS[STREETS.indexOf(current) + 1] as Exclude<Street, 'preflop'> | undefined;
    const name = (i: number) => (d.players[i]?.me ? poker.you : d.players[i] ? playerName(d.players[i].name) : tr.hand.seatN(i + 1));

    function reset() {
        setEditIndex(null); setSeatOverride(null); setType(null); setAmount(null); setTime(null); setAmountKey((k) => k + 1);
    }

    function commit() {
        const a: Action = { street: current, seat, type: chosen, t: Math.round(at * 100) / 100, ...(sizing ? { to } : {}) };
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        updateHandDraft((x) => (editing && editIndex !== null ? replaceAction(x, editIndex, a) : insertAction(x, a)), d!.id);
        reset();
        // Move on once this action closes the street.
        const after = editing ? null : streetView(insertAction(d!, a), current);
        if (after?.closed && !after.handOver && nextStreet) setStreet(nextStreet);
    }

    function remove() {
        if (editIndex === null) return;
        updateHandDraft((x) => removeAction(x, editIndex), d!.id);
        reset();
    }

    const boardCount = BOARD_AT[current];
    const preview = frameAt(d.frames, at);

    return (
        <View style={s.container}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
                <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
                    {!hasStacks(d) ? (
                        <Pressable onPress={onPlayers} style={({ pressed }) => [s.stacks, pressed && { opacity: 0.85 }]} accessibilityRole="button">
                            <Icon name="users" size={18} color={c.amber} />
                            <View style={{ flex: 1, gap: 2 }}>
                                <Text style={t.labelL}>{tr.hand.players.addBlindsStacks}</Text>
                                <Text style={[t.bodyS, { color: c.textSecondary }]}>{tr.hand.players.body}</Text>
                            </View>
                            <Icon name="chevron-right" size={18} color={c.textTertiary} />
                        </Pressable>
                    ) : null}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                        {STREETS.map((st) => (
                            <Pill key={st} label={STREET_NAME[st]} selected={st === current} onPress={() => { setStreet(st); reset(); }} />
                        ))}
                    </View>

                    <Card style={s.head}>
                        <CardRow gap={4}>
                            {boardCount ? d.board.slice(0, boardCount).map((code, i) => <PlayingCard key={i} code={code} size="s" tone="needed" />) : (
                                <Text style={[t.bodyS, { color: c.textTertiary }]}>{tr.hand.betting.noBoard}</Text>
                            )}
                        </CardRow>
                        <View style={{ alignItems: 'flex-end', gap: 2 }}>
                            <Text style={[t.overline, { color: c.textTertiary }]}>{poker.pot}</Text>
                            <Text style={t.numM}>{formatChips(view.potStart)}{view.state.pot !== view.potStart ? ` → ${formatChips(view.state.pot)}` : ''}</Text>
                        </View>
                    </Card>

                    <SectionLabel label={tr.hand.betting.actionHead(STREET_NAME[current])} />
                    {view.acts.length === 0 ? (
                        <Text style={[t.bodyS, { color: c.textTertiary }]}>
                            {current === 'preflop' && d.clipStartsOnFlop ? tr.hand.betting.preflopOptional : tr.hand.betting.noAction}
                        </Text>
                    ) : view.acts.map((x) => {
                        const p = d.players[x.action.seat];
                        const sub = (x.action.type === 'bet' || x.action.type === 'raise' || x.action.type === 'allin') && p?.stack
                            ? tr.hand.betting.leaves(formatBB(x.after.streetIn[x.action.seat], bb), formatChips(x.after.stacks[x.action.seat]))
                            : tr.hand.betting.pot(formatChips(x.after.pot));
                        const on = editIndex === x.index;
                        return (
                            <Pressable
                                key={x.index}
                                onPress={() => { reset(); setEditIndex(on ? null : x.index); }}
                                style={({ pressed }) => [s.row, on && { borderColor: c.accent }, pressed && { opacity: 0.85 }]}
                                accessibilityRole="button"
                            >
                                <View style={[s.avatar, p?.me ? { backgroundColor: c.accent } : { backgroundColor: c.raised, borderWidth: 1, borderColor: c.borderStrong }]}>
                                    <Text style={[t.labelS, { color: p?.me ? c.onAccent : c.text, fontSize: 11 }]}>{p?.me ? poker.you.toUpperCase() : initials(p ? playerName(p.name) : '?')}</Text>
                                </View>
                                <View style={{ flex: 1, gap: 2 }}>
                                    <Text style={t.labelL} numberOfLines={1}>{describe(x.action, name(x.action.seat))}</Text>
                                    <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>{sub}</Text>
                                </View>
                                <View style={s.time}>
                                    <Icon name="clock" size={13} color={c.textSecondary} />
                                    <Text style={[t.numS, { color: c.textSecondary }]}>{clock(x.action.t ?? 0)}</Text>
                                </View>
                            </Pressable>
                        );
                    })}
                    {view.errors.map((e) => <Text key={e} style={[t.bodyS, { color: c.negative }]}>{e}</Text>)}
                    {view.closed && view.acts.length ? (
                        <View style={s.closed}>
                            <Text style={[t.bodyS, { color: c.textTertiary }]}>
                                {view.handOver ? tr.hand.betting.handOver
                                    : nextStreet ? tr.hand.betting.closed(STREET_NAME[current], nextStreet, revealOf(d, nextStreet) !== null ? clock(revealOf(d, nextStreet)!) : null)
                                        : tr.hand.betting.riverClosed}
                            </Text>
                        </View>
                    ) : null}
                </ScrollView>

                {!view.handOver && (!view.closed || editing) ? (
                    <View style={[s.composer, { paddingBottom: insets.bottom + 12 }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <Text style={[t.overline, { color: c.textTertiary, flex: 1 }]} numberOfLines={1}>{STREET_NAME[current]} · {editing ? tr.hand.betting.editing : tr.hand.betting.nextToAct}</Text>
                            {d.players.map((p, i) => !editState.folded[i] ? (
                                <Pill key={i} label={p.me ? poker.you : playerName(p.name)} selected={i === seat} onPress={() => setSeatOverride(i)} style={{ height: 32 }} />
                            ) : null)}
                        </View>
                        <View style={s.types}>
                            {types.map((x) => (
                                <Pressable
                                    key={x.key}
                                    onPress={() => { void Haptics.selectionAsync(); setType(x.key); }}
                                    style={[s.type, chosen === x.key ? { backgroundColor: c.accent } : { backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle }]}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: chosen === x.key }}
                                >
                                    <Text style={[t.labelM, { color: chosen === x.key ? c.onAccent : c.text }]}>{x.label}</Text>
                                </Pressable>
                            ))}
                        </View>
                        <View style={s.amountRow}>
                            <View style={{ flex: 1, gap: 2 }}>
                                {sizing ? (
                                    <>
                                        <ChipsInput key={`${amountKey}-${chosen}-${seat}-${editIndex ?? 'new'}`} value={to} onChange={setAmount} style={[t.numL, { textAlign: 'left', minWidth: 0 }]} />
                                        <Text style={[t.numS, { color: c.textTertiary, fontSize: 11 }]}>
                                            {formatBB(to, bb)} · {tr.hand.betting.ofPot(formatNumber(pot ? (to - inFront) / pot : 0, { style: 'percent', maximumFractionDigits: 0 }))}
                                        </Text>
                                    </>
                                ) : (
                                    <>
                                        <Text style={t.numL}>{chosen === 'call' ? formatChips(Math.min(facing, stack)) : chosen === 'allin' ? formatChips(stack) : '—'}</Text>
                                        <Text style={[t.numS, { color: c.textTertiary, fontSize: 11 }]}>
                                            {chosen === 'call' ? tr.hand.betting.pot(formatChips(pot + Math.min(facing, stack))) : chosen === 'allin' ? formatBB(stack + inFront, bb) : tr.hand.betting.pot(formatChips(pot))}
                                        </Text>
                                    </>
                                )}
                            </View>
                            {sizing ? SIZES.map((x) => (
                                <Pill
                                    key={x.label}
                                    label={x.label}
                                    onPress={() => {
                                        const next = chosen === 'raise' ? max + (pot + facing) * x.f : inFront + pot * x.f;
                                        setAmount(Math.min(tidy(next, bb), stack + inFront));
                                        setAmountKey((k) => k + 1);
                                    }}
                                    style={{ height: 34, paddingHorizontal: 12 }}
                                />
                            )) : null}
                        </View>
                        <View style={s.timeRow}>
                            {preview ? <Image source={{ uri: preview }} style={s.thumb} contentFit="cover" transition={0} /> : <View style={[s.thumb, { backgroundColor: c.raised }]} />}
                            <IconButton icon="minus" size={36} onPress={() => setTime(Math.max(0, at - 0.5))} accessibilityLabel={tr.hand.betting.earlier} />
                            <Text style={[t.numM, { minWidth: 64, textAlign: 'center' }]}>{clockTenths(at)}</Text>
                            <IconButton icon="plus" size={36} onPress={() => setTime(Math.min(d.clip.duration, at + 0.5))} accessibilityLabel={tr.hand.betting.later} />
                            <Text style={[t.bodyS, { color: c.textTertiary, flex: 1 }]} numberOfLines={2}>{tr.hand.betting.when}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                            {editing ? <Button label={tr.common.delete} variant="destructive" onPress={() => Alert.alert(tr.hand.betting.deleteAction, undefined, [{ text: tr.common.cancel, style: 'cancel' }, { text: tr.common.delete, style: 'destructive', onPress: remove }])} style={{ flex: 1 }} /> : null}
                            <Button
                                label={editing ? tr.common.save : tr.hand.betting.addAt(clock(at))}
                                icon={editing ? 'check' : 'plus'}
                                onPress={commit}
                                disabled={sizing && !(to > max)}
                                style={{ flex: 2 }}
                            />
                        </View>
                    </View>
                ) : (
                    <View style={[s.composer, { paddingBottom: insets.bottom + 12 }]}>
                        <Button
                            label={nextStreet && !view.handOver ? tr.hand.betting.nextStreet(nextStreet) : tr.hand.makeReel}
                            onPress={() => (nextStreet && !view.handOver ? setStreet(nextStreet) : onDone())}
                        />
                    </View>
                )}
            </KeyboardAvoidingView>
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 12 },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14 },
    stacks: {
        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14,
        borderRadius: radius.lg, backgroundColor: c.amberSoft, borderWidth: 1, borderColor: c.amber,
    },
    row: {
        flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12,
        borderRadius: radius.lg, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
    avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    time: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.xs, backgroundColor: c.raised },
    closed: { padding: 14, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: c.borderStrong },
    composer: {
        backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 16, paddingHorizontal: 16, gap: 12, borderTopWidth: 1, borderColor: c.borderSubtle,
    },
    types: { flexDirection: 'row', gap: 8 },
    type: { flex: 1, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
    amountRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    timeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    thumb: { width: 30, height: 44, borderRadius: 6 },
});
