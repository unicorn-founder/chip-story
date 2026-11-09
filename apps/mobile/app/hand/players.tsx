// app/hand/players.tsx
//
// Hand reel — players & blinds (Figma 65:2896), step 2 of 3 for a hand with
// betting: blinds and level, you and the opponent(s) with stacks in chips and
// big blinds, prefilled from the live event when there is one. "Add a player"
// makes it multiway. "Clip starts on the flop" comes from the reader; with it
// on, preflop action is optional and the pot already in the middle can be
// typed instead.

import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button, IconButton } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Card, Divider, NavBar, SheetGrabber, StatePanel } from '@/components/cs/layout';
import { PlayingCard } from '@/components/hand/playing-card';
import { ChipsInput } from '@/components/hand/chips-input';
import { CardPickerSheet } from '@/components/hand/card-picker-sheet';
import { formatBB, formatChips } from '@/lib/hand/hand';
import { HAND_ROUTES } from '@/lib/hand/routes';
import { prefillFromLive } from '@/lib/hand/live';
import {
    initials, setSlot, slotCard, slotTitle, updateHandDraft, useHandDraft, usedCards,
    type HandPlayer, type Slot,
} from '@/lib/hand/store';
import { t as tr } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';
import { playerName } from '@/lib/i18n/hand/names';

export default function HandPlayersRoute() {
    return (
        <AppThemeProvider>
            <HandPlayers />
        </AppThemeProvider>
    );
}

const chipsText = (n: number | null) => (n ? formatChips(n) : '—');

function HandPlayers() {
    const router = useRouter();
    const { then } = useLocalSearchParams<{ then?: string }>();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const d = useHandDraft();
    const [editing, setEditing] = useState<number | null>(null);
    const [editBlinds, setEditBlinds] = useState(false);
    const [slot, setSlotOpen] = useState<Slot | null>(null);
    const id = d?.id;

    useEffect(() => {
        if (id) void prefillFromLive(id);
    }, [id]);

    if (!d) {
        return (
            <View style={[s.container, { justifyContent: 'center' }]}>
                <StatePanel title={tr.hand.noHand} actionLabel={tr.hand.pickClip} onAction={() => router.replace(HAND_ROUTES.pick)} />
            </View>
        );
    }

    const bb = d.blinds.bigBlind;
    // Opened from the editor: nothing here is required. The Action tool sends
    // the user here first when no stack is known, since replaying the betting
    // needs one (anyone else's unknown stack covers it; lib/hand/timeline).
    const toBetting = then === 'betting';
    const ready = !toBetting || d.players.some((p) => (p.stack ?? 0) > 0);
    const update = (fn: Parameters<typeof updateHandDraft>[0]) => updateHandDraft(fn, d.id);
    const setPlayer = (seat: number, patch: Partial<HandPlayer>) =>
        update((x) => ({ ...x, players: x.players.map((p, i) => (i === seat ? { ...p, ...patch } : p)) }));

    function addPlayer() {
        void Haptics.selectionAsync();
        update((x) => ({
            ...x,
            kind: 'betting',
            players: [...x.players, { name: `Player ${x.players.length + 1}`, stack: null, cards: [null, null], sure: [false, false], unknown: false, me: false }],
        }));
        setEditing(d!.players.length);
    }

    return (
        <View style={[s.container, { paddingTop: insets.top + 4 }]}>
            <NavBar title={tr.hand.title} onBack={() => router.back()} />
            <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 120 }]} keyboardShouldPersistTaps="handled">
                <View style={{ gap: 8 }}>
                    <Text style={t.displayM}>{tr.hand.players.title}</Text>
                    <Text style={[t.bodyM, { color: c.textSecondary }]}>
                        {tr.hand.players.body}{d.blinds.fromLive ? tr.hand.players.fromLiveNote : ''}
                    </Text>
                </View>

                <Card style={s.blinds} onPress={() => setEditBlinds(true)}>
                    <Icon name="clock" size={20} color={c.textSecondary} />
                    <View style={{ flex: 1, gap: 4 }}>
                        <Text style={[t.overline, { color: c.textTertiary }]}>{d.blinds.level ? tr.hand.players.blindsLevel(d.blinds.level) : tr.hand.players.blinds}</Text>
                        <Text style={t.numM}>
                            {bb ? (d.blinds.ante ? tr.hand.players.withAnte(`${chipsText(d.blinds.smallBlind)} / ${chipsText(bb)}`, chipsText(d.blinds.ante)) : `${chipsText(d.blinds.smallBlind)} / ${chipsText(bb)}`) : tr.hand.players.addBlinds}
                        </Text>
                    </View>
                    {d.blinds.fromLive ? <Badge label={tr.hand.players.fromLive} tone="accent" /> : <Icon name="pencil" size={16} color={c.textTertiary} />}
                </Card>

                <Card>
                    {d.players.map((p, seat) => (
                        <React.Fragment key={seat}>
                            {seat > 0 ? <Divider /> : null}
                            <Pressable onPress={() => setEditing(seat)} style={({ pressed }) => [s.player, pressed && { backgroundColor: c.raised }]} accessibilityRole="button" accessibilityLabel={p.me ? tr.hand.players.editYourStack : tr.hand.players.editStack(playerName(p.name))}>
                                <View style={[s.avatar, p.me ? { backgroundColor: c.accent } : { backgroundColor: c.raised, borderWidth: 1, borderColor: c.borderStrong }]}>
                                    <Text style={[t.labelS, { color: p.me ? c.onAccent : c.text }]}>{p.me ? poker.you.toUpperCase() : initials(playerName(p.name))}</Text>
                                </View>
                                <View style={{ flex: 1, gap: 3 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                        <Text style={t.labelL} numberOfLines={1}>{p.me ? poker.you : playerName(p.name)}</Text>
                                        <View style={{ flexDirection: 'row', gap: 3 }}>
                                            {p.unknown ? (
                                                <><PlayingCard code={null} size="xs" tone="back" /><PlayingCard code={null} size="xs" tone="back" /></>
                                            ) : p.cards.map((code, index) => (
                                                <PlayingCard key={index} code={code} size="xs" tone="needed" onPress={() => setSlotOpen({ kind: 'player', seat, index })} />
                                            ))}
                                        </View>
                                    </View>
                                    <Text style={[t.bodyS, { color: c.textTertiary }]} numberOfLines={1}>
                                        {p.me ? (d.event?.meStackAt && p.stack ? tr.hand.players.stackFromUpdate(d.event.meStackAt) : d.clipStartsOnFlop ? tr.hand.players.yourStackOnFlop : tr.hand.players.yourStackAtStart) : tr.hand.players.oppNameOptional}
                                    </Text>
                                </View>
                                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                                    <Text style={[t.numM, !p.stack && { color: c.amber }]}>{p.stack ? formatChips(p.stack) : tr.hand.players.stackMissing}</Text>
                                    {p.stack && bb ? <Text style={[t.numS, { color: c.textTertiary, fontSize: 11 }]}>{formatBB(p.stack, bb)}</Text> : null}
                                </View>
                            </Pressable>
                        </React.Fragment>
                    ))}
                </Card>

                <Pressable onPress={addPlayer} style={({ pressed }) => [s.add, pressed && { opacity: 0.7 }]} accessibilityRole="button">
                    <Icon name="plus" size={18} color={c.accentInk} />
                    <Text style={[t.labelM, { color: c.text }]}>{tr.hand.players.addPlayer}</Text>
                </Pressable>

                <Card style={{ padding: 0 }}>
                    <Pressable
                        onPress={() => { void Haptics.selectionAsync(); update((x) => ({ ...x, clipStartsOnFlop: !x.clipStartsOnFlop })); }}
                        style={s.toggle}
                        accessibilityRole="switch"
                        accessibilityState={{ checked: d.clipStartsOnFlop }}
                    >
                        <View style={{ flex: 1, gap: 3 }}>
                            <Text style={t.labelL}>{tr.hand.players.clipOnFlop}</Text>
                            <Text style={[t.bodyS, { color: c.textTertiary }]}>
                                {d.read.result && d.read.result.startStreet !== 'preflop' ? tr.hand.players.detected : tr.hand.players.turnOnIf}
                            </Text>
                        </View>
                        <View style={[s.check, d.clipStartsOnFlop ? { backgroundColor: c.accent } : { borderWidth: 1.5, borderColor: c.borderStrong }]}>
                            {d.clipStartsOnFlop ? <Icon name="check" size={15} color={c.onAccent} /> : null}
                        </View>
                    </Pressable>
                    {d.clipStartsOnFlop ? (
                        <>
                            <Divider />
                            <View style={s.toggle}>
                                <Text style={[t.bodyM, { flex: 1, color: c.textSecondary }]}>{tr.hand.players.potOnFlop}</Text>
                                <ChipsInput value={d.flopPot} onChange={(n) => update((x) => ({ ...x, flopPot: n }))} placeholder={tr.hand.players.potExample} />
                            </View>
                        </>
                    ) : null}
                </Card>
            </ScrollView>

            <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
                {toBetting
                    ? <Button label={ready ? tr.hand.players.nextBetting : tr.hand.players.addBlindsStacks} onPress={() => router.replace(HAND_ROUTES.betting)} disabled={!ready} />
                    : <Button label={tr.common.done} onPress={() => router.back()} />}
            </View>

            <PlayerSheet
                player={editing !== null ? d.players[editing] ?? null : null}
                bigBlind={bb}
                removable={editing !== null && editing > 1}
                onFlop={d.clipStartsOnFlop && !!d.flopPot}
                onChange={(patch) => editing !== null && setPlayer(editing, patch)}
                onRemove={() => {
                    if (editing === null) return;
                    const seat = editing;
                    setEditing(null);
                    update((x) => ({
                        ...x,
                        players: x.players.filter((_, i) => i !== seat),
                        // Actions refer to seats by index; drop this seat's and renumber the rest.
                        actions: x.actions.filter((a) => a.seat !== seat).map((a) => (a.seat > seat ? { ...a, seat: a.seat - 1 } : a)),
                    }));
                }}
                onClose={() => setEditing(null)}
            />
            <BlindsSheet visible={editBlinds} onClose={() => setEditBlinds(false)} />
            <CardPickerSheet
                visible={!!slot}
                title={slot ? slotTitle(d, slot) : ''}
                initial={slot ? slotCard(d, slot) : null}
                used={usedCards(d)}
                nextLabel={tr.common.done}
                onPick={(card) => { if (slot) update((x) => setSlot(x, slot, card)); setSlotOpen(null); }}
                onClose={() => setSlotOpen(null)}
            />
        </View>
    );
}

function SheetFrame({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
                <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} accessibilityLabel={tr.common.close} />
                <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
                    <SheetGrabber />
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={[t.titleL, { flex: 1 }]}>{title}</Text>
                        <IconButton icon="close" variant="plain" onPress={onClose} accessibilityLabel={tr.common.close} />
                    </View>
                    {children}
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <View style={s.field}>
            <Text style={[t.bodyM, { flex: 1, color: c.textSecondary }]}>{label}</Text>
            {children}
        </View>
    );
}

function PlayerSheet({ player, bigBlind, removable, onFlop, onChange, onRemove, onClose }: {
    player: HandPlayer | null;
    /** Clip starts on the flop with the pot typed in: stacks are what is left behind. */
    onFlop: boolean;
    bigBlind: number | null;
    removable: boolean;
    onChange: (patch: Partial<HandPlayer>) => void;
    onRemove: () => void;
    onClose: () => void;
}) {
    const { c, t } = useTheme();
    return (
        <SheetFrame visible={!!player} title={player?.me ? tr.hand.players.yourStack : player ? playerName(player.name) : ''} onClose={onClose}>
            {player ? (
                <View style={{ gap: 10 }}>
                    {!player.me ? (
                        <FieldRow label={tr.hand.players.name}>
                            <TextInput
                                defaultValue={player.name === 'Opponent' ? '' : playerName(player.name)}
                                onChangeText={(v) => onChange({ name: v.trim() || 'Opponent' })}
                                placeholder={tr.hand.opponent}
                                placeholderTextColor={c.textTertiary}
                                style={[t.bodyL, { minWidth: 160, textAlign: 'right', padding: 0 }]}
                            />
                        </FieldRow>
                    ) : null}
                    <FieldRow label={onFlop ? tr.hand.players.stackOnFlop : tr.hand.players.stackAtStart}>
                        <ChipsInput value={player.stack} onChange={(n) => onChange({ stack: n })} />
                    </FieldRow>
                    {player.stack && bigBlind ? <Text style={[t.numS, { color: c.textTertiary, textAlign: 'right' }]}>{formatBB(player.stack, bigBlind)}</Text> : null}
                    <Button label={tr.common.done} onPress={onClose} />
                    {removable ? <Button label={tr.hand.players.removePlayer} variant="ghost" onPress={onRemove} /> : null}
                </View>
            ) : null}
        </SheetFrame>
    );
}

function BlindsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
    const d = useHandDraft();
    if (!d) return null;
    const set = (patch: Partial<typeof d.blinds>) => updateHandDraft((x) => ({ ...x, blinds: { ...x.blinds, ...patch, fromLive: false } }), d.id);
    return (
        <SheetFrame visible={visible} title={tr.hand.players.blinds} onClose={onClose}>
            <View style={{ gap: 10 }}>
                <FieldRow label={tr.hand.players.smallBlind}><ChipsInput value={d.blinds.smallBlind} onChange={(n) => set({ smallBlind: n })} /></FieldRow>
                <FieldRow label={tr.hand.players.bigBlind}><ChipsInput value={d.blinds.bigBlind} onChange={(n) => set({ bigBlind: n })} /></FieldRow>
                <FieldRow label={tr.hand.players.ante}><ChipsInput value={d.blinds.ante} onChange={(n) => set({ ante: n })} placeholder={tr.hand.players.none} /></FieldRow>
                <FieldRow label={tr.hand.players.level}><ChipsInput value={d.blinds.level} onChange={(n) => set({ level: n })} placeholder="—" /></FieldRow>
                <Button label={tr.common.done} onPress={onClose} />
            </View>
        </SheetFrame>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    content: { paddingHorizontal: 20, paddingTop: 8, gap: 16 },
    blinds: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
    player: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
    avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    add: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 56,
        borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: c.borderStrong,
    },
    toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
    check: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
    footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, backgroundColor: c.canvas },
    sheet: {
        backgroundColor: c.raised, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
        paddingTop: 10, paddingHorizontal: 20, gap: 14,
    },
    field: {
        flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 54,
        borderRadius: radius.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderSubtle,
    },
});
