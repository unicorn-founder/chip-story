// app/hand/told.tsx
//
// Check the hand (Figma 339:172): the hand read from what the player told, as
// the replay will play it (lib/replay/web/replay.ts fromTold): the cards, then
// every detail that wasn't in the words, with what was picked for it and a
// Change (the blinds, stacks, the open size, the villain's cards, your seat,
// how many were dealt in), then the betting street by street. Make the replay
// makes it a hand draft (lib/replay/draft.ts) and opens it in the editor, as
// any reel. Opened from the editor's Hand tool instead, Save the hand puts the
// changed hand back on that draft.

import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, type Palette } from '@/constants/design';
import { AppThemeProvider, useStyles, useTheme } from '@/hooks/use-theme';
import { Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { Card, NavBar, StatePanel } from '@/components/cs/layout';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { AssumptionSheet, type FieldsSheet } from '@/components/replay/sheets';
import { setPendingHand, usePendingHand } from '@/lib/replay/pending';
import { REPLAY_ROUTES } from '@/lib/replay/routes';
import * as Crypto from 'expo-crypto';
import { setHandDraft, updateHandDraft } from '@/lib/hand/store';
import { HAND_ROUTES } from '@/lib/hand/routes';
import { replayDraft, withTold } from '@/lib/replay/draft';
import { chips, describeHand, fromTold, heroIndex, normPos, type Assumption, type ReplayHand, type ToldHand } from '@/lib/replay/web/replay';
import { t as tr } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';

const POSITIONS = ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const EDITABLE: Assumption['key'][] = ['blinds', 'stacks', 'open', 'cards', 'seat', 'table'];

export default function ToldRoute() {
    return (
        <AppThemeProvider>
            <Told />
        </AppThemeProvider>
    );
}

function Told() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const pending = usePendingHand();
    const copy = tr.replay.check;
    const [sheet, setSheet] = useState<FieldsSheet | null>(null);
    const [busy, setBusy] = useState(false);
    // What had to be assumed, folded away until asked for: the hand itself comes first.
    const [showAssumed, setShowAssumed] = useState(false);

    const played = useMemo((): { hand: ReplayHand | null; failed: boolean } => {
        if (!pending) return { hand: null, failed: false };
        try { return { hand: fromTold(pending.told), failed: false }; } catch { return { hand: null, failed: true }; }
    }, [pending]);

    if (!pending || !played.hand) {
        return (
            <View style={[s.container, { paddingTop: insets.top + 4 }]}>
                <NavBar title={copy.title} onBack={() => router.back()} />
                <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
                    <StatePanel title={played.failed ? copy.cantPlay : copy.gone} actionLabel={tr.replay.tell.title} onAction={() => router.replace(REPLAY_ROUTES.tell)} />
                </View>
            </View>
        );
    }

    const told = pending.told;
    const h = played.hand;
    const hero = h.seats[heroIndex(h)];
    const others = h.seats.filter((x) => x.involved && !x.hero);
    const villain = others[0];
    const bb = (n: number) => `${+(n / h.bb).toFixed(1)}bb`;
    const tell = (fn: (x: ToldHand) => ToldHand) => setPendingHand({ ...pending, told: fn(told) });

    const open = (a: Assumption) => {
        const label = copy.labels[a.key];
        const f = copy.fields;
        switch (a.key) {
            case 'blinds':
                return setSheet({ kind: 'numbers', title: label, fields: [{ label: f.sb, value: h.sb }, { label: f.bb, value: h.bb }, { label: f.ante, value: h.ante }], onApply: ([sb, big, ante]) => tell((x) => ({ ...x, blinds: { sb, bb: big, ante } })) });
            case 'stacks':
                return setSheet({
                    kind: 'numbers', title: label,
                    fields: [
                        { label: f.youBb, value: +(hero.stack / h.bb).toFixed(1) },
                        ...told.villains.map((v) => {
                            const seat = h.seats.find((x) => x.involved && !x.hero && (x.pos === normPos(v.position) || x.name === v.name));
                            return { label: f.themBb(v.name || normPos(v.position) || '?'), value: +((seat?.stack ?? 0) / h.bb).toFixed(1) };
                        }),
                    ],
                    onApply: ([you, ...them]) => tell((x) => ({ ...x, hero: { ...x.hero, stackBb: you }, villains: x.villains.map((v, i) => ({ ...v, stackBb: them[i] ?? v.stackBb })) })),
                });
            case 'open':
                return setSheet({
                    kind: 'numbers', title: label, fields: [{ label: f.openBb, value: parseFloat(a.value) || 2 }],
                    onApply: ([size]) => tell((x) => {
                        const i = x.preflop.findIndex((p) => p.move === 'raise' || p.move === 'bet');
                        return i < 0 ? x : { ...x, preflop: x.preflop.map((p, k) => (k === i ? { ...p, size: { kind: 'bb', value: size } } : p)) };
                    }),
                });
            case 'cards':
                return setSheet({
                    kind: 'text', title: label, label: villain?.name ?? label, placeholder: f.cardsHint, value: told.villains[0]?.cards ?? '',
                    onApply: (v) => tell((x) => ({ ...x, villains: x.villains.map((vv, i) => (i === 0 ? { ...vv, cards: v || null } : vv)) })),
                });
            case 'seat':
                return setSheet({ kind: 'choice', title: label, value: hero.pos, options: POSITIONS.map((p) => ({ label: p, value: p })), onApply: (p) => tell((x) => ({ ...x, hero: { ...x.hero, position: p } })) });
            case 'table':
                return setSheet({
                    kind: 'choice', title: label, value: String(h.seats.length),
                    options: [2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ label: n === 2 ? f.headsUp : f.handed(n), value: String(n) })),
                    onApply: (n) => tell((x) => ({ ...x, tableSize: Number(n) })),
                });
            default:
                return undefined;
        }
    };

    function make() {
        if (!pending) return;
        setBusy(true);
        try {
            if (pending.replayId) {
                updateHandDraft((x) => withTold(x, told), pending.replayId);
                setPendingHand(null);
                router.back();
                return;
            }
            setHandDraft(replayDraft(Crypto.randomUUID(), told, pending.event));
            setPendingHand(null);
            router.replace(HAND_ROUTES.editor);
        } catch {
            setBusy(false);
        }
    }

    return (
        <View style={[s.container, { paddingTop: insets.top + 4 }]}>
            <NavBar title={copy.title} subtitle={h.title} onBack={() => router.back()} />
            <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 120 }]}>
                <Card style={s.cards}>
                    <View style={s.line}>
                        <CardRow>{hero.cards.map((code, i) => <PlayingCard key={i} code={code} size="s" />)}</CardRow>
                        <View style={{ flex: 1 }}>
                            <Text style={t.labelL}>{copy.you}</Text>
                            <Text style={[t.numS, { color: c.textTertiary }]} numberOfLines={1}>{hero.pos} · {chips(h, hero.stack)} · {bb(hero.stack)}</Text>
                        </View>
                    </View>
                    {others.map((v) => (
                        <View key={v.pos} style={s.line}>
                            <CardRow>{v.cards.map((code, i) => <PlayingCard key={i} code={code} size="s" tone="back" />)}</CardRow>
                            <View style={{ flex: 1 }}>
                                <Text style={t.labelL}>{v.name}</Text>
                                <Text style={[t.numS, { color: c.textTertiary }]} numberOfLines={1}>{v.pos} · {chips(h, v.stack)} · {bb(v.stack)}</Text>
                            </View>
                            {v === villain && v.cards.some((x) => !x) ? (
                                <Pressable onPress={() => open({ key: 'cards', label: '', value: '' })} accessibilityRole="button" style={({ pressed }) => [s.addCards, pressed && { opacity: 0.7 }]}>
                                    <Icon name="plus" size={14} color={c.amber} />
                                    <Text style={[t.labelS, { color: c.amber }]}>{copy.addCards}</Text>
                                </Pressable>
                            ) : null}
                        </View>
                    ))}
                    {h.board.some(Boolean) ? (
                        <View style={[s.line, s.boardLine]}>
                            <Text style={[t.labelS, { color: c.textTertiary, width: 48 }]}>{copy.board.toUpperCase()}</Text>
                            <CardRow>{h.board.map((code, i) => <PlayingCard key={i} code={code} size="s" />)}</CardRow>
                        </View>
                    ) : null}
                </Card>

                {h.assumed.length ? (
                    <View style={s.assumed}>
                        <Pressable onPress={() => setShowAssumed((x) => !x)} style={s.assumedHead} hitSlop={8}
                            accessibilityRole="button" accessibilityState={{ expanded: showAssumed }}>
                            <Icon name="info" size={18} color={c.amber} />
                            <Text style={[t.labelL, { flex: 1 }]}>{copy.notTold(h.assumed.length)}</Text>
                            <Icon name={showAssumed ? 'chevron-up' : 'chevron-down'} size={18} color={c.textSecondary} />
                        </Pressable>
                        {showAssumed && h.assumed.map((a, i) => (
                            <View key={`${a.key}-${i}`} style={s.row}>
                                <View style={{ flex: 1, gap: 2 }}>
                                    <Text style={[t.labelS, { color: c.textTertiary }]}>{(copy.labels[a.key] ?? a.label).toUpperCase()}</Text>
                                    <Text style={t.bodyM}>{a.value}</Text>
                                </View>
                                {EDITABLE.includes(a.key) ? (
                                    <Pressable onPress={() => open(a)} accessibilityRole="button" hitSlop={8}>
                                        <Text style={[t.labelM, { color: c.accentInk }]}>{a.key === 'cards' ? copy.add : copy.change}</Text>
                                    </Pressable>
                                ) : null}
                            </View>
                        ))}
                    </View>
                ) : (
                    <Text style={[t.bodyS, { color: c.textTertiary }]}>{copy.allTold}</Text>
                )}

                <Card style={s.streets}>
                    {describeHand(h).map((st) => (
                        <View key={st.street} style={{ gap: 6 }}>
                            <View style={s.streetHead}>
                                <Text style={[t.labelS, { color: c.accentInk }]}>{poker[st.street].toUpperCase()}</Text>
                                {st.board.length ? <CardRow gap={3}>{st.board.map((code, i) => <PlayingCard key={i} code={code} size="xs" />)}</CardRow> : null}
                            </View>
                            <View style={s.actions}>
                                {(st.lines.length ? st.lines : [copy.noBetting]).map((line, i) => (
                                    <View key={i} style={[s.action, /^You /.test(line) && s.actionYou]}>
                                        <Text style={[t.labelS, { color: /^You /.test(line) ? c.positive : c.textSecondary }]}>{line}</Text>
                                    </View>
                                ))}
                            </View>
                        </View>
                    ))}
                </Card>
            </ScrollView>
            <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
                <Button label={pending.replayId ? copy.saveHand : copy.make} loading={busy} onPress={make} />
            </View>
            <AssumptionSheet sheet={sheet} onClose={() => setSheet(null)} />
        </View>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    container: { flex: 1, backgroundColor: c.canvas },
    content: { paddingHorizontal: 16, paddingTop: 8, gap: 14 },
    cards: { gap: 14, padding: 16 },
    line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    boardLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderSubtle, paddingTop: 14 },
    addCards: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: c.amberSoft },
    assumed: { backgroundColor: c.amberSoft, borderRadius: radius.lg, borderWidth: 1, borderColor: c.amber, padding: 14, gap: 10 },
    assumedHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10 },
    streets: { gap: 14, padding: 16 },
    streetHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    action: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: c.raised },
    actionYou: { backgroundColor: c.positiveSoft },
    footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.borderSubtle, backgroundColor: c.canvas },
});
