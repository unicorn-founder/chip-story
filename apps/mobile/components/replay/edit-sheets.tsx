// components/replay/edit-sheets.tsx
//
// What a table replay's chips open (app/replay/[id].tsx), each changing the
// replay as the web studio's Table tool does (apps/web components/editor/
// ReplayLookPanel.tsx, ReplayPanel.tsx), so both apps make the same reel:
//
//   - LookSheet (Figma 349:1562, 349:1865): the felt, rail, room and card
//     backs as swatches, the card backs of the player's own style kits, the
//     seat plates, the four-colour deck, their own seat's colour — and Draw
//     your own: a felt, card back or room drawn with Nano Banana from a few
//     words (/api/hand/image, one drawing).
//   - NamesSheet (350:1985): a name on each seat instead of its position.
//   - SoundsSheet (350:2572): each moment's sound and how loud, or silent.
//   - CoachSheet: the coach's note per street, shown or not, reworded, the
//     lesson, and Review again.
//   - ExportedSheet: after an export, saved to Photos, and where to post it.

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import { createAudioPlayer } from 'expo-audio';
import { radius, type Palette } from '@/constants/design';
import { useStyles, useTheme } from '@/hooks/use-theme';
import { Badge, Button } from '@/components/cs/controls';
import { Icon } from '@/components/cs/icon';
import { SheetGrabber } from '@/components/cs/layout';
import { SheetModal } from '@/components/cs/sheet-modal';
import { Segmented } from '@/components/cs/segmented';
import { SHARE_TARGETS, shareTo, type Rendered } from '@/components/editor/export';
import { SOUND_EFFECTS, SOUND_GROUPS, soundEffect } from '@/lib/hand/sfx';
import { supabase } from '@/services/supabase';
import { coachTold, drawPiece } from '@/lib/replay/api';
import { CUE_KINDS, DEFAULT_LOOK, lookOf, type CueKind, type ReplayDoc, type ReplayLook } from '@/lib/replay/web/replay';
import { t as tr } from '@/lib/i18n';

type Colours = typeof tr.replay.look.colours;
type Swatch = [name: keyof Colours, colour: string, edge?: string];

const FELTS: Swatch[] = [['brand', '#7658FA', '#4E2ECE'], ['green', '#35AC72', '#0E6640'], ['blue', '#3A5BD9', '#1B2E7A'], ['red', '#C8343C', '#7A1820'], ['black', '#3A3A44', '#121218'], ['teal', '#2BB3B8', '#0E5F66']];
const RAILS: Swatch[] = [['black', '#0B0B0E'], ['wood', '#5A3822'], ['cream', '#E9E2D0'], ['brand', '#5D3BE7'], ['wine', '#7A1F2B']];
const ROOMS: Swatch[] = [['night', '#0C0C16', '#181334'], ['midnight', '#0A1230', '#152457'], ['black', '#000000', '#0D0D10'], ['smoke', '#1C1C22', '#33333D']];
const BACKS: Swatch[] = [['brand', '#5D3BE7'], ['red', '#B3261E'], ['blue', '#1F6FEB'], ['black', '#111114'], ['green', '#16924A']];
const HEROES: Swatch[] = [['orange', '#F5A524'], ['pink', '#FF4D8D'], ['teal', '#2BB3B8'], ['gold', '#D4AF37'], ['white', '#FFFFFF']];

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
    const insets = useSafeAreaInsets();
    const { t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <SheetModal visible={visible} onClose={onClose} avoidKeyboard>
            <View style={[s.sheet, { paddingBottom: insets.bottom + 12 }]}>
                <SheetGrabber />
                <View style={s.head}>
                    <Text style={[t.titleM, { flex: 1 }]}>{title}</Text>
                    <Pressable onPress={onClose} accessibilityRole="button" hitSlop={10}><Text style={[t.labelM, { color: s.accentText.color }]}>{tr.common.done}</Text></Pressable>
                </View>
                <ScrollView contentContainerStyle={{ gap: 18, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
            </View>
        </SheetModal>
    );
}

function Swatches({ label, items, value, onPick }: { label: string; items: Swatch[]; value: string; onPick: (sw: Swatch) => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    return (
        <View style={{ gap: 8 }}>
            <Text style={[t.labelS, { color: c.textTertiary }]}>{label.toUpperCase()}</Text>
            <View style={s.swatches}>
                {items.map((sw) => {
                    const on = sw[1].toLowerCase() === value.toLowerCase();
                    return (
                        <Pressable key={sw[0] + sw[1]} onPress={() => onPick(sw)} accessibilityRole="button" accessibilityLabel={tr.replay.look.colours[sw[0]]} accessibilityState={{ selected: on }} style={[s.swatchRing, on && { borderColor: c.accent }]}>
                            <View style={[s.swatch, { backgroundColor: sw[1] }]} />
                        </Pressable>
                    );
                })}
            </View>
        </View>
    );
}

// ── The table ─────────────────────────────────────────────────────────

interface KitBack { id: string; name: string; url: string }

export function LookSheet({ visible, replay, onChange, onClose }: { visible: boolean; replay: ReplayDoc; onChange: (r: ReplayDoc) => void; onClose: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const copy = tr.replay.look;
    const look = lookOf(replay);
    const set = (patch: Partial<ReplayLook>) => onChange({ ...replay, look: { ...replay.look, ...patch } });
    const [kits, setKits] = useState<KitBack[]>([]);
    const [draw, setDraw] = useState<'felt' | 'cardback' | 'room' | null>(null);
    const [words, setWords] = useState('');
    const [drawing, setDrawing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // The card backs of the player's own style kits.
    useEffect(() => {
        if (!visible) return;
        void supabase.from('reel_kits').select('id, name, status, pieces').eq('status', 'ready').then(({ data }) => {
            setKits((data ?? []).flatMap((k) => {
                const v = (k.pieces as Record<string, unknown> | null)?.cardBack;
                const url = typeof v === 'string' ? v : (v as { url?: string } | null)?.url;
                return url ? [{ id: String(k.id), name: String(k.name ?? ''), url }] : [];
            }));
        });
    }, [visible]);

    async function drawIt() {
        if (!draw || words.trim().length < 3) return;
        setDrawing(true);
        setError(null);
        try {
            const url = await drawPiece(words.trim(), draw);
            set(draw === 'felt' ? { feltImage: url } : draw === 'room' ? { roomImage: url } : { backImage: url });
            setDraw(null);
            setWords('');
        } catch (e) {
            setError(e instanceof Error ? e.message : copy.drawFailed);
        } finally {
            setDrawing(false);
        }
    }

    const drawn = (url: string | undefined, onRemove: () => void) => (url ? (
        <View style={s.drawnRow}>
            <ExpoImage source={{ uri: url }} style={s.drawnThumb} contentFit="cover" />
            <Text style={[t.labelS, { flex: 1, color: c.textSecondary }]}>{copy.drawn}</Text>
            <Pressable onPress={onRemove} hitSlop={8}><Text style={[t.labelS, { color: c.negative }]}>{copy.remove}</Text></Pressable>
        </View>
    ) : null);

    return (
        <Sheet visible={visible} title={copy.title} onClose={onClose}>
            <Swatches label={copy.felt} items={FELTS} value={look.feltImage ? '' : look.felt} onPick={([, felt, edge]) => set({ felt, feltEdge: edge ?? felt, feltImage: undefined })} />
            {drawn(look.feltImage, () => set({ feltImage: undefined }))}
            <Swatches label={copy.rail} items={RAILS} value={look.rail} onPick={([, rail]) => set({ rail })} />
            <Swatches label={copy.room} items={ROOMS} value={look.roomImage ? '' : look.bg} onPick={([, bg, edge]) => set({ bg, bgEdge: edge ?? bg, roomImage: undefined })} />
            {drawn(look.roomImage, () => set({ roomImage: undefined }))}
            <Swatches label={copy.backs} items={BACKS} value={look.backImage ? '' : look.cardBack} onPick={([, cardBack]) => set({ cardBack, backImage: undefined })} />
            {drawn(look.backImage, () => set({ backImage: undefined }))}
            {kits.length ? (
                <View style={{ gap: 8 }}>
                    <Text style={[t.labelS, { color: c.textTertiary }]}>{copy.fromStyles.toUpperCase()}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                        {kits.map((k) => (
                            <Pressable key={k.id} onPress={() => set({ backImage: k.url })} accessibilityRole="button" accessibilityLabel={k.name} style={[s.kitBack, look.backImage === k.url && { borderColor: c.accent }]}>
                                <ExpoImage source={{ uri: k.url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                            </Pressable>
                        ))}
                    </ScrollView>
                </View>
            ) : null}
            <View style={{ gap: 8 }}>
                <Text style={[t.labelS, { color: c.textTertiary }]}>{copy.plates.toUpperCase()}</Text>
                <Segmented options={[{ key: 'light', label: copy.light }, { key: 'dark', label: copy.dark }]} value={look.plate} onChange={(plate) => set({ plate })} />
            </View>
            <View style={s.switchRow}>
                <Text style={[t.bodyM, { flex: 1 }]}>{copy.fourColour}</Text>
                <Switch value={look.fourColour} onValueChange={(fourColour) => set({ fourColour })} trackColor={{ true: c.accent }} />
            </View>
            <Swatches label={copy.hero} items={[['orange', DEFAULT_LOOK.hero], ...HEROES.slice(1)]} value={look.hero} onPick={([, hero]) => set({ hero })} />

            <View style={s.drawBox}>
                <View style={s.drawHead}><Icon name="wand" size={16} color={c.accentInk} /><Text style={t.labelL}>{copy.draw}</Text></View>
                <Segmented
                    options={[{ key: 'felt', label: copy.felt }, { key: 'cardback', label: copy.backs }, { key: 'room', label: copy.room }]}
                    value={draw ?? 'felt'} onChange={(k) => setDraw(k)}
                />
                <TextInput
                    value={words} onChangeText={setWords} onFocus={() => setDraw((d) => d ?? 'felt')}
                    placeholder={copy.drawHint} placeholderTextColor={c.textTertiary} style={[t.bodyM, s.input]} maxLength={200} accessibilityLabel={copy.draw}
                />
                {error ? <Text style={[t.bodyS, { color: c.amber }]}>{error}</Text> : null}
                <Button label={drawing ? copy.drawing : copy.drawGo} loading={drawing} disabled={words.trim().length < 3} size="sm" onPress={() => void drawIt()} />
            </View>

            {replay.look ? <Button label={copy.reset} variant="ghost" size="sm" onPress={() => onChange({ ...replay, look: undefined })} /> : null}
        </Sheet>
    );
}

// ── Players ───────────────────────────────────────────────────────────

export function NamesSheet({ visible, replay, onChange, onClose }: { visible: boolean; replay: ReplayDoc; onChange: (r: ReplayDoc) => void; onClose: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const copy = tr.replay.names;
    const setName = (key: string, v: string) => {
        const names = { ...replay.names, [key]: v.slice(0, 18) };
        if (!v.trim()) delete names[key];
        onChange({ ...replay, names: Object.keys(names).length ? names : undefined });
    };
    return (
        <Sheet visible={visible} title={copy.title} onClose={onClose}>
            <Text style={[t.bodyS, { color: c.textSecondary }]}>{copy.hint}</Text>
            {replay.hand.seats.map((seat) => {
                const key = seat.hero ? 'HERO' : seat.pos;
                return (
                    <View key={key} style={s.nameRow}>
                        <Text style={[t.labelM, { width: 56, color: seat.hero ? c.accentInk : c.textSecondary }]}>{seat.hero ? copy.you : seat.pos}</Text>
                        <TextInput
                            defaultValue={replay.names?.[key] ?? ''} placeholder={seat.hero ? copy.you : copy.placeholder(seat.name)} placeholderTextColor={c.textTertiary}
                            onEndEditing={(e) => setName(key, e.nativeEvent.text)} style={[t.bodyM, s.input, { flex: 1 }]} maxLength={18} accessibilityLabel={seat.pos}
                        />
                    </View>
                );
            })}
        </Sheet>
    );
}

// ── Sounds ────────────────────────────────────────────────────────────

const VOLUMES = [0.5, 1, 1.5];

export function SoundsSheet({ visible, replay, onChange, onClose }: { visible: boolean; replay: ReplayDoc; onChange: (r: ReplayDoc) => void; onClose: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const copy = tr.replay.sounds;
    const [picking, setPicking] = useState<CueKind | null>(null);
    const silent = !!replay.sounds && CUE_KINDS.every((k) => replay.sounds?.[k.kind]?.fx === null);
    const cur = (kind: CueKind) => {
        const def = CUE_KINDS.find((k) => k.kind === kind)!;
        const own = replay.sounds?.[kind];
        return { fx: own ? own.fx : def.fx, volume: own?.volume ?? 1 };
    };
    const set = (kind: CueKind, patch: Partial<{ fx: string | null; volume: number }>) =>
        onChange({ ...replay, sounds: { ...replay.sounds, [kind]: { ...cur(kind), ...patch } } });
    const hear = (id: string | null) => {
        const fx = id ? soundEffect(id) : undefined;
        if (!fx) return;
        const p = createAudioPlayer(fx.source);
        p.play();
        setTimeout(() => p.remove(), Math.max(1500, fx.length * 1000 + 500));
    };
    return (
        <Sheet visible={visible} title={copy.title} onClose={onClose}>
            <Text style={[t.bodyS, { color: c.textSecondary }]}>{copy.hint}</Text>
            <View style={s.switchRow}>
                <Text style={[t.bodyM, { flex: 1 }]}>{silent ? copy.silent : copy.allOn}</Text>
                <Switch
                    value={!silent} trackColor={{ true: c.accent }}
                    onValueChange={(on) => onChange({ ...replay, sounds: on ? undefined : Object.fromEntries(CUE_KINDS.map((k) => [k.kind, { fx: null, volume: 1 }])) })}
                />
            </View>
            {CUE_KINDS.map((k) => {
                const { fx, volume } = cur(k.kind);
                const open = picking === k.kind;
                return (
                    <View key={k.kind} style={s.cue}>
                        <Pressable onPress={() => setPicking(open ? null : k.kind)} style={s.cueHead} accessibilityRole="button">
                            <Text style={[t.labelL, { flex: 1 }]}>{copy.kinds[k.kind]}</Text>
                            <Text style={[t.bodyS, { color: fx ? c.textSecondary : c.textTertiary }]}>{fx ? soundEffect(fx)?.name ?? fx : copy.none}</Text>
                            <Icon name="more" size={16} color={c.textTertiary} />
                        </Pressable>
                        {fx ? (
                            <View style={s.volumes}>
                                {VOLUMES.map((v) => (
                                    <Pressable key={v} onPress={() => set(k.kind, { volume: v })} style={[s.vol, volume === v && s.volOn]}>
                                        <Text style={[t.labelS, { color: volume === v ? c.onAccent : c.textSecondary }]}>{Math.round(v * 100)}%</Text>
                                    </Pressable>
                                ))}
                                <Pressable onPress={() => hear(fx)} hitSlop={8} accessibilityRole="button"><Icon name="play" size={16} color={c.accentInk} /></Pressable>
                            </View>
                        ) : null}
                        {open ? (
                            <View style={s.picker}>
                                <Pressable onPress={() => { set(k.kind, { fx: null }); setPicking(null); }} style={[s.pick, !fx && s.pickOn]}><Text style={[t.labelS, { color: !fx ? c.onAccent : c.text }]}>{copy.none}</Text></Pressable>
                                {SOUND_GROUPS.map((g) => SOUND_EFFECTS.filter((e) => e.group === g.key).map((e) => (
                                    <Pressable key={e.id} onPress={() => { set(k.kind, { fx: e.id }); hear(e.id); }} style={[s.pick, fx === e.id && s.pickOn]}>
                                        <Text style={[t.labelS, { color: fx === e.id ? c.onAccent : c.text }]}>{e.name}</Text>
                                    </Pressable>
                                )))}
                            </View>
                        ) : null}
                    </View>
                );
            })}
        </Sheet>
    );
}

// ── The coach ─────────────────────────────────────────────────────────

const TONE = { good: 'positive', ok: 'positive', close: 'amber', mistake: 'negative', none: 'neutral' } as const;

export function CoachSheet({ visible, replay, onChange, onClose }: { visible: boolean; replay: ReplayDoc; onChange: (r: ReplayDoc) => void; onClose: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const copy = tr.replay.coach;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const coach = replay.coach;
    if (!coach) return null;
    const setStreet = (i: number, patch: Partial<typeof coach.streets[number]>) =>
        onChange({ ...replay, coach: { ...coach, streets: coach.streets.map((x, k) => (k === i ? { ...x, ...patch } : x)) } });
    const again = async () => {
        setBusy(true);
        setError(null);
        try { onChange({ ...replay, coach: await coachTold(replay.told), mode: 'review' }); }
        catch (e) { setError(e instanceof Error ? e.message : copy.failed); }
        finally { setBusy(false); }
    };
    return (
        <Sheet visible={visible} title={copy.title} onClose={onClose}>
            <Text style={[t.bodyS, { color: c.textSecondary }]}>{replay.mode === 'review' ? copy.reviewMode : copy.storyMode}</Text>
            {coach.streets.map((st, i) => (
                <View key={st.street} style={[s.note, !st.on && { opacity: 0.55 }]}>
                    <View style={s.noteHead}>
                        <Text style={[t.labelS, { color: c.accentInk }]}>{st.street.toUpperCase()}</Text>
                        <Badge label={st.label} tone={TONE[st.verdict]} />
                        <View style={{ flex: 1 }} />
                        <Text style={[t.labelS, { color: c.textTertiary }]}>{copy.show}</Text>
                        <Switch value={st.on} onValueChange={(on) => setStreet(i, { on })} trackColor={{ true: c.accent }} />
                    </View>
                    <TextInput defaultValue={st.note} multiline onEndEditing={(e) => setStreet(i, { note: e.nativeEvent.text.slice(0, 220) })} style={[t.bodyM, s.noteText]} accessibilityLabel={st.street} />
                    {st.need != null || st.have != null ? <Text style={[t.numS, { color: c.textTertiary }]}>{copy.stats(st.need != null ? Math.round(st.need) : null, st.have != null ? Math.round(st.have) : null)}</Text> : null}
                </View>
            ))}
            <View style={s.note}>
                <Text style={[t.labelS, { color: c.accentInk }]}>{copy.lesson.toUpperCase()}</Text>
                <TextInput defaultValue={coach.lesson} multiline onEndEditing={(e) => onChange({ ...replay, coach: { ...coach, lesson: e.nativeEvent.text.slice(0, 110) } })} style={[t.bodyM, s.noteText]} accessibilityLabel={copy.lesson} />
            </View>
            {error ? <Text style={[t.bodyS, { color: c.amber }]}>{error}</Text> : null}
            <Button label={busy ? tr.replay.replay.reviewing : copy.again} icon="rotate" variant="secondary" size="sm" loading={busy} onPress={() => void again()} />
            <Text style={[t.caption, { color: c.textTertiary }]}>{copy.equityNote}</Text>
        </Sheet>
    );
}

// ── After an export ───────────────────────────────────────────────────

export function ExportedSheet({ file, onClose }: { file: Rendered | null; onClose: () => void }) {
    const { c, t } = useTheme();
    const s = useStyles(makeStyles);
    const [busy, setBusy] = useState(false);
    return (
        <Sheet visible={!!file} title={tr.replay.replay.exported} onClose={onClose}>
            <View style={s.targets}>
                {SHARE_TARGETS.map((x) => (
                    <Pressable
                        key={x.key} disabled={busy} accessibilityRole="button" accessibilityLabel={x.label}
                        onPress={() => { if (!file) return; setBusy(true); void shareTo(x.key, file).finally(() => setBusy(false)); }}
                        style={({ pressed }) => [s.target, pressed && { opacity: 0.8 }]}
                    >
                        <View style={[s.targetIcon, { backgroundColor: x.colors[0] }]}><Icon name={x.icon} size={20} color="#FFFFFF" /></View>
                        <Text style={[t.labelS, { color: c.textSecondary }]} numberOfLines={1}>{x.label}</Text>
                    </Pressable>
                ))}
            </View>
            {busy ? <ActivityIndicator color={c.accent} /> : null}
        </Sheet>
    );
}

const makeStyles = (c: Palette) => StyleSheet.create({
    sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 8, maxHeight: '88%', gap: 12 },
    head: { flexDirection: 'row', alignItems: 'center' },
    accentText: { color: c.accentInk },
    swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    swatchRing: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
    swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.2)' },
    kitBack: { width: 48, height: 68, borderRadius: 8, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent', backgroundColor: c.raised },
    drawnRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -8 },
    drawnThumb: { width: 36, height: 36, borderRadius: 8, backgroundColor: c.raised },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    drawBox: { gap: 10, padding: 14, borderRadius: radius.lg, backgroundColor: c.accentSoft },
    drawHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    input: { color: c.text, backgroundColor: c.raised, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 11 },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    cue: { gap: 8, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.borderSubtle, paddingBottom: 12 },
    cueHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    volumes: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    vol: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: c.raised },
    volOn: { backgroundColor: c.accent },
    picker: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    pick: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: c.raised },
    pickOn: { backgroundColor: c.accent },
    note: { gap: 8, padding: 12, borderRadius: radius.md, backgroundColor: c.raised },
    noteHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    noteText: { color: c.text, padding: 0 },
    targets: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
    target: { width: 64, alignItems: 'center', gap: 6 },
    targetIcon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
