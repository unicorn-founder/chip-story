// app/hand/editor.tsx
//
// Hand reel — the editor, laid out like the story editor and CapCut
// (components/editor/chrome.tsx): the reel preview on a stage, a playback row
// (fullscreen · time · play · undo/redo), the clip as a frame strip with the
// street lines you drag to nudge, and a track per layer — zoomable with a pinch
// or − / + (components/hand/zoom-timeline) to place things to the tenth of a
// second. Any number of texts, runout overlays (card or strip), photos, GIFs
// and sounds can go on the reel,
// each with its own span: select a bar to trim either end or move it, Split it
// at the playhead (an overlay that leaves and comes back is two), Duplicate,
// bring it forward or delete it. On the preview a layer has the same controls
// as in the story and recap editor (components/editor/layer-handle): drag with
// centre snapping, the corner handle or a pinch to resize, a twist to rotate,
// ✕ to delete; tapping a selected text edits it. Export renders one transparent PNG per stretch
// in which nothing changes, composites them onto the clip with ffmpeg-kit —
// GIFs on top, still moving, and added sounds mixed in — saves the reel to
// Photos and opens "Ready to post" (Figma 61:1083). With a creator profile the
// reel ends on an end card after the clip; the timeline runs on through it and
// the preview plays it, as the export does.
//
// The export runs in the background: a progress pill takes Save and Export's
// place in the top bar (tap it to stop), the editor stays usable, and the app
// may be left — the captures and ffmpeg wait until it's back (lib/foreground),
// a replay's table is drawn on by the backend meanwhile. Only leaving the
// editor asks first. Preview (the top bar, or fullscreen in the playback row)
// plays the whole reel full screen from the start, with a playhead and Export
// at its foot (components/hand/preview-bar).
//
// Audio → Your voice makes voice-overs in the creator's own (cloned) voice
// (components/hand/voice-sheet, lib/hand/voice): each lands at the playhead as
// a voice layer carrying its words, drawn as subtitles in the preview and the
// export (lib/hand/captions). Tapping the subtitles selects their voice-over;
// drag them to move them. A voice layer's Subtitles tool turns them on and off,
// or hears a voice-over recorded here for its words.
//
// Opened while the read is still running, it shows the progress and fills in
// as the result lands.
//
// A table replay (HandDraft.replay, lib/replay/draft.ts) opens here too: its
// table plays where the clip would (components/replay/replay-table.tsx), under
// the same layers, sounds and end card. Its tools are the hand it was told
// from (Check the hand), the table's look, the players' names and each
// moment's sound (components/replay/
// edit-sheets.tsx) instead of Cards, Action, Auto layout and Overlay, which
// work on a filmed hand's read. Its export has the backend render the table
// as the clip (lib/replay/api.ts tableVideo) while the phone captures the
// overlays, and lays them over it once both are done.

import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Keyboard, PanResponder, PixelRatio, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useNavigation, useRouter, type Href } from 'expo-router';
import { usePreventRemove } from '@react-navigation/native';
import { useEvent, useEventListener } from 'expo';
import { useVideoPlayer } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { captureRef, type CaptureOptions } from 'react-native-view-shot';
import * as Haptics from 'expo-haptics';
import * as FileSystem from 'expo-file-system/legacy';
import type { GiphyMedia } from '@giphy/react-native-sdk';
import { font, radius } from '@/constants/design';
import { AppThemeProvider, useTheme } from '@/hooks/use-theme';
import { Icon } from '@/components/cs/icon';
import { StatePanel } from '@/components/cs/layout';
import { CardRow, PlayingCard } from '@/components/hand/playing-card';
import { CardPickerSheet } from '@/components/hand/card-picker-sheet';
import { CheckReadSheet } from '@/components/hand/check-read';
import { HandChatSheet } from '@/components/hand/hand-chat-sheet';
import { HandSheet, type HandSheetTab } from '@/components/hand/hand-sheet';
import { CreateKitSheet } from '@/components/hand/create-kit-sheet';
import { applyOps } from '@/lib/hand/chat';
import { ReadySheet } from '@/components/hand/ready-sheet';
import { featureDefault, recordFeature } from '@/lib/hand/clip-upload';
import { CreatorSheet } from '@/components/hand/creator-sheet';
import { CANVAS_H, CANVAS_W, ReelOverlay, STAMP_PART, type PartRect } from '@/components/hand/reel-overlay';
import { SafePanel } from '@/components/hand/safe-panel';
import { getPostingTo, hitText, platformOf, safeFor, usePostingTo, type PlatformId } from '@/lib/hand/platforms';
import { fixed, issuesOf, type Issue } from '@/lib/hand/coverage';
import { getEquityAnim, useEquityAnim, type EquityAnim } from '@/lib/hand/motion';
import { EndCard, endCardOf } from '@/components/hand/end-card';
import { ReelPreview, frameAt } from '@/components/hand/reel-preview';
import { TimelineStrip, type TimelineMarker } from '@/components/hand/timeline-strip';
import { ReelTracks, TRACK_INSET, type SpanEdge, type Track } from '@/components/hand/reel-tracks';
import { ZoomTimeline } from '@/components/hand/zoom-timeline';
import { CenterGuides, LayerHandle, type Guides, type LayerBox, type LayerChange } from '@/components/editor/layer-handle';
import { StylePanel, type StyleTab } from '@/components/hand/style-panel';
import { LibraryPanel, type PickedAsset } from '@/components/hand/library-panel';
import { SfxPanel } from '@/components/hand/sfx-panel';
import { RecordPanel } from '@/components/hand/record-panel';
import { VoiceSheet } from '@/components/hand/voice-sheet';
import { ReplayTable } from '@/components/replay/replay-table';
import { LookSheet, NamesSheet, SoundsSheet } from '@/components/replay/edit-sheets';
import { isTableSound, lineUpVoices, replayCaptionY, tableHome, watermarkUnder, withKit, withReplay, withStyle } from '@/lib/replay/draft';
import { replayStory } from '@/lib/replay/voice';
import { setPendingHand } from '@/lib/replay/pending';
import { REPLAY_ROUTES } from '@/lib/replay/routes';
import { tableVideo } from '@/lib/replay/api';
import { timesAway, whenActive } from '@/lib/foreground';
import { PREVIEW_BAR_H, PreviewBar } from '@/components/hand/preview-bar';
import { TABLE_SCALE, replayLength, tableMove, tablePlace, tableRect, type ReplayDoc, type TablePlace } from '@/lib/replay/web/replay';
import { captionBox } from '@/components/hand/reel-overlay';
import { captionCuts, captionsAt, type CaptionShot } from '@/lib/hand/captions';
import { storyOf, subtitlesFor, type VoiceOver } from '@/lib/hand/voice';
import { ensureSfx, keepSoundEffect, type SoundChoice } from '@/lib/hand/sfx';
import { endCardFrames, normalizeDesign } from '@/lib/hand/end-card-design';
import { endCardSoundFile, useEndCardSounds } from '@/lib/hand/end-card-music';
import { presentSounds, roleOf, sameSounds, soundsOf } from '@/lib/hand/autosound';
import { MAX_LEVEL, fxLevel, heard, soundRows, withFxLevel, withRowLevel, type SoundRow } from '@/lib/hand/sound-levels';
import { useLayerSounds } from '@/lib/hand/layer-sounds';
import { GifSheet } from '@/components/editor/sheets';
import { TextComposer } from '@/components/editor/text-composer';
import type { ReelStyle } from '@/lib/hand/style';
import { Panel, PlaybackRow, RoundTool, Slider, Toolbar, TopBar, type ToolItem, type TopBarBusy, useEditorColors } from '@/components/editor/chrome';
import { HAND_ROUTES } from '@/lib/hand/routes';
import { startRead, workDir } from '@/lib/hand/read';
import { compositeAndSave, exportDir, saveStill, type ExportedReel } from '@/lib/hand/export';
import { uploadExport } from '@/lib/sync/reels';
import { BADGE_PLACE, TEXT_FADES, badgeLayer, kitPieceLayer, withAutoEdit, withAutoSounds, type KitPieceChoice } from '@/lib/hand/autoedit';
import { ensureKitSounds, kitById, useKit, useKits, type Kit, type KitSoundSlot } from '@/lib/hand/kits';
import { densityOf, presentLayers, storedPlace } from '@/lib/hand/density';
import { brandOf, creatorAsked, creatorRestored, endsOnCard, getCreator, setCreator, skipCreator, useCreator, type CreatorProfile } from '@/lib/hand/creator';
import {
    actionSummary, buildStates, clock, clockTenths, countCuts, equityChanges, hasStacks, hookSuggestions, madeHand, resultTime, stateAt, STAMP_LABEL, type OverlayState,
} from '@/lib/hand/timeline';
import {
    BOARD_AT, DEFAULT_LAYOUT, MAX_FADE, MEDIA_W, MIN_SPAN, PLATES_AT, fadesOf, hasFade, getHandDraft, isVisual, layersOf, newLayerId, problemSlots, setSlot, shownAt, slotCard, slotTitle,
    stampSpanOf, styleOf, updateHandDraft, useHandDraft, usedCards, withDefaultReveals,
    type AudioLayer, type BadgeLayer, type HandDraft, type Placement, type ReelLayer, type RunoutLayer, type Slot, type StampKind, type TextLayer, type TextLook, type VisualLayer,
} from '@/lib/hand/store';
import type { ActionType } from '@/lib/hand/hand';
import { ExportCancelled, REEL_H, REEL_W, analyzeLoudness, cancelComposite, extractSound, probeDuration, type GifOverlay, type OverlayLayer, type SoundMix } from '@/lib/hand/video';
import { formatNumber, t as tr } from '@/lib/i18n';
import { poker } from '@/lib/i18n/poker';
import { playerName } from '@/lib/i18n/hand/names';
import { analytics } from '@/services/mixpanel';

export default function HandEditorRoute() {
    return (
        <AppThemeProvider>
            <HandEditor />
        </AppThemeProvider>
    );
}

/** The id the preview gives a new text while it is being written. */
const NEW_TEXT = 'new-text';

type PanelKey = 'cards' | 'overlay' | 'stamp' | 'audio' | 'style' | 'photo' | 'video' | 'volume' | 'fade' | 'safe' | 'sfx' | 'record';
type ReplaySheetKey = 'table' | 'players' | 'sounds';

/** The preview toggle's order: no platform UI, then each platform's. */
const PREVIEW_CYCLE: (PlatformId | null)[] = [null, 'ig-reels', 'ig-stories', 'tiktok'];

/** What the hidden export canvas is drawing right now. */
interface ExportJob {
    state: OverlayState | null;
    layers: VisualLayer[];
    stamp: string | null;
    eventName: string | null;
    location: string | null;
    watermark: boolean;
    /** A replay's watermark under its table (lib/replay/draft watermarkUnder). */
    watermarkAt?: { x: number; y: number } | null;
    style: ReelStyle;
    kit: Kit | null;
    /** Set for the still fallback: the frame under the overlay. */
    background: string | null;
    /** Set to draw the end card instead of the layers, at `endCardT` seconds into it. */
    endCard?: CreatorProfile;
    endCardT?: number;
    /** The moment drawn, so equities show part of the way through animating. */
    counting?: { states: OverlayState[]; t: number; mode: EquityAnim };
    /** Subtitles drawn on top (the still, and the subtitle frames, which draw nothing else), the word being said in `captionColor`. */
    captions?: CaptionShot[];
    captionColor?: string;
}


type ExportPhase = 'table' | 'render' | 'compose' | 'save';
const PHASE_LABEL: Record<ExportPhase, string> = tr.hand.editor.phase;

const STAMPS: StampKind[] = ['none', 'win', 'eliminated', 'win-eliminated', 'doubled', 'bad-beat', 'cooler'];
const ACTION_SHORT: Record<ActionType, string> = { post: 'P', check: 'X', bet: 'B', call: 'C', raise: 'R', allin: 'AI', fold: 'F' };
const LAYER_COLOR: Record<ReelLayer['kind'], string> = { text: '#7C5CFF', runout: '#5D3BE7', players: '#4E6BF2', image: '#2F80C9', gif: '#C2407A', badge: '#D1497B', audio: '#0E8A9C' };
const HISTORY = 50;
/** A volume or level as the language writes a percentage. */
const pct = (v: number) => formatNumber(v, { style: 'percent', maximumFractionDigits: 0 });
const TOP_H = 52;
const PLAYBACK_H = 40;
/** Frame strip, tracks and toolbar, or a panel: one height, so the preview never jumps. */
const BOTTOM_H = 268;
/** The grip between the preview and the deck: drag it up for a taller timeline. */
const HANDLE_H = 16;
/** The least the preview shrinks to when the deck is dragged up. */
const MIN_STAGE_H = 180;

/** view-shot sizes in points on iOS (rendered at screen scale) and pixels on Android. */
const shotSize = () => (Platform.OS === 'ios'
    ? { width: REEL_W / PixelRatio.get(), height: REEL_H / PixelRatio.get() }
    : { width: REEL_W, height: REEL_H });

const nextPaint = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The visual layers showing at `t`, bottom first; GIFs left out for the export, which overlays them itself. */
function visibleAt(layers: ReelLayer[], t: number, gifs = true): VisualLayer[] {
    return layers.filter(isVisual).filter((l) => shownAt(l, t) && (gifs || l.kind !== 'gif'));
}

/** Where the stamp starts by default: when the hand is decided, or the last change. */
function stampFrom(d: HandDraft, states: OverlayState[]): number {
    return resultTime(d) ?? states[states.length - 1]?.t0 ?? (d.clip.duration || 1) * 0.8;
}

/** A runout overlay's styles: one card, one strip, or separate (the players' plates and the board, as the web draws them). */
type RunoutStyle = 'card' | 'strip' | 'separate';

/** The style the style button goes to next: card, strip, separate, card. */
const nextStyle = (l: RunoutLayer): RunoutStyle => (l.variant === 'card' ? 'strip' : l.variant === 'strip' ? 'separate' : 'card');

function layerLabel(l: ReelLayer): string {
    if (l.kind === 'text') return l.text;
    if (l.kind === 'runout') return l.variant === 'strip' ? tr.hand.editor.runoutStrip : l.variant === 'board' ? tr.hand.board : tr.hand.editor.runoutCard;
    if (l.kind === 'players') return tr.hand.editor.players;
    if (l.kind === 'image') return l.sticker ? tr.hand.editor.sticker : tr.hand.editor.photo;
    if (l.kind === 'gif') return 'GIF';
    if (l.kind === 'badge') return `@${l.handle}`;
    return l.name;
}

const LAYER_ICON = { text: 'type', runout: 'layers', players: 'users', image: 'image', gif: 'sparkles', badge: 'user', audio: 'music' } as const;

/** A style kit's sounds as Sound FX lists them. */
const KIT_SOUND_NAME: Record<KitSoundSlot, string> = tr.hand.editor.kitSound;

/** No layer changed since the draft was made: auto edit may still lay it out. */
const untouched = (x: HandDraft) => !x.layers || JSON.stringify(x.layers) === JSON.stringify(layersOf({ ...x, layers: undefined }));

/** A span trimmed at one end or moved, kept inside the clip and, for a sound, inside the sound. */
function spanned(l: ReelLayer, from: number, to: number, edge: SpanEdge, dur: number): ReelLayer {
    const curTo = Math.min(l.to, dur);
    // A sound can't start before its file does or run past its end.
    const soundStart = l.kind === 'audio' ? l.from - l.offset : -Infinity;
    const soundEnd = l.kind === 'audio' ? soundStart + l.length : Infinity;
    if (edge === 'start') {
        const f = Math.max(0, soundStart, Math.min(curTo - MIN_SPAN, from));
        return l.kind === 'audio' ? { ...l, from: f, offset: l.offset + (f - l.from) } : { ...l, from: f, to: curTo };
    }
    if (edge === 'end') return { ...l, to: Math.min(dur, soundEnd, Math.max(l.from + MIN_SPAN, to)) };
    const len = curTo - l.from;
    const f = Math.max(0, Math.min(dur - len, from));
    return { ...l, from: f, to: f + len };
}

/** A kit on the draft: a replay's table dressed with it, a filmed hand laid out again with its pieces. */
function kitOn(x: HandDraft, kid: string | null): HandDraft {
    if (x.replay) return withKit(x, kitById(kid));
    return withAutoEdit({ ...x, kitId: kid }, buildStates(x), { style: styleOf(x), creator: getCreator(), kit: kitById(kid) });
}

function HandEditor() {
    const router = useRouter();
    const navigation = useNavigation();
    const insets = useSafeAreaInsets();
    const { width: SW, height: SH } = useWindowDimensions();
    const { c, t } = useTheme();
    const e = useEditorColors();
    const d = useHandDraft();
    const [time, setTime] = useState(0);
    const [playing, setPlaying] = useState(false);
    /** A layer id, or 'streets' | 'action' | 'stamp' | 'sound'. */
    const [selected, setSelected] = useState<string | null>(null);
    const [panel, setPanel] = useState<PanelKey | null>(null);
    /** A text being written in the composer: a layer's id, or null for a new one. */
    const [writing, setWriting] = useState<{ id: string | null; text: string; look: TextLook } | null>(null);
    const [composerH, setComposerH] = useState(200);
    const [gifOpen, setGifOpen] = useState(false);
    const [styleTab, setStyleTab] = useState<StyleTab>('kit');
    const [preview, setPreview] = useState(false);
    /** Whether the reel was playing when a drag on the preview's playhead began. */
    const scrubbedFrom = useRef(false);
    /** The deck's height, dragged taller with the handle above the playback row; never below BOTTOM_H. */
    const [bottomH, setBottomH] = useState(BOTTOM_H);
    const [slot, setSlotOpen] = useState<Slot | null>(null);
    const [kb, setKb] = useState(0);
    /** The export under way, in the background: its step and how far the whole of it is (0–1). */
    const [phase, setPhase] = useState<{ step: ExportPhase; progress: number } | null>(null);
    /** "No need to wait here", for the first seconds of an export. */
    const [exportHint, setExportHint] = useState(false);
    const [job, setJob] = useState<ExportJob | null>(null);
    const [exported, setExported] = useState<ExportedReel | null>(null);
    const [ready, setReady] = useState(false);
    /** The creator profile sheet: asked before the first export, or opened from End card. */
    const [creatorOpen, setCreatorOpen] = useState(false);
    const [chatOpen, setChatOpen] = useState(false);
    /** Check the read in a sheet: the Cards tool, once there's a read to check against. */
    const [checkOpen, setCheckOpen] = useState(false);
    /** The players and betting sheet (the Action tool), on the tab it shows; null when closed. */
    const [handSheet, setHandSheet] = useState<HandSheetTab | null>(null);
    const [createKitOpen, setCreateKitOpen] = useState(false);
    /** Voice-overs in the creator's own voice (Audio → Your voice), and the script being written there, kept while the sheet is closed. */
    const [voiceOpen, setVoiceOpen] = useState(false);
    const [voiceScript, setVoiceScript] = useState('');
    /** A table replay's sheet open: the table's look, the players' names, the sounds. */
    const [replaySheet, setReplaySheet] = useState<ReplaySheetKey | null>(null);
    /** The voice layer being heard for its subtitles (one chat message, a few seconds). */
    const [hearing, setHearing] = useState<string | null>(null);
    /** Subtitles being dragged on the preview: whose, and where their centre is now (fractions of the canvas). */
    const [capDrag, setCapDrag] = useState<{ id: string; at: { x: number; y: number } } | null>(null);
    /** A replay's table while its handle is dragged or pinched (selected 'table'); saved on release. */
    const [tableDrag, setTableDrag] = useState<TablePlace | null>(null);
    /** A kit started from this reel (Style's New, or the chat): picked for it once it's drawn. */
    const [pendingKit, setPendingKit] = useState<string | null>(null);
    const kitsNow = useKits();
    const [creatorMode, setCreatorMode] = useState<'export' | 'edit'>('edit');
    const openCreator = (mode: 'export' | 'edit') => { setCreatorMode(mode); setCreatorOpen(true); };
    const creator = useCreator();
    // Platform UI: the one drawn over the preview (never exported), the ones the reel is
    // checked for, and every layer's box as the hidden measuring canvas lays it out.
    const [platform, setPlatform] = useState<PlatformId | null>(null);
    const postingTo = usePostingTo();
    const [measured, setMeasured] = useState<Record<string, PartRect>>({});
    // The timeline's zoom (1 = the whole clip across the screen), how far it is scrolled,
    // and whether a drag on it is under way (the view then follows the playhead, not the finger).
    const [zoom, setZoom] = useState(1);
    const timelineScroll = useRef(0);
    const [timelineDrag, setTimelineDrag] = useState(false);
    // How equity percentages animate: the creator's preference, Count until they pick another.
    const equityAnim = useEquityAnim();
    /** The short play that shows a newly picked animation. */
    const demo = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Where each layer's box measures, the placement being dragged right now, and the centre lines it sits on.
    const [rects, setRects] = useState<Record<string, PartRect>>({});
    const [dragging, setDragging] = useState<{ id: string; place: Placement } | null>(null);
    const [guides, setGuides] = useState<Guides | null>(null);
    // Undo/redo over the draft. Drags record one step when they end.
    const past = useRef<HandDraft[]>([]);
    /** The export popup's Cancel: the capture stops at its next frame, the composite at once (lib/hand/video cancelComposite). */
    const exportStopped = useRef(false);
    /** A replay's table being drawn by the backend for the export: Cancel stops it too. */
    const tableAbort = useRef<AbortController | null>(null);
    const future = useRef<HandDraft[]>([]);
    const dragStart = useRef<HandDraft | null>(null);
    /** The draft when the hand sheet opened: what it changes is one undo step. */
    const sheetStart = useRef<HandDraft | null>(null);
    const [, setTick] = useState(0);
    const canvas = useRef<View>(null);
    const duration = d?.clip.duration ?? 0;
    // With a creator profile the reel ends on the end card: the timeline runs on past
    // the clip for as long as the export holds it, and the preview plays it there.
    // How long the end card runs, as designed in the end card editor (app/end-card.tsx).
    const endDesign = creator ? normalizeDesign(creator.endCard) : null;
    const hold = d && endDesign && endsOnCard(d.outro, creator) ? endDesign.duration : 0;
    const total = duration + hold;
    const readDone = d?.read.step === 'done';
    const reading0 = d ? d.read.step !== 'done' && d.read.step !== 'error' : true;
    const id = d?.id;

    // Preview playback: the clip itself, with its sound, in a native player. The
    // playhead follows the player while it plays; scrubbing and jumps seek it.
    const player = useVideoPlayer(d?.replay ? null : d?.clip.uri ?? null, (p) => {
        p.loop = false;
        p.timeUpdateEventInterval = 1 / 15;
    });
    useEventListener(player, 'timeUpdate', ({ currentTime }) => { if (player.playing) setTime(Math.min(duration, currentTime)); });
    // The clip stopping at its end isn't the reel stopping when the end card follows.
    const atClipEnd = () => hold > 0 && player.currentTime >= duration - 0.1;
    useEventListener(player, 'playingChange', ({ isPlaying }) => { if (isPlaying || !atClipEnd()) setPlaying(isPlaying); });
    useEventListener(player, 'playToEnd', () => { setTime(duration); if (!hold) setPlaying(false); });
    // A fade or an animating equity needs a smoother playhead than placing overlays does.
    const anyFade = (d?.layers ?? []).some((l) => l.kind !== 'audio' && hasFade(l));
    const smooth = anyFade || equityAnim !== 'none';
    useEffect(() => { player.timeUpdateEventInterval = smooth ? 1 / 30 : 1 / 15; }, [player, smooth]);
    const { status: playerStatus } = useEvent(player, 'statusChange', { status: player.status });
    // Until the player has the clip ready — and for good when it can't open it (an older
    // hand whose clip is still a Photos file the app may no longer read, which leaves the
    // player loading rather than failing) — step through the sampled frames, without sound.
    const canPlay = playerStatus === 'readyToPlay';
    const running = playing;
    const timeRef = useRef(time);
    timeRef.current = time;
    useEffect(() => {
        if (!canPlay) return;
        // Picks up where the frames left off, if the video became ready mid-play; past the
        // clip's end the end card plays on its own (below).
        if (playing && !player.playing && timeRef.current < duration - 0.05) { player.currentTime = timeRef.current; player.play(); }
        if (!playing && player.playing) player.pause();
    }, [playing, player, canPlay, duration]);
    // A replay's table is drawn for any moment: its playhead runs smoothly.
    const frameRate = d?.replay ? 30 : d?.frames?.fps ?? 6;
    // Both clocks below follow the wall clock, not their ticks: on a busy phone the ticks
    // come late, and a playhead counting them falls behind the sounds, which are then
    // seeked back again and again (a stutter). A jump made elsewhere (a seek) is taken up.
    useEffect(() => {
        if (canPlay || !playing) return;
        let base = timeRef.current, at = performance.now(), last = base;
        const timer = setInterval(() => {
            const now = timeRef.current;
            if (now >= duration) return;
            if (Math.abs(now - last) > 0.3) { base = now; at = performance.now(); }
            const next = Math.min(duration, base + (performance.now() - at) / 1000);
            last = next;
            setTime(next);
            if (next >= duration && !hold) setPlaying(false);
        }, 1000 / frameRate);
        return () => clearInterval(timer);
    }, [canPlay, playing, frameRate, duration, hold]);
    // The end card: once the clip has played out, the playhead runs on through the hold.
    useEffect(() => {
        if (!playing || !hold) return;
        let base = -1, at = 0, last = -1;
        const timer = setInterval(() => {
            const now = timeRef.current;
            if (now < duration - 0.05) return;
            if (base < 0 || Math.abs(now - last) > 0.3) { base = Math.max(now, duration); at = performance.now(); }
            const next = Math.min(total, base + (performance.now() - at) / 1000);
            last = next;
            setTime(next);
            if (next >= total) setPlaying(false);
        }, 1000 / 30);
        return () => clearInterval(timer);
    }, [playing, hold, duration, total]);
    // A voice-over being recorded: where it started. The clip and the other sounds play muted meanwhile.
    const [voice, setVoice] = useState<{ from: number } | null>(null);
    const clipVolume = d?.soundVolume ?? 1;
    const clipMuted = clipVolume === 0 || !!voice;
    // Added sounds, voice-overs and effects heard in the preview, in step with the clip;
    // auto sounds as the reel's Sounds level has them.
    const soundsLevel = d ? soundsOf(d) : 0;
    const soundLayers = presentSounds((d?.layers ?? []).filter((l): l is AudioLayer => l.kind === 'audio'), soundsLevel);
    // The end card's music and sounds, after the clip.
    const endSounds = useEndCardSounds(hold > 0 ? endDesign : null, d?.clip.duration ?? 0);
    // At the levels the Audio panel set (lib/hand/sound-levels), as the export mixes them.
    const heardLayers = d ? soundLayers.map((l) => ({ ...l, volume: heard(d, l, true) })) : [];
    useLayerSounds([...heardLayers, ...endSounds], time, playing, !!voice);
    // Auto sounds play shared copies of the bundled effects: made once, here.
    useEffect(() => { void ensureSfx().catch(() => {}); }, []);
    useEffect(() => {
        player.volume = clipVolume;
        player.muted = clipMuted;
    }, [player, clipVolume, clipMuted]);
    /** Moves the playhead and the player with it: a scrub, a jump to a layer, a nudge. */
    const seek = (at: number) => {
        setTime(at);
        player.currentTime = Math.min(at, duration);
    };

    useEffect(() => {
        const a = Keyboard.addListener('keyboardWillShow', (ev) => setKb(ev.endCoordinates.height));
        const b = Keyboard.addListener('keyboardWillHide', () => setKb(0));
        return () => { a.remove(); b.remove(); };
    }, []);

    const states = d ? buildStates(d) : [];
    const kit = useKit(d?.kitId);
    // The style kit's own sounds, first in Sound FX.
    const styleSounds = kit?.pieces.sounds ? {
        name: kit.name,
        sounds: (Object.keys(kit.pieces.sounds) as KitSoundSlot[]).flatMap((slot) => {
            const uri = kit.soundFile(slot);
            return uri ? [{ id: `kit:${slot}`, name: KIT_SOUND_NAME[slot], length: kit.pieces.sounds![slot]!.length, icon: 'sparkles' as const, source: { uri } }] : [];
        }),
    } : undefined;
    const suggestions = d ? hookSuggestions(d, states, madeHand(d)) : [];

    // Once the cards are read and confirmed, auto edit lays the reel out (lib/hand/autoedit.ts):
    // once, and never over layers the user already changed. Auto layout does it again on request.
    const confirmed = !!d && readDone && problemSlots(d).length === 0;
    useEffect(() => {
        if (!id || !confirmed) return;
        void creatorRestored.then(() => updateHandDraft((x) => (x.autoEdited || !untouched(x) ? x
            : withAutoEdit(x, buildStates(x), { style: styleOf(x), creator: getCreator(), kit: kitById(x.kitId) })), id));
    }, [id, confirmed]);

    // The clip's loudness, once: where the players react, which auto sounds keep clear of.
    // Measured during the read for new reels; here for ones made before.
    const clipUri = d?.clip.uri;
    const loudKnown = d?.loudness !== undefined;
    useEffect(() => {
        if (!id || !clipUri || loudKnown) return;
        void analyzeLoudness(clipUri, `${workDir(id)}loudness.txt`).catch(() => [] as number[])
            .then((loudness) => updateHandDraft((x) => (x.loudness !== undefined ? x : { ...x, loudness }), id));
    }, [id, clipUri, loudKnown]);

    // Auto sounds follow the hand: laid out again whenever what they're timed to changes
    // (a street moved, the stamp changed, the loudness measured). Not an undo step of
    // its own: undo restores the hand, and the sounds follow it back.
    const soundKey = d ? JSON.stringify([d.reveals, d.board, d.stamp, d.stampSpan, d.farShownAt, d.hook, d.outro, d.clip.duration,
        d.players.map((p) => p.cards), d.actions.length, d.loudness?.length ?? -1, !!creator, kit?.id, Object.keys(kit?.pieces.sounds ?? {}).length]) : '';
    // The style kit's own sounds play from the phone: Chipmon's are copied out of the app first.
    useEffect(() => { void ensureKitSounds(kit).catch(() => {}); }, [kit]);
    const isReplay = !!d?.replay;
    useEffect(() => {
        // A replay's table has its own sounds (lib/replay/draft.ts tableSounds).
        if (!id || !confirmed || !d?.autoEdited || isReplay) return;
        updateHandDraft((x) => {
            const next = withAutoSounds(x, buildStates(x), { creator: getCreator(), kit: kitById(x.kitId) });
            return sameSounds(x.layers ?? [], next.layers ?? []) ? x : next;
        }, id);
    }, [id, confirmed, d?.autoEdited, soundKey, isReplay]);

    // Opening the editor on a finished read counts as having looked at it: the in-app banner stops.
    useEffect(() => {
        if (id && readDone) updateHandDraft((x) => (x.readSeen ? x : { ...x, readSeen: true }), id);
    }, [id, readDone]);

    // Known board cards with no reveal time get one, so they show and can be dragged.
    const boardKey = d?.board.join() ?? '';
    useEffect(() => {
        if (id && !reading0) updateHandDraft(withDefaultReveals, id);
    }, [id, reading0, boardKey]);

    // The featuring switch on the Ready sheet is recorded the first time the sheet shows it,
    // at the account's setting (on unless turned off in Profile).
    const featureSet = !!d?.feature;
    useEffect(() => {
        if (id && ready && !featureSet) void featureDefault().then((ok) => recordFeature(id, ok));
    }, [id, ready, featureSet]);

    // A kit this reel started is picked once it's drawn, as one undo step; a failed one says so.
    const pendingStatus = pendingKit ? kitsNow.find((k) => k.id === pendingKit)?.status ?? null : null;
    useEffect(() => {
        if (!pendingKit || !pendingStatus || pendingStatus === 'drawing') return;
        setPendingKit(null);
        if (pendingStatus === 'failed') { Alert.alert(tr.hand.style.kitFailed); return; }
        const cur = getHandDraft();
        if (!cur || cur.kitId === pendingKit) return;
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        past.current = [...past.current.slice(-(HISTORY - 1)), cur];
        future.current = [];
        setTick((n) => n + 1);
        updateHandDraft((x) => kitOn(x, pendingKit), cur.id);
    }, [pendingKit, pendingStatus]);

    // The export runs in the background: the editor stays usable, the app may even be left.
    // For its first seconds a line says so; the busy pill in the top bar stays.
    const exporting = !!phase;
    useEffect(() => {
        setExportHint(exporting);
        if (!exporting) return;
        const timer = setTimeout(() => setExportHint(false), 6000);
        return () => clearTimeout(timer);
    }, [exporting]);
    /** Cancel: the capture stops at its next frame, the composite at once, a table being drawn on the backend too. */
    const stopExport = () => { exportStopped.current = true; tableAbort.current?.abort(); cancelComposite(); };
    // Leaving the editor would drop the export half made: ask first.
    usePreventRemove(exporting, ({ data }) => {
        Alert.alert(tr.hand.editor.leaveTitle, tr.hand.editor.leaveBody, [
            { text: tr.hand.editor.keepGoing, style: 'cancel' },
            { text: tr.hand.editor.stopAndLeave, style: 'destructive', onPress: () => { stopExport(); navigation.dispatch(data.action); } },
        ]);
    });

    if (!d) {
        return (
            <View style={[styles.screen, { backgroundColor: e.stage, justifyContent: 'center' }]}>
                <StatePanel title={tr.hand.noHand} body={tr.hand.noHandBody} actionLabel={tr.hand.pickClip} onAction={() => router.replace(HAND_ROUTES.pick)} />
            </View>
        );
    }

    const draft = d;
    const end = duration || 1;
    // The playhead at the very end (the clip finished playing) still shows the last moment:
    // spans end exclusively, so look a hair before it.
    const viewT = Math.min(time, end - 0.01);
    /** The playhead is on the end card, after the clip: no layers, the card instead. */
    const inOutro = hold > 0 && time >= end;
    const state = stateAt(states, viewT);
    const unsure = problemSlots(draft).length;
    const reading = draft.read.step !== 'done' && draft.read.step !== 'error';
    const reelStyle = styleOf(draft);
    const density = densityOf(draft);
    const layers = layersOf(draft);
    const sel = layers.find((l) => l.id === selected) ?? null;
    const stampSpan = stampSpanOf(draft, stampFrom(draft, states));
    const stampNow = !inOutro && draft.stamp !== 'none' && shownAt(stampSpan, viewT) ? STAMP_LABEL[draft.stamp] : null;

    // ── Platform UI ────────────────────────────────────────────────────
    /** The layers these platforms' UI would cover (lib/hand/coverage), from the measured boxes. */
    function coverageOf(x: HandDraft, ids: PlatformId[]): Issue[] {
        const span = x.stamp === 'none' ? null : x === draft ? stampSpan : stampSpanOf(x, stampFrom(x, buildStates(x)));
        return issuesOf(layersOf(x).filter(isVisual), measured, ids, span, STAMP_PART);
    }
    /** "Covered by TikTok caption · WIN stamp covered by Instagram Reels buttons"; `bare` without the first "Covered by" (the Safe area list). */
    function noteOf(i: Issue, x: HandDraft = draft, bare = false): string {
        return [
            i.hits.length ? (bare ? hitText(i.hits) : tr.hand.editor.coveredBy(hitText(i.hits))) : null,
            i.stampHits.length ? tr.hand.editor.stampCovered(poker.stamps[x.stamp], hitText(i.stampHits)) : null,
        ].filter(Boolean).join(' · ');
    }
    /** Moves each covered layer the least that brings it inside the safe area: one undo step. */
    function fixIssues(list: Issue[]) {
        const safe = safeFor(getPostingTo());
        void Haptics.selectionAsync();
        setLayers((ls) => ls.map((l) => {
            const i = list.find((x) => x.id === l.id);
            return i && isVisual(l) ? fixed(l, i, safe) : l;
        }));
    }
    const issues = coverageOf(draft, postingTo);
    const selIssue = issues.find((i) => i.id === selected) ?? null;
    const cyclePlatform = () => {
        void Haptics.selectionAsync();
        setPlatform((p) => PREVIEW_CYCLE[(PREVIEW_CYCLE.indexOf(p) + 1) % PREVIEW_CYCLE.length]);
    };

    /** A user edit: one undo step. */
    function edit(fn: (x: HandDraft) => HandDraft) {
        const cur = getHandDraft();
        if (!cur) return;
        past.current = [...past.current.slice(-(HISTORY - 1)), cur];
        future.current = [];
        setTick((n) => n + 1);
        updateHandDraft(fn, cur.id);
    }

    /** A change to a table replay (its look, names, sounds): one undo step; its length, hand and table sounds follow. */
    const setReplay = (next: ReplayDoc) => edit((x) => withReplay(x, next));

    function travel(dir: 'undo' | 'redo') {
        const cur = getHandDraft();
        const from = dir === 'undo' ? past.current : future.current;
        const to = dir === 'undo' ? future.current : past.current;
        const target = from.pop();
        if (!cur || !target) return;
        to.push(cur);
        void Haptics.selectionAsync();
        updateHandDraft(() => target, cur.id);
        setTick((n) => n + 1);
    }

    /** `live`: mid-drag, no undo step of its own (recordDrag makes the drag one). */
    function setLayers(fn: (ls: ReelLayer[]) => ReelLayer[], live = false) {
        const apply = (x: HandDraft) => ({ ...x, layers: fn(layersOf(x)) });
        if (live) updateHandDraft(apply, draft.id);
        else edit(apply);
    }
    function patchLayer(lid: string, patch: Partial<ReelLayer>, live = false) {
        setLayers((ls) => ls.map((l) => (l.id === lid ? { ...l, ...patch } as ReelLayer : l)), live);
    }
    /** Adds layers on top (or, for a sound, at the end), in one step, and selects the last. */
    function addLayer(...added: ReelLayer[]) {
        const l = added[added.length - 1];
        void Haptics.selectionAsync();
        setLayers((ls) => [...ls, ...added]);
        setPanel(null);
        setSelected(l.id);
        if (!shownAt(l, time)) seek(l.from);
    }
    /** One of the reel's kit pieces at the playhead; the Style drawer stays open to add the next. */
    function addKitPiece(piece: KitPieceChoice) {
        const k = kitById(draft.kitId);
        if (!k) return;
        const l = kitPieceLayer(draft, k, piece, newSpan().from, getCreator(), styleOf(draft));
        setLayers((ls) => [...ls, l]);
        if (!shownAt(l, time)) seek(l.from);
    }

    /** New layers start at the playhead and run to the end; near the end, over the whole clip. */
    const newSpan = () => ({ from: time > end - 1 ? 0 : Math.round(time * 100) / 100, to: end });

    // A replay's streets land where the replay plays them: marked, not moved.
    const markers: TimelineMarker[] = [
        ...(!draft.clipStartsOnFlop ? [{ id: 'pre', t: 0, kind: 'street' as const, label: tr.hand.editor.preMark, fixed: true }] : []),
        ...(['flop', 'turn', 'river'] as const).flatMap((st) => (draft.reveals[st] !== null ? [{ id: st, t: draft.reveals[st]!, kind: 'street' as const, label: poker[st].toUpperCase(), fixed: !!draft.replay }] : [])),
        ...(!draft.replay && draft.kind === 'betting' && draft.farShownAt !== null && draft.farShownAt > (draft.reveals.flop ?? 0) ? [{ id: 'show', t: draft.farShownAt, kind: 'street' as const, label: tr.hand.editor.showMark }] : []),
        ...draft.actions.map((a, i) => ({ id: `a${i}`, t: a.t ?? 0, kind: 'action' as const })),
    ];

    function nudge(mid: string, at: number) {
        updateHandDraft((x) => {
            if (mid === 'show') return { ...x, farShownAt: at };
            if (mid.startsWith('a')) {
                const i = Number(mid.slice(1));
                return { ...x, actions: x.actions.map((a, k) => (k === i ? { ...a, t: at } : a)) };
            }
            // Streets keep their order: the turn cannot move before the flop.
            const r = { ...x.reveals };
            const key = mid as 'flop' | 'turn' | 'river';
            const lo = key === 'turn' ? r.flop ?? 0 : key === 'river' ? r.turn ?? r.flop ?? 0 : 0;
            const hi = key === 'flop' ? r.turn ?? x.clip.duration : key === 'turn' ? r.river ?? x.clip.duration : x.clip.duration;
            r[key] = Math.max(lo + 0.1, Math.min(hi - 0.1, at));
            return { ...x, reveals: r };
        }, draft.id);
        seek(at);
    }

    /** Makes everything since `before` one undo step; nothing when nothing changed. */
    function stepFrom(before: HandDraft | null) {
        if (before && before !== getHandDraft()) {
            past.current = [...past.current.slice(-(HISTORY - 1)), before];
            future.current = [];
            setTick((n) => n + 1);
        }
    }

    /** Brackets a drag (timeline nudge, trim, style slider): whatever changed becomes one undo step. */
    function recordDrag(on: boolean) {
        setTimelineDrag(on);
        if (on) { dragStart.current = getHandDraft(); setPlaying(false); return; }
        // A scrub changes nothing; a nudge becomes one undo step.
        const before = dragStart.current;
        dragStart.current = null;
        stepFrom(before);
    }

    function onSpan(key: string, from: number, to: number, edge: SpanEdge) {
        if (key === 'stamp') {
            updateHandDraft((x) => {
                const cur = stampSpanOf(x, stampFrom(x, buildStates(x)));
                const next = spanned({ id: 'stamp', kind: 'runout', variant: 'card', place: DEFAULT_LAYOUT.card, ...cur }, from, to, edge, end);
                return { ...x, stampSpan: { from: next.from, to: next.to } };
            }, draft.id);
            return;
        }
        setLayers((ls) => ls.map((l) => (l.id === key ? spanned(l, from, to, edge, end) : l)), true);
    }

    function togglePlay() {
        if (running) { setPlaying(false); return; }
        if (time >= total - 0.05) seek(0);
        setPlaying(true);
    }

    // ── Preview ────────────────────────────────────────────────────────
    // The whole reel full screen, as it will be exported: from the start, playing, the
    // end card included; tap to pause, drag the playhead, Export from there.
    function openPreview() {
        Keyboard.dismiss();
        setSelected(null);
        setPanel(null);
        seek(0);
        setPreview(true);
        setPlaying(true);
    }
    function closePreview() {
        setPlaying(false);
        setPreview(false);
    }
    /** A drag on the preview's playhead pauses the reel, and plays it on from there if it was playing. */
    function scrub(on: boolean) {
        if (on) { scrubbedFrom.current = running; setPlaying(false); } else if (scrubbedFrom.current) setPlaying(true);
    }
    const busy: TopBarBusy | null = phase ? {
        label: PHASE_LABEL[phase.step],
        progress: phase.progress,
        onPress: () => Alert.alert(PHASE_LABEL[phase.step], tr.hand.editor.exportBusy, [
            { text: tr.hand.editor.keepGoing, style: 'cancel' },
            { text: tr.hand.editor.stopExport, style: 'destructive', onPress: stopExport },
        ]),
    } : null;

    // ── Layer tools ────────────────────────────────────────────────────
    const canSplit = !!sel && time > sel.from + MIN_SPAN && time < Math.min(sel.to, end) - MIN_SPAN;

    /** Cuts the selected layer at the playhead into two, and selects the second. */
    function split() {
        if (!sel || !canSplit) return;
        const at = Math.round(time * 100) / 100;
        const second = { ...sel, id: newLayerId(), from: at, to: Math.min(sel.to, end), ...(sel.kind === 'audio' ? { offset: sel.offset + (at - sel.from) } : {}) } as ReelLayer;
        setLayers((ls) => ls.flatMap((l) => (l.id === sel.id ? [{ ...l, to: at }, second] : [l])));
        setSelected(second.id);
    }

    /** A copy right after the original when there's room, else over it, nudged so it shows. */
    function duplicate() {
        if (!sel) return;
        const to = Math.min(sel.to, end);
        const len = to - sel.from;
        const after = to < end - MIN_SPAN;
        const span = after ? { from: to, to: Math.min(end, to + len) } : { from: sel.from, to };
        const copy = { ...sel, id: newLayerId(), ...span } as ReelLayer;
        if (!after && 'place' in copy) copy.place = { ...copy.place, x: copy.place.x + 0.04, y: copy.place.y + 0.03 };
        if (after && copy.kind === 'audio' && copy.offset + (copy.to - copy.from) > copy.length) copy.to = copy.from + copy.length - copy.offset;
        setLayers((ls) => ls.flatMap((l) => (l.id === sel.id ? [l, copy] : [l])));
        setSelected(copy.id);
        if (!shownAt(copy, time)) seek(copy.from);
    }

    function forward() {
        if (!sel) return;
        setLayers((ls) => [...ls.filter((l) => l.id !== sel.id), sel]);
    }

    function remove(lid: string) {
        setLayers((ls) => ls.filter((l) => l.id !== lid));
        if (selected === lid) setSelected(null);
    }

    function resetPlace(l: VisualLayer) {
        // A style kit's pieces have no default spot of their own: Auto layout puts them back.
        if (l.kitPart && l.kind !== 'text') return;
        const place = l.kind === 'text' ? DEFAULT_LAYOUT.hook : l.kind === 'runout' ? (l.variant === 'board' ? BOARD_AT : DEFAULT_LAYOUT[l.variant])
            : l.kind === 'players' ? PLATES_AT : l.kind === 'badge' ? BADGE_PLACE : { x: (CANVAS_W - MEDIA_W) / 2 / CANVAS_W, y: 0.35, scale: 1 };
        patchLayer(l.id, { place });
    }

    /** Where a new text goes: the first where the hook goes, more down the upper half. */
    function newTextPlace(): Placement {
        const texts = layers.filter((l) => l.kind === 'text').length;
        return texts ? { ...DEFAULT_LAYOUT.hook, y: Math.min(0.55, DEFAULT_LAYOUT.hook.y + 0.08 * texts) } : DEFAULT_LAYOUT.hook;
    }

    /** Opens the composer on a text layer, or on a new text. */
    function startWriting(l?: TextLayer) {
        setPlaying(false);
        setPanel(null);
        setWriting(l ? { id: l.id, text: l.text, look: l.look ?? reelStyle.hook } : { id: null, text: '', look: reelStyle.hook });
        if (l) setSelected(l.id);
    }

    /** Keeps what was written: one undo step. An emptied text is deleted. */
    function finishWriting() {
        if (!writing) return;
        Keyboard.dismiss();
        const text = writing.text.trim();
        // A look the same as the reel's stays unset, so it keeps following the reel's style.
        const look = JSON.stringify(writing.look) === JSON.stringify(reelStyle.hook) ? undefined : writing.look;
        if (writing.id) {
            if (text) patchLayer(writing.id, { text, look } as Partial<TextLayer>);
            else remove(writing.id);
        } else if (text) {
            addLayer({ id: newLayerId(), kind: 'text', text, look, place: newTextPlace(), ...newSpan(), ...TEXT_FADES });
        }
        setWriting(null);
    }

    /** A runout overlay at the playhead: the card or the strip as one layer; separate as the players' plates and the board, where the web puts them. */
    function addRunout(style: RunoutStyle) {
        if (style !== 'separate') { addLayer({ id: newLayerId(), kind: 'runout', variant: style, place: DEFAULT_LAYOUT[style], ...newSpan() }); return; }
        const span = newSpan();
        addLayer({ id: newLayerId(), kind: 'players', place: PLATES_AT, ...span }, { id: newLayerId(), kind: 'runout', variant: 'board', place: BOARD_AT, ...span });
    }

    /**
     * The style button on a runout overlay: card, then strip, then separate. Going
     * separate, the overlay becomes the board and plates come in for as long (unless
     * some already show then); leaving it, the plates showing with the board go,
     * since the card and the strip carry the hands.
     */
    function switchStyle(l: RunoutLayer) {
        const to = nextStyle(l);
        const overlaps = (x: ReelLayer) => x.kind === 'players' && !x.kitPart && x.from < l.to && x.to > l.from;
        if (to === 'separate') {
            setLayers((ls) => ls.flatMap((x): ReelLayer[] => (x.id !== l.id ? [x] : [
                ...(ls.some(overlaps) ? [] : [{ id: newLayerId(), kind: 'players' as const, place: PLATES_AT, from: l.from, to: l.to }]),
                { ...l, variant: 'board', place: BOARD_AT },
            ])));
            return;
        }
        setLayers((ls) => ls.filter((x) => !(l.variant === 'board' && overlaps(x))).map((x) => (x.id === l.id ? { ...l, variant: to, place: DEFAULT_LAYOUT[to] } : x)));
    }

    function addImage(kind: 'image' | 'gif', uri: string, aspect: number) {
        const w = MEDIA_W / CANVAS_W;
        addLayer({ id: newLayerId(), kind, uri, aspect: aspect > 0 ? aspect : 1, place: { x: (1 - w) / 2, y: 0.32, scale: 1 }, ...newSpan() } as ReelLayer);
    }

    async function addGif(media: GiphyMedia) {
        try {
            const local = `${FileSystem.cacheDirectory}giphy_${media.id}.gif`;
            const info = await FileSystem.getInfoAsync(local);
            if (!info.exists) await FileSystem.downloadAsync(media.data.images.fixed_width.url, local);
            addImage('gif', local, media.aspectRatio);
        } catch {
            Alert.alert(tr.hand.editor.gifFailed, tr.hand.editor.checkConnection);
        }
    }

    async function addSound(a: PickedAsset) {
        try {
            const sid = newLayerId();
            const dir = `${workDir(draft.id)}sounds/`;
            await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
            const uri = `${dir}${sid}.m4a`;
            const length = await extractSound(a.uri, uri);
            const from = newSpan().from;
            addLayer({ id: sid, kind: 'audio', uri, name: a.filename.replace(/\.[^.]+$/, ''), offset: 0, length, volume: 1, from, to: Math.min(end, from + length), role: 'music' });
        } catch (err) {
            Alert.alert(tr.hand.editor.soundFailed, err instanceof Error ? err.message : tr.hand.editor.tryAnotherVideo);
        }
    }

    async function addSoundEffect(fx: SoundChoice) {
        try {
            const sid = newLayerId();
            const uri = await keepSoundEffect(fx, `${workDir(draft.id)}sounds/`, sid);
            const from = newSpan().from;
            addLayer({ id: sid, kind: 'audio', uri, name: fx.name, offset: 0, length: fx.length, volume: 1, from, to: Math.min(end, from + fx.length), role: 'fx' });
        } catch (err) {
            Alert.alert(tr.hand.editor.soundFailed, err instanceof Error ? err.message : tr.hand.editor.tryAnotherSound);
        }
    }

    /** A voice-over starts: the clip plays, muted, from the playhead. */
    function startVoice() {
        setSelected(null);
        setVoice({ from: Math.round(time * 100) / 100 });
        setPlaying(true);
    }

    /** A voice-over ends: it goes on the reel from where it started. */
    async function stopVoice(recording: string | null) {
        const from = voice?.from ?? 0;
        setPlaying(false);
        setVoice(null);
        if (!recording) return;
        try {
            const sid = newLayerId();
            const dir = `${workDir(draft.id)}sounds/`;
            await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
            const uri = `${dir}${sid}.m4a`;
            await FileSystem.copyAsync({ from: recording, to: uri });
            const length = await probeDuration(uri);
            const n = layers.filter((l) => l.kind === 'audio' && roleOf(l) === 'voice').length;
            addLayer({ id: sid, kind: 'audio', uri, name: tr.hand.editor.voiceOver(n + 1), offset: 0, length, volume: 1, from, to: Math.min(end, from + length), role: 'voice' });
            seek(from);
        } catch (err) {
            Alert.alert(tr.hand.editor.recordingFailed, err instanceof Error ? err.message : tr.hand.editor.tryAgain);
        }
    }

    /**
     * A voice-over in the creator's voice goes on at the playhead, with its words
     * for subtitles. Its MP3 comes down into the draft's sounds, as a recorded
     * voice-over's file does, so the preview and the export play a file. Throws
     * for the sheet to say so.
     */
    async function addVoiceOver(v: VoiceOver) {
        const sid = newLayerId();
        const dir = `${workDir(draft.id)}sounds/`;
        await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
        const uri = `${dir}${sid}.mp3`;
        const res = await FileSystem.downloadAsync(v.url, uri);
        if (res.status !== 200) throw new Error(tr.hand.ownVoice.placeFailed);
        const length = await probeDuration(uri).catch(() => v.length);
        const from = newSpan().from;
        const n = layers.filter((l) => l.kind === 'audio' && roleOf(l) === 'voice').length;
        addLayer({
            id: sid, kind: 'audio', uri, name: tr.hand.ownVoice.layerName(n + 1), offset: 0, length, volume: 1, from, to: Math.min(end, from + length),
            role: 'voice', words: v.words, captions: true,
        });
        // On a replay, each street the voice names is heard as its cards land (part of the same step).
        if (draft.replay) updateHandDraft((x) => lineUpVoices(x), draft.id);
        seek(from);
    }

    /** Hears a sound on the reel for its words (one chat message): it shows subtitles from then on. */
    async function addSubtitles(l: AudioLayer) {
        if (hearing) return;
        setHearing(l.id);
        try {
            const words = await subtitlesFor(l.uri);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            patchLayer(l.id, { words, captions: true } as Partial<AudioLayer>);
        } catch (err) {
            Alert.alert(tr.hand.ownVoice.subtitlesFailed, err instanceof Error && err.message !== tr.hand.ownVoice.subtitlesFailed ? err.message : undefined);
        } finally {
            setHearing(null);
        }
    }

    /**
     * `checked`: the coverage warning was seen and waved through (or fixed).
     * `inApp`: Save — render the reel into the draft's export folder only, for
     * Share on Live, without Photos, the creator prompt or "Ready to post".
     */
    async function runExport(still = false, checked = false, inApp = false) {
        const cur = getHandDraft();
        if (!cur || phase) return;
        setPlaying(false);
        setSelected(null);
        setPanel(null);
        // The first export asks for the creator profile behind the badge and the end card, once.
        await creatorRestored;
        if (!still && !inApp && !creatorAsked()) { openCreator('export'); return; }
        // Platform UI that would cover part of the reel: say so before saving it.
        if (!still && !checked && !inApp) {
            const found = coverageOf(cur, getPostingTo());
            if (found.length) {
                const lines = found.map((i) => `${layerLabel(layersOf(cur).find((l) => l.id === i.id)!)}: ${noteOf(i, cur)}`).join('\n');
                Alert.alert(tr.hand.editor.coverTitle, lines, [
                    { text: tr.common.cancel, style: 'cancel' },
                    { text: tr.hand.editor.exportAnyway, onPress: () => void runExport(false, true) },
                    { text: tr.hand.editor.moveIntoSafe, onPress: () => { fixIssues(found); setTimeout(() => void runExport(false, true), 350); } },
                ]);
                return;
            }
        }
        const profile = getCreator();
        const outro = !still && profile && endsOnCard(cur.outro, profile) ? profile : null;
        const captionColor = brandOf(profile, styleOf(cur)).secondary;
        // A replay's subtitles sit under its table and watermark unless moved.
        const capY = cur.replay ? replayCaptionY(cur.replay, cur.watermark) : undefined;
        const all = buildStates(cur);
        // As busy as the reel is set: what's hidden isn't drawn, what's smaller is captured smaller.
        const ls = presentSounds(presentLayers(layersOf(cur), densityOf(cur)), soundsOf(cur));
        const dur = cur.clip.duration;
        const sSpan = stampSpanOf(cur, stampFrom(cur, all));
        const stampAt = (at: number) => (cur.stamp !== 'none' && shownAt(sSpan, at) ? STAMP_LABEL[cur.stamp] : null);
        const base = {
            eventName: cur.event?.name ?? null,
            location: cur.event?.location ?? null,
            watermark: cur.watermark,
            watermarkAt: cur.replay ? watermarkUnder(cur.replay) : null,
            style: styleOf(cur),
            kit: kitById(cur.kitId),
            background: null,
        };
        // Faded elements are drawn on their own and faded by ffmpeg; the rest share one capture per stretch.
        const faded = ls.filter((l): l is VisualLayer => isVisual(l) && l.kind !== 'gif' && hasFade(l));
        const steady = still ? ls : ls.filter((l) => !faded.includes(l as VisualLayer));
        const mode = getEquityAnim();
        const frameFor = (at: number, only?: VisualLayer): ExportJob => ({
            ...base, state: stateAt(all, at), stamp: stampAt(at), counting: { states: all, t: at, mode },
            layers: only ? (shownAt(only, at) ? [only] : []) : visibleAt(steady, at, still),
            // A still shows the subtitles of its moment; the video lays them over as frames of their own (below).
            ...(still ? { captions: captionsAt(ls, at, capY), captionColor } : {}),
        });
        // The canvas as set. A capture the app went to the background during may come back blank
        // (lib/foreground): taken again once it's back, after the same `settle` for photos to decode.
        const shoot = async (opts: CaptureOptions, settle = 0): Promise<string> => {
            for (;;) {
                const away = timesAway();
                const uri = await captureRef(canvas, opts);
                if (timesAway() === away && AppState.currentState === 'active') return uri;
                await whenActive();
                await nextPaint();
                if (settle) await wait(settle);
            }
        };
        // A replay's table, drawn by the backend while the phone captures the overlays (lib/replay/api.ts tableVideo).
        const needTable = !!cur.replay && !still;
        let tableErr: unknown = null;
        const stopped = () => {
            if (exportStopped.current) throw new ExportCancelled();
            if (tableErr) throw tableErr;
        };
        // One bar for the whole export: a replay's table is most of its wait, then the captures, then ffmpeg.
        let live = true, tableP = 0, renderP = 0, tableDone = !needTable;
        const report = () => {
            if (live) setPhase({ step: tableDone ? 'render' : 'table', progress: needTable ? 0.6 * tableP + 0.2 * renderP : 0.7 * renderP });
        };
        // The phone renders on the device, so the backend never hears of these exports.
        const tracked = (result: 'ok' | 'error' | 'cancelled') => void analytics.track('reel_exported', {
            result, kind: still ? 'still' : 'video', to: inApp ? 'app' : 'photos', seconds: Math.round(dur),
        });
        try {
            exportStopped.current = false;
            report();
            const dir = await exportDir(cur.id);
            // The backend draws on when the app is in the background; the captures and ffmpeg wait until it's back (whenActive).
            let table: Promise<string> | null = null;
            if (needTable && cur.replay) {
                const ctl = new AbortController();
                tableAbort.current = ctl;
                table = tableVideo({ id: cur.id, replay: cur.replay, dir, signal: ctl.signal, onProgress: (p) => { tableP = p; report(); } })
                    .then((uri) => { tableP = 1; tableDone = true; report(); return uri; }, (err) => { tableErr = err; throw err; })
                    .finally(() => { if (tableAbort.current === ctl) tableAbort.current = null; });
                // Awaited before the composite; failing earlier, it stops the captures (stopped).
                table.catch(() => {});
            }
            if (still) {
                const at = Math.max(0, dur - 0.05);
                await whenActive();
                setJob({ ...frameFor(at), background: frameAt(cur.frames, at) ?? cur.clip.thumbUri ?? null });
                await nextPaint();
                // Give the background frame time to decode before the capture.
                await wait(400);
                const uri = await shoot({ format: 'jpg', quality: 0.92, ...shotSize(), result: 'tmpfile' }, 400);
                setPhase({ step: 'save', progress: 1 });
                await saveStill(uri);
                tracked('ok');
                setExported({ uri, poster: uri });
                setReady(true);
                return;
            }
            // Every moment something appears, leaves or changes; one capture per stretch between them.
            const stretches = (cuts: number[], lo: number, hi: number) => {
                const ts = [...new Set([lo, hi, ...cuts].filter((x) => x >= lo && x <= hi).map((x) => Math.round(x * 100) / 100))].sort((a, b) => a - b);
                return ts.slice(1).map((b, i) => [ts[i], b] as const).filter(([a, b]) => b - a >= 0.02);
            };
            // Equities animate as they appear and change: a capture per step of that too.
            // A style kit's player plates change with the streets too.
            const runouts = ls.filter((l) => l.kind === 'runout' || l.kind === 'players');
            const counts = mode !== 'none' && runouts.length ? countCuts(all, runouts) : [];
            const changes = [...all.map((s) => s.t0), ...counts, ...(cur.stamp !== 'none' ? [sSpan.from, sSpan.to] : [])];
            const jobs = [
                ...stretches([...changes, ...steady.filter((l) => isVisual(l) && l.kind !== 'gif').flatMap((l) => [l.from, l.to])], 0, dur)
                    .map(([a, b]) => ({ a, b, only: undefined as VisualLayer | undefined })),
                // A faded element changes inside its span only when it shows the hand (streets, the stamp).
                ...faded.flatMap((l) => stretches(l.kind === 'runout' || l.kind === 'players' ? changes : [], l.from, Math.min(l.to, dur)).map(([a, b]) => ({ a, b, only: l }))),
            ];
            // Subtitles change with every spoken word: captured on their own, once per line and word, and laid
            // over the clip as one image sequence rather than a capture of everything per word.
            const subCuts = captionCuts(ls, dur);
            const subSpans = subCuts.length ? stretches(subCuts, 0, dur) : [];
            const total = jobs.length + subSpans.length;
            const pngs: OverlayLayer[] = [];
            for (let i = 0; i < jobs.length; i++) {
                const { a, b, only } = jobs[i];
                const frame = frameFor((a + b) / 2, only);
                if (frame.layers.length) {
                    await whenActive();
                    setJob(frame);
                    await nextPaint();
                    // Photos decode asynchronously; give them a moment before the capture.
                    const settle = frame.layers.some((l) => l.kind === 'image' || (frame.kit && (l.kind === 'players' || (l.kind === 'runout' && l.variant === 'board') || (l.kind === 'text' && l.bubble)))) ? 250 : 0;
                    if (settle) await wait(settle);
                    const uri = await shoot({ format: 'png', ...shotSize(), result: 'tmpfile' }, settle);
                    const to = b >= dur ? dur + 1 : b;
                    pngs.push(only ? { uri, from: a, to, fade: { from: only.from, to: Math.min(only.to, dur), ...fadesOf(only, dur) } } : { uri, from: a, to });
                }
                stopped();
                renderP = (i + 1) / total;
                report();
            }
            const subFrames: { uri: string; from: number; to: number }[] = [];
            let blank: string | null = null;
            let shown = '';
            for (let i = 0; i < subSpans.length; i++) {
                const [a, b] = subSpans[i];
                const shots = captionsAt(ls, (a + b) / 2, capY);
                const key = JSON.stringify(shots);
                const last = subFrames[subFrames.length - 1];
                if (last && key === shown) {
                    last.to = b;
                } else {
                    let uri: string | null = shots.length ? null : blank;
                    if (!uri) {
                        await whenActive();
                        setJob({ ...base, state: null, stamp: null, layers: [], watermark: false, captions: shots, captionColor });
                        await nextPaint();
                        uri = await shoot({ format: 'png', ...shotSize(), result: 'tmpfile' });
                        if (!shots.length) blank = uri;
                    }
                    subFrames.push({ uri, from: a, to: b });
                    shown = key;
                }
                stopped();
                renderP = (jobs.length + i + 1) / total;
                report();
            }
            // Back to back from the clip's start to its end: a sliver too short to capture goes to the frame before it.
            subFrames.forEach((f, i) => { f.from = i ? subFrames[i - 1].to : 0; });
            if (subFrames.length) subFrames[subFrames.length - 1].to = dur;
            const subtitles = subFrames.some((f) => f.uri !== blank) ? subFrames : undefined;
            // The end card: once where nothing moves, frame by frame where something does
            // (lib/hand/end-card-design); the export holds the last frame under it.
            const outroDesign = outro ? normalizeDesign(outro.endCard) : null;
            const outroFrames: { uri: string; from: number; to: number }[] = [];
            if (outro && outroDesign) {
                const frames = endCardFrames(outroDesign);
                for (let i = 0; i < frames.length; i++) {
                    await whenActive();
                    setJob({ ...base, state: null, stamp: null, layers: [], endCard: outro, endCardT: frames[i].t });
                    await nextPaint();
                    // Photos decode asynchronously: the first frame waits for them.
                    const settle = i === 0 && (outro.avatar || outro.art || outroDesign.kitId || outroDesign.extras.some((x) => x.kind === 'image')) ? 300 : 0;
                    if (settle) await wait(settle);
                    const uri = await shoot({ format: 'png', ...shotSize(), result: 'tmpfile' }, settle);
                    outroFrames.push({ uri, from: frames[i].from, to: frames[i].to });
                    stopped();
                }
            }
            setJob(null);
            const px = REEL_W / CANVAS_W;
            const gifs: GifOverlay[] = ls.flatMap((l) => (l.kind === 'gif'
                ? [{
                    uri: l.uri,
                    cx: (l.place.x * CANVAS_W + (MEDIA_W / 2) * l.place.scale) * px,
                    cy: (l.place.y * CANVAS_H + (MEDIA_W / l.aspect / 2) * l.place.scale) * px,
                    w: MEDIA_W * l.place.scale * px, h: (MEDIA_W / l.aspect) * l.place.scale * px,
                    rotation: l.place.rotation ?? 0, from: l.from, to: Math.min(l.to, dur + 1), ...fadesOf(l, dur),
                }]
                : []));
            // Auto sounds may run on into the end card (its whoosh); what the user added stops with the clip.
            if (ls.some((l) => l.kind === 'audio' && l.auto)) await Promise.all([ensureSfx(), ensureKitSounds(kitById(cur.kitId))]);
            const sounds: SoundMix[] = ls.flatMap((l) => (l.kind === 'audio'
                ? [{ uri: l.uri, at: l.from, offset: l.offset, length: (l.auto ? l.to : Math.min(l.to, dur)) - l.from, volume: heard(cur, l), role: roleOf(l) }]
                : []));
            // The end card's music and sounds after the clip. As effects, so the bed's fade under
            // the end card (lib/hand/mix) doesn't silence them; the music fades out on its own.
            if (outroDesign) {
                const cardEnd = outroDesign.duration;
                if (outroDesign.music) {
                    const uri = await endCardSoundFile(outroDesign.music);
                    if (uri) sounds.push({ uri, at: dur, offset: 0, length: cardEnd, volume: outroDesign.music.volume, role: 'fx', fadeOut: outroDesign.music.fadeOut ? Math.min(1.2, cardEnd / 2) : undefined });
                }
                for (const sd of outroDesign.sounds) {
                    const uri = await endCardSoundFile(sd);
                    if (uri) sounds.push({ uri, at: dur + sd.at, offset: 0, length: Math.max(0.1, cardEnd - sd.at), volume: sd.volume, role: 'fx' });
                }
            }
            stopped();
            renderP = 1;
            report();
            const clipFile = table ? await table : cur.clip.uri;
            stopped();
            await whenActive();
            const out = await compositeAndSave(clipFile, pngs, {
                duration: dur, gifs, sounds, soundVolume: cur.soundVolume ?? 1, captions: subtitles,
                // A replay's table video stops with the hand; the reel may run on while its voice finishes.
                ...(cur.replay ? { clipPad: Math.max(0, dur - replayLength(cur.replay)) } : {}),
                outro: outroFrames.length && outro && outroDesign ? { frames: outroFrames, hold: outroDesign.duration, blur: endCardOf(outro.outro).blur, clip: outroDesign.bg.video?.uri } : undefined,
            }, dir,
                (p) => setPhase({ step: p, progress: p === 'save' ? 0.95 : 0.85 }), !inApp);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            tracked('ok');
            setExported(out);
            // Into reel-exports too, so the web library has it (lib/sync/reels.ts).
            void uploadExport(cur.id, out.uri);
            if (inApp) {
                Alert.alert(tr.hand.editor.savedTitle, tr.hand.editor.savedBody, [
                    { text: tr.hand.editor.keepEditing, style: 'cancel' },
                    { text: tr.common.done, onPress: () => router.dismissAll() },
                ]);
                return;
            }
            setReady(true);
        } catch (err) {
            // A table still being drawn is stopped, and its export given back.
            tableAbort.current?.abort();
            // Cancelled: back to the editor, nothing to say.
            if (err instanceof ExportCancelled || exportStopped.current) { tracked('cancelled'); return; }
            tracked('error');
            const message = err instanceof Error ? err.message : tr.common.somethingWentWrong;
            // A replay has no filmed frame for a still to go on: only what went wrong.
            const offerStill = !still && !cur.replay;
            Alert.alert(still ? tr.hand.editor.saveFailed : tr.hand.editor.makeFailed, offerStill ? `${message.slice(0, 240)}\n\n${tr.hand.editor.stillInstead}` : message,
                offerStill ? [{ text: tr.common.cancel, style: 'cancel' }, { text: tr.hand.editor.saveStill, onPress: () => setTimeout(() => void runExport(true), 300) }] : [{ text: tr.common.ok }]);
        } finally {
            live = false;
            setJob(null);
            setPhase(null);
        }
    }

    // ── Tracks ─────────────────────────────────────────────────────────
    const streetPoints = [
        ...(!draft.clipStartsOnFlop ? [{ label: tr.hand.editor.preMark, t: 0 }] : []),
        ...(['flop', 'turn', 'river'] as const).flatMap((st) => (draft.reveals[st] !== null ? [{ label: poker[st].toUpperCase(), t: draft.reveals[st]! }] : [])),
    ].sort((a, b) => a.t - b.t);
    if (streetPoints.length) streetPoints[0] = { ...streetPoints[0], t: 0 };

    const layerTrack = (l: ReelLayer): Track => {
        const to = Math.min(l.to, end);
        return {
            key: l.id, icon: LAYER_ICON[l.kind], color: LAYER_COLOR[l.kind], parts: [{ t0: l.from, t1: to, label: layerLabel(l) }], span: { from: l.from, to },
            warn: issues.some((i) => i.id === l.id),
        };
    };
    const soundVolume = draft.soundVolume ?? 1;
    const autoFx = soundLayers.filter((l) => l.auto);
    const tableFx = soundLayers.filter(isTableSound);
    const tracks: Track[] = [
        // The end card, after the clip: tap it to edit or remove it.
        ...(hold && creator ? [{ key: 'outro', icon: 'user' as const, color: '#D1497B', parts: [{ t0: end, t1: end + hold, label: tr.hand.editor.endCardTrack(endCardOf(creator.outro).name) }] }] : []),
        // Top layer first, as in CapCut.
        ...layers.filter(isVisual).reverse().map(layerTrack),
        ...(streetPoints.length ? [{
            key: 'streets', icon: 'spade' as const, color: '#3A4DB8',
            parts: streetPoints.map((p, i) => ({ t0: p.t, t1: streetPoints[i + 1]?.t ?? end, label: p.label })),
        }] : []),
        ...(draft.actions.length ? [{
            key: 'action', icon: 'zap' as const, color: '#F5A524',
            parts: draft.actions.map((a) => ({ t0: a.t ?? 0, label: ACTION_SHORT[a.type] })),
        }] : []),
        ...(draft.stamp !== 'none' ? [{
            key: 'stamp', icon: 'trophy' as const, color: '#E5484D',
            parts: [{ t0: stampSpan.from, t1: Math.min(stampSpan.to, end), label: poker.stamps[draft.stamp] }], span: { from: stampSpan.from, to: Math.min(stampSpan.to, end) },
        }] : []),
        // A replay has no clip to hear: its table's sounds share one row instead, tapped for its Sounds sheet.
        ...(draft.replay ? (tableFx.length ? [{
            key: 'table-sounds', icon: 'volume' as const, color: '#14A3B8',
            parts: tableFx.map((l) => ({ t0: l.from, t1: Math.min(l.to, end), label: l.name })),
        }] : []) : [{ key: 'sound', icon: 'volume' as const, color: '#14A3B8', parts: [{ t0: 0, t1: end, label: soundVolume === 0 ? tr.hand.editor.originalMuted : soundVolume === 1 ? tr.hand.editor.originalSound : tr.hand.editor.originalAt(pct(soundVolume)) }] }]),
        // Auto sounds share one row, as many as the Sounds level plays: tap it for the slider.
        ...(autoFx.length ? [{
            key: 'sfx', icon: 'zap' as const, color: '#0E8A9C',
            parts: autoFx.map((l) => ({ t0: l.from, t1: Math.min(l.to, end), label: l.name })),
        }] : []),
        ...layers.filter((l) => l.kind === 'audio' && !l.auto && !isTableSound(l)).map(layerTrack),
    ];

    function select(key: string) {
        void Haptics.selectionAsync();
        const l = layers.find((x) => x.id === key);
        // Bring the playhead into the layer, so it shows on the preview with its handles.
        if (l && !shownAt(l, time)) { setPlaying(false); seek(l.from); }
        if (key === 'stamp' && !shownAt(stampSpan, time)) { setPlaying(false); seek(stampSpan.from); }
        if (key === 'outro' && time < end) { setPlaying(false); seek(end + 0.6); }
        // The auto sounds' row: the Sounds slider, in Audio.
        if (key === 'sfx') { openPanel('audio'); return; }
        // A replay's table sounds: its Sounds sheet, each moment's sound.
        if (key === 'table-sounds') { setPlaying(false); openPanel('audio'); return; }
        // With Style open, tapping an element keeps the panel and shows that element's tab.
        if (panel === 'style' && (l?.kind === 'text' || l?.kind === 'runout' || key === 'stamp')) {
            setSelected(key);
            setStyleTab(l?.kind === 'text' ? 'hook' : l?.kind === 'runout' ? 'overlay' : 'stamp');
            return;
        }
        setPanel(null);
        setSelected((cur) => (cur === key && !l ? null : key));
    }

    function openPanel(key: PanelKey) {
        setSelected(null);
        setPanel(key);
    }

    /** Unlike the other panels, Style keeps the selection: it styles the selected element. */
    function openStyle(tab: StyleTab) {
        setStyleTab(tab);
        setPanel('style');
    }

    /** Lays the reel out again as auto edit would: texts, overlays and badge replaced; photos, GIFs and sounds kept. */
    function autoLayout() {
        setSelected(null);
        edit((x) => withAutoEdit(x, buildStates(x), { style: styleOf(x), creator: getCreator(), kit: kitById(x.kitId) }));
    }

    /**
     * Keeps the profile. This reel's badge follows it; a reel without one gets one
     * when the profile is new, but not after the user deleted it.
     */
    function saveCreator(p: CreatorProfile) {
        const first = !getCreator();
        setCreator(p);
        const saved = getCreator()!;
        const has = layersOf(draft).some((l) => l.kind === 'badge');
        if (has) {
            setLayers((ls) => ls.map((l) => (l.kind === 'badge'
                ? { ...l, handle: saved.handle, avatar: saved.avatar, platforms: saved.platforms, accent: saved.secondary ?? undefined } as BadgeLayer
                : l)));
        } else if (first || creatorMode === 'export') {
            setLayers((ls) => [...ls, badgeLayer(saved, end)]);
        }
        setCreatorOpen(false);
        if (creatorMode === 'export') setTimeout(() => void runExport(), 350);
    }

    /** Shows a newly picked equity animation: plays the next moment the numbers change (or the first). */
    function showEquityAnim() {
        const at = equityChanges(states).find((x) => x > time + 0.05) ?? equityChanges(states)[0];
        if (at === undefined) return;
        if (demo.current) clearTimeout(demo.current);
        seek(Math.max(0, at - 0.25));
        setPlaying(true);
        demo.current = setTimeout(() => setPlaying(false), 1200);
    }

    /**
     * The Action tool: players and betting in one sheet. It opens on the
     * betting once there is some or a stack to replay it from, on the players
     * otherwise; every field typed in it adds up to one undo step.
     */
    function openHandSheet() {
        sheetStart.current = getHandDraft();
        setPlaying(false);
        setHandSheet(draft.actions.length || hasStacks(draft) ? 'action' : 'players');
    }

    function closeHandSheet() {
        setHandSheet(null);
        const before = sheetStart.current;
        sheetStart.current = null;
        stepFrom(before);
    }

    const names = tr.hand.editor.tools;
    const rt = tr.replay.replay;
    // A replay's own tools, in place of the ones that work on a filmed hand's read.
    const replayTools: ToolItem[] = draft.replay ? [
        { key: 'r-hand', label: rt.hand, icon: 'spade' },
        { key: 'r-table', label: rt.look, icon: 'palette', active: !!draft.replay.look },
        { key: 'r-players', label: rt.players, icon: 'users', active: !!draft.replay.names },
        { key: 'r-sounds', label: rt.sounds, icon: 'volume', active: !!draft.replay.sounds },
    ] : [];
    const clipTools: ToolItem[] = [
        { key: 'cards', label: unsure ? names.cardsN(unsure) : names.cards, icon: 'spade', active: panel === 'cards', disabled: reading },
        { key: 'action', label: names.action, icon: 'zap', disabled: reading },
        { key: 'auto', label: names.auto, icon: 'wand', disabled: reading },
        { key: 'safe', label: issues.length ? names.safeN(issues.length) : names.safe, icon: issues.length ? 'alert' : 'shield', active: panel === 'safe' },
        { key: 'text', label: names.text, icon: 'type' },
        { key: 'overlay', label: names.overlay, icon: 'layers', active: panel === 'overlay' },
        { key: 'photo', label: names.photo, icon: 'image', active: panel === 'photo' },
        { key: 'gif', label: 'GIF', icon: 'sparkles' },
        { key: 'audio', label: names.audio, icon: 'music', active: panel === 'audio' || panel === 'video' || panel === 'sfx' || panel === 'record' },
        { key: 'stamp', label: names.stamp, icon: 'trophy', active: panel === 'stamp' },
        { key: 'endcard', label: names.endCard, icon: 'user', active: hold > 0 },
        { key: 'style', label: names.style, icon: 'palette', active: panel === 'style' },
    ];
    const tools: ToolItem[] = draft.replay ? [...replayTools, ...clipTools.filter((x) => !['cards', 'action', 'auto', 'overlay'].includes(x.key))] : clipTools;
    const spanTools: ToolItem[] = [
        { key: 'split', label: names.split, icon: 'scissors', disabled: !canSplit },
        { key: 'duplicate', label: names.duplicate, icon: 'copy' },
    ];
    const layerTools = (l: ReelLayer): ToolItem[] => {
        const del: ToolItem = { key: 'delete', label: tr.common.delete, icon: 'trash', danger: true };
        const fwd: ToolItem = { key: 'forward', label: names.forward, icon: 'bring-forward' };
        const reset: ToolItem = { key: 'reset', label: names.reset, icon: 'rotate' };
        if (l.kind === 'audio') {
            // Subtitles: on or off once it has words (and back in place once moved); else heard for them, for a voice or a song.
            const subs: ToolItem[] = l.words?.length
                ? [{ key: 'subtitles', label: names.subtitles, icon: 'type', active: l.captions !== false }, ...(l.captionAt && l.captions !== false ? [reset] : [])]
                : !l.auto && roleOf(l) !== 'fx'
                    ? [{ key: 'add-subtitles', label: hearing === l.id ? tr.hand.ownVoice.listening : names.subtitles, icon: 'type', disabled: !!hearing }]
                    : [];
            // A replay's voice-over: cut where it names each street, each piece where that street's cards land.
            const lineUp: ToolItem[] = draft.replay && roleOf(l) === 'voice' && l.words?.length ? [{ key: 'line-up', label: names.lineUp, icon: 'wand' }] : [];
            return [{ key: 'volume', label: names.volume, icon: 'volume' }, ...lineUp, ...subs, ...spanTools, del];
        }
        const fade: ToolItem = { key: 'fade', label: names.fade, icon: 'fade', active: hasFade(l) };
        if (l.kind === 'text') return [{ key: 'edit-text', label: tr.common.edit, icon: 'pencil' }, { key: 'style-text', label: names.style, icon: 'palette' }, fade, ...spanTools, fwd, reset, del];
        if (l.kind === 'runout') return [{ key: 'style-overlay', label: names.style, icon: 'palette' }, { key: 'variant', label: tr.hand[nextStyle(l)], icon: 'layers' }, fade, ...spanTools, fwd, reset, del];
        return [fade, ...spanTools, fwd, reset, del];
    };
    // A replay's table back in place: under the hook (lib/replay/draft tableHome); moved when it's anywhere else.
    const home = draft.replay ? tableHome(draft) : undefined;
    const tableAt = draft.replay ? tablePlace(draft.replay) : null;
    const homeAt = tablePlace({ table: home });
    const tableMoved = !!tableAt && (Math.abs(tableAt.x - homeAt.x) > 0.002 || Math.abs(tableAt.y - homeAt.y) > 0.002 || Math.abs(tableAt.scale - homeAt.scale) > 0.005);
    function tableBack() {
        if (draft.replay) setReplay({ ...draft.replay, table: home });
    }

    const fixedTools: Record<string, ToolItem[]> = {
        streets: [{ key: 'cards', label: names.cards, icon: 'spade' }],
        action: [{ key: 'action', label: tr.common.edit, icon: 'pencil' }],
        stamp: [{ key: 'stamp', label: names.change, icon: 'trophy' }, { key: 'style-stamp', label: names.style, icon: 'palette' }, { key: 'delete-stamp', label: tr.common.delete, icon: 'trash', danger: true }],
        sound: [{ key: 'volume', label: names.volume, icon: 'volume' }, { key: 'mute', label: soundVolume === 0 ? names.unmute : names.mute, icon: 'volume' }],
        outro: [{ key: 'endcard', label: tr.common.edit, icon: 'pencil' }, { key: 'outro-off', label: tr.common.remove, icon: 'trash', danger: true }],
        // A replay's table, picked by the Table tool's Move.
        table: [{ key: 'r-table', label: tr.replay.look.lookTool, icon: 'palette' }, ...(tableMoved ? [{ key: 'table-home', label: tr.common.reset, icon: 'undo' } as ToolItem] : [])],
    };
    const selectedTools = sel ? layerTools(sel) : selected ? fixedTools[selected] ?? null : null;

    function onTool(key: string) {
        void Haptics.selectionAsync();
        if (key === 'r-hand' && draft.replay) {
            setPlaying(false);
            setPendingHand({ told: draft.replay.told, event: draft.event, replayId: draft.id });
            router.push(REPLAY_ROUTES.check);
            return;
        }
        // A replay's sounds are set where every reel's are: the Audio panel (its effects, from there, in the sheet).
        if (key === 'r-sounds') { setPlaying(false); setPanel('audio'); return; }
        if (key === 'table-home') return tableBack();
        if (key.startsWith('r-')) { setPlaying(false); setReplaySheet(key.slice(2) as ReplaySheetKey); return; }
        if (key === 'action') return openHandSheet();
        if (key === 'auto') return autoLayout();
        // The end card editor once there's a profile; the profile sheet first otherwise.
        if (key === 'endcard') { if (creator?.handle) { setPlaying(false); router.push('/end-card' as Href); return; } return openCreator('edit'); }
        if (key === 'safe') return openPanel('safe');
        if (key === 'style') return openStyle(sel?.kind === 'text' ? 'hook' : sel?.kind === 'runout' ? 'overlay' : selected === 'stamp' ? 'stamp' : 'presets');
        if (key === 'style-text') return openStyle('hook');
        if (key === 'style-overlay') return openStyle('overlay');
        if (key === 'style-stamp') return openStyle('stamp');
        if (key === 'gif') return setGifOpen(true);
        if (key === 'text') { setSelected(null); return startWriting(); }
        if (key === 'edit-text' && sel?.kind === 'text') return startWriting(sel);
        if (key === 'volume') return setPanel('volume');
        if (key === 'fade') return setPanel('fade');
        if (key === 'mute') return edit((x) => ({ ...x, soundVolume: (x.soundVolume ?? 1) === 0 ? 1 : 0 }));
        if (key === 'split') return split();
        if (key === 'duplicate') return duplicate();
        if (key === 'forward') return forward();
        if (key === 'delete' && sel) return remove(sel.id);
        if (key === 'reset' && sel && isVisual(sel)) return resetPlace(sel);
        if (key === 'reset' && sel?.kind === 'audio') return patchLayer(sel.id, { captionAt: undefined } as Partial<AudioLayer>);
        if (key === 'subtitles' && sel?.kind === 'audio') return patchLayer(sel.id, { captions: sel.captions === false } as Partial<AudioLayer>);
        if (key === 'line-up') { void Haptics.selectionAsync(); edit((x) => lineUpVoices(x)); return; }
        if (key === 'add-subtitles' && sel?.kind === 'audio') {
            const l = sel;
            Alert.alert(tr.hand.ownVoice.addSubtitlesTitle, tr.hand.ownVoice.addSubtitlesBody, [
                { text: tr.common.cancel, style: 'cancel' },
                { text: tr.hand.ownVoice.addSubtitles, onPress: () => void addSubtitles(l) },
            ]);
            return;
        }
        if (key === 'variant' && sel?.kind === 'runout') return switchStyle(sel);
        if (key === 'delete-stamp') { edit((x) => ({ ...x, stamp: 'none' })); setSelected(null); return; }
        if (key === 'outro-off') { edit((x) => ({ ...x, outro: false })); setSelected(null); if (time > end) seek(end); return; }
        // Cards checks them against the clip's frames; a hand with no read (filled in by hand) keeps the drawer.
        if (key === 'cards' && draft.read.result) { setPlaying(false); setCheckOpen(true); return; }
        if (key === 'cards' || key === 'overlay' || key === 'stamp' || key === 'audio' || key === 'photo') openPanel(key);
    }

    // ── Style ──────────────────────────────────────────────────────────
    const selText = sel?.kind === 'text' ? sel : null;
    const selRunout = sel?.kind === 'runout' ? sel : null;
    const panelStyle: ReelStyle = selText?.look ? { ...reelStyle, hook: selText.look } : reelStyle;

    /**
     * A style change. With a text selected, text changes go to that text alone; a
     * preset or saved style restyles everything, own looks included.
     */
    function onStyle(fn: (s: ReelStyle) => ReelStyle, live?: boolean) {
        const textId = selText?.id ?? null;
        const apply = (x: HandDraft): HandDraft => {
            const base = styleOf(x);
            const ls = layersOf(x);
            const tl = ls.find((l): l is TextLayer => l.id === textId && l.kind === 'text');
            const eff = tl?.look ? { ...base, hook: tl.look } : base;
            const next = fn(eff);
            // On a replay a new style, or new overlay, stamp or hook-box colours (the card backs), dress the table as well as the texts.
            const recolour = next.id !== eff.id || next.overlay !== base.overlay || next.stamp !== base.stamp || (!tl && next.hook.bg !== base.hook.bg);
            const dress = (y: HandDraft) => (y.replay && recolour ? withStyle(y, next) : y);
            if (next.id !== eff.id) {
                return dress({ ...x, style: next, layers: ls.map((l) => (l.kind === 'text' && l.look ? { ...l, look: undefined } : l)) });
            }
            if (!tl) return dress({ ...x, style: next });
            return {
                ...x,
                style: { ...next, hook: base.hook },
                layers: next.hook === eff.hook ? ls : ls.map((l) => (l.id === tl.id ? { ...tl, look: next.hook } : l)),
            };
        };
        if (live) updateHandDraft(apply, draft.id);
        else edit(apply);
    }

    // ── Layout ─────────────────────────────────────────────────────────
    const bottomSafe = Math.max(insets.bottom, 8);
    /** Where the text composer sits: on the keyboard, or on the screen's edge (it fills the safe area itself). */
    const textBottom = kb;
    const stageH = preview ? SH - insets.top - bottomSafe - PREVIEW_BAR_H
        // Writing: the preview fits between the top bar and the composer, above the keyboard.
        : writing ? SH - insets.top - TOP_H - composerH - textBottom - 12
            : SH - insets.top - TOP_H - HANDLE_H - PLAYBACK_H - bottomH - bottomSafe;
    const previewW = Math.min(SW, Math.floor((stageH * 9) / 16));
    const previewH = Math.round((previewW * 16) / 9);

    const k = previewW / CANVAS_W;
    /** Preview pixels per pixel of the 1080 × 1920 frame, which a replay's table is laid out in. */
    const fk = previewW / 1080;
    /** A replay's table as its handle goes round it: the drawn table (seats included), its size the move's. */
    const tableBox = (r: ReplayDoc): LayerBox => {
        const b = tableRect(r);
        return { cx: (b.x + b.w / 2) * fk, cy: (b.y + b.h / 2) * fk, w: b.w * fk, h: b.h * fk, rotation: 0, scale: tablePlace(r).scale };
    };
    /** A layer's box in preview pixels, from where it measured on the canvas. */
    const boxOf = (l: VisualLayer): LayerBox | null => {
        const r = rects[l.id];
        if (!r) return null;
        const s = l.place.scale;
        return {
            cx: (l.place.x * CANVAS_W + (r.x + r.w / 2) * s) * k,
            cy: (l.place.y * CANVAS_H + (r.y + r.h / 2) * s) * k,
            w: r.w * s * k, h: r.h * s * k, rotation: l.place.rotation ?? 0, scale: s,
        };
    };
    /** The placement that puts the layer's centre where the gesture took it. */
    const placeOf = (l: VisualLayer, ch: LayerChange): Placement => {
        const r = rects[l.id] ?? { x: 0, y: 0, w: 0, h: 0 };
        return {
            x: (ch.cx / k - (r.x + r.w / 2) * ch.scale) / CANVAS_W,
            y: (ch.cy / k - (r.y + r.h / 2) * ch.scale) / CANVAS_H,
            scale: ch.scale,
            rotation: ch.rotation,
        };
    };

    // The layers on screen: as saved, with the one under the finger where it is now.
    // While writing, the text shows as the layer itself, live, where it sits.
    const live: ReelLayer[] = !writing ? layers
        : writing.id
            ? layers.flatMap((l) => (l.id !== writing.id ? [l] : writing.text.trim() ? [{ ...l, text: writing.text, look: writing.look } as TextLayer] : []))
            : writing.text.trim()
                ? [...layers, { id: NEW_TEXT, kind: 'text', text: writing.text, look: writing.look, place: newTextPlace(), from: 0, to: end }]
                : layers;
    // As busy as the reel is set (lib/hand/density): the selected layer shows even when it would be hidden.
    const present = presentLayers(live, density, selected);
    const onScreen = inOutro ? [] : visibleAt(dragging ? present.map((l) => (l.id === dragging.id && isVisual(l) ? { ...l, place: dragging.place } : l)) : present, viewT);
    // The subtitles at the playhead; ones being dragged where the finger has them.
    // A replay's table as shown: where its handle has it while dragged.
    const shownReplay = draft.replay && tableDrag ? { ...draft.replay, table: tableDrag } : draft.replay;
    const captionShots = inOutro ? [] : captionsAt(capDrag ? present.map((l) => (l.id === capDrag.id && l.kind === 'audio' ? { ...l, captionAt: capDrag.at } : l)) : present, viewT, shownReplay ? replayCaptionY(shownReplay, draft.watermark) : undefined);
    const captionColor = brandOf(creator, reelStyle).secondary;
    const clampFrac = (v: number) => Math.round(Math.max(0.05, Math.min(0.95, v)) * 1e4) / 1e4;
    /** Where a drag has taken subtitles: their centre as fractions of the canvas, kept on it. */
    const captionAtOf = (ch: LayerChange) => ({ x: clampFrac(ch.cx / k / CANVAS_W), y: clampFrac(ch.cy / k / CANVAS_H) });
    // The previewed platform's zones that what is on screen runs into — live, while dragging too.
    const hot = platform
        ? [...new Set(issuesOf(onScreen, measured, [platform], stampNow ? { from: viewT, to: viewT + 0.01 } : null, STAMP_PART)
            .flatMap((i) => [...i.hits, ...i.stampHits].map((h) => h.zone.id)))]
        : [];

    const reel = (
        <ReelPreview
            width={previewW}
            frames={draft.frames}
            // The sampled frames show until the video is ready, and instead of it if it can't play.
            player={canPlay ? player : null}
            background={shownReplay ? <ReplayTable replay={shownReplay} t={Math.min(time, duration)} /> : undefined}
            fallbackUri={draft.clip.thumbUri}
            t={time}
            duration={end}
            platform={platform}
            hot={hot}
            counting={{ states, t: viewT, mode: equityAnim }}
            // Past the clip: its last frame, blurred, under the end card fading in, as the export draws it.
            outro={inOutro && creator ? { creator, t: time - end, still: frameAt(draft.frames, end) ?? draft.clip.thumbUri ?? null } : null}
            state={state}
            layers={onScreen}
            stamp={stampNow}
            eventName={draft.event?.name ?? null}
            location={draft.event?.location ?? null}
            watermark={draft.watermark}
            watermarkAt={shownReplay ? watermarkUnder(shownReplay) : null}
            playing={running}
            onTogglePlay={preview ? togglePlay : () => { if (selected) setSelected(null); else togglePlay(); }}
            bare
            reelStyle={reelStyle}
            kit={kit}
            onMeasure={(lid, r) => setRects((x) => (sameRect(x[lid], r) ? x : { ...x, [lid]: r }))}
            captions={captionShots}
            captionColor={captionColor}
        >
            {preview ? (running ? null : (
                <View style={styles.previewPlay} pointerEvents="none">
                    <View style={styles.previewPlayDisc}><Icon name="play" size={28} color="#FFFFFF" /></View>
                </View>
            )) : (
                <>
                    <CenterGuides guides={guides} area={{ w: previewW, h: previewH }} />
                    {/* A replay's table, once the Table tool's Move picked it: drag it, pinch or pull the corner to size it. Under the layers' handles. */}
                    {shownReplay && selected === 'table' && !writing ? (
                        <LayerHandle
                            key="table"
                            box={tableBox(shownReplay)}
                            area={{ w: previewW, h: previewH }}
                            scaleRange={TABLE_SCALE}
                            selected
                            removable={false}
                            label={rt.look}
                            onSelect={() => {}}
                            onChange={(ch) => { setPlaying(false); setTableDrag(tableMove(shownReplay, ch.cx / fk, ch.cy / fk, ch.scale)); }}
                            onEnd={(ch) => { setTableDrag(null); if (draft.replay) setReplay({ ...draft.replay, table: tableMove(draft.replay, ch.cx / fk, ch.cy / fk, ch.scale) }); }}
                            onRemove={() => {}}
                            onGuides={setGuides}
                        />
                    ) : null}
                    {onScreen.map((l) => (l.kind === 'runout' && !state ? null : (
                        <LayerHandle
                            key={l.id}
                            box={boxOf(l)}
                            area={{ w: previewW, h: previewH }}
                            selected={!writing && selected === l.id}
                            label={layerLabel(l)}
                            onSelect={() => {
                                // Tapping a selected text edits it, as in the story editor.
                                if (l.kind === 'text' && selected === l.id) return startWriting(l);
                                select(l.id);
                            }}
                            onChange={(ch) => { setPlaying(false); setDragging({ id: l.id, place: placeOf(l, ch) }); }}
                            onEnd={(ch) => { setDragging(null); patchLayer(l.id, { place: storedPlace(layers.find((x) => x.id === l.id) ?? l, placeOf(l, ch), density) }); setSelected(l.id); }}
                            onRemove={() => remove(l.id)}
                            onGuides={setGuides}
                        />
                    )))}
                    {/* Subtitles: tap to select their voice-over, drag to move them (they keep their size); ✕ turns them off. */}
                    {writing ? null : captionShots.map((sh) => {
                        const b = captionBox(sh);
                        return (
                            <LayerHandle
                                key={`subtitles:${sh.id}`}
                                box={{ cx: b.cx * k, cy: b.cy * k, w: b.w * k, h: b.h * k, rotation: 0, scale: 1 }}
                                area={{ w: previewW, h: previewH }}
                                scaleRange={[1, 1]}
                                selected={selected === sh.id}
                                label={tr.hand.editor.tools.subtitles}
                                onSelect={() => select(sh.id)}
                                onChange={(ch) => { setPlaying(false); setCapDrag({ id: sh.id, at: captionAtOf(ch) }); }}
                                onEnd={(ch) => { setCapDrag(null); patchLayer(sh.id, { captionAt: captionAtOf(ch) } as Partial<AudioLayer>); setSelected(sh.id); }}
                                onRemove={() => patchLayer(sh.id, { captions: false } as Partial<AudioLayer>)}
                                onGuides={setGuides}
                            />
                        );
                    })}
                </>
            )}
        </ReelPreview>
    );

    const slotView = (sl: Slot) => {
        const code = slotCard(draft, sl);
        const flagged = problemSlots(draft).some((p) => JSON.stringify(p) === JSON.stringify(sl));
        return (
            <PlayingCard
                key={JSON.stringify(sl)}
                code={code}
                size="s"
                tone={reading ? 'pending' : 'needed'}
                flagged={!!code && flagged}
                onPress={reading ? undefined : () => setSlotOpen(sl)}
            />
        );
    };

    const done = () => { Keyboard.dismiss(); setPanel(null); };
    const volumeOf = sel?.kind === 'audio' ? sel.volume : soundVolume;

    return (
        <View style={[styles.screen, { backgroundColor: e.stage, paddingTop: insets.top }]}>
            {/* The export canvas: on-screen (view-shot needs a laid-out view) but under everything else. */}
            {job ? (
                <View ref={canvas} collapsable={false} style={styles.canvas}>
                    {job.background ? <Image source={{ uri: job.background }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                    {job.endCard
                        ? <EndCard creator={job.endCard} reelStyle={job.style} t={job.endCardT} clip={false} />
                        : <ReelOverlay state={job.state} layers={job.layers} stamp={job.stamp} eventName={job.eventName} location={job.location} watermark={job.watermark} watermarkAt={job.watermarkAt} reelStyle={job.style} kit={job.kit} counting={job.counting}
                            captions={job.captions} captionColor={job.captionColor} />}
                </View>
            ) : null}
            {/* Every layer laid out once, off screen, so the coverage check knows each one's box. */}
            <View pointerEvents="none" style={styles.measure}>
                <ReelOverlay state={states[states.length - 1] ?? null} layers={presentLayers(layers, density).filter(isVisual)} stamp={draft.stamp !== 'none' ? STAMP_LABEL[draft.stamp] : null}
                    eventName={draft.event?.name ?? null} location={draft.event?.location ?? null} watermark={draft.watermark} reelStyle={reelStyle} kit={kit}
                    onMeasure={(lid, r) => setMeasured((x) => (sameRect(x[lid], r) ? x : { ...x, [lid]: r }))} />
            </View>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: e.stage }]} />

            {preview ? (
                <>
                    <View style={styles.stage}>
                        {reel}
                        <Pressable onPress={closePreview} hitSlop={10} style={styles.previewClose} accessibilityRole="button" accessibilityLabel={tr.editor.closePreview}>
                            <Icon name="close" size={20} color="#FFFFFF" />
                        </Pressable>
                        <View style={styles.previewChip}>
                            <Pressable onPress={cyclePlatform} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr.hand.editor.previewUi(platform ? platformOf(platform).name : null)}
                                style={[styles.uiChip, { backgroundColor: platform ? c.accent : e.track }]}>
                                <Icon name="smartphone" size={13} color={platform ? c.onAccent : e.fg} />
                                <Text style={[styles.uiChipText, { color: platform ? c.onAccent : e.fg }]}>{platform ? platformOf(platform).short : tr.hand.editor.appUi}</Text>
                            </Pressable>
                        </View>
                    </View>
                    <View style={{ paddingBottom: bottomSafe }}>
                        <PreviewBar
                            t={time} total={total} playing={running}
                            onPlay={togglePlay} onSeek={seek} onScrub={scrub}
                            onExport={() => void runExport()} exportDisabled={reading}
                            busy={busy}
                        />
                    </View>
                </>
            ) : (
                <>
                    <TopBar
                        textOpen={!!writing}
                        onClose={() => (writing ? finishWriting() : router.dismissAll())}
                        onExport={() => (writing ? finishWriting() : void runExport())}
                        onSave={() => void runExport(false, false, true)}
                        onPreview={openPreview}
                        busy={busy}
                        exportDisabled={!writing && reading}
                    />
                    {exportHint && !writing ? (
                        <Pressable onPress={() => setExportHint(false)} style={[styles.exportHint, { top: insets.top + TOP_H + 6, backgroundColor: e.panel, borderColor: e.line }]} accessibilityRole="text">
                            <Icon name="info" size={14} color={e.muted} />
                            <Text style={[styles.exportHintText, { color: e.fg }]}>{tr.hand.editor.exportHint}</Text>
                        </Pressable>
                    ) : null}
                    {/* Writing: the stage ends where the composer starts, so the reel stays in view. */}
                    <View style={[styles.stage, writing && { marginBottom: composerH + textBottom }]} pointerEvents={writing ? 'none' : 'auto'}>
                        {reel}
                    </View>
                    {writing ? null : (
                    <>
                    <DeckHandle
                        height={bottomH}
                        max={Math.max(BOTTOM_H, SH - insets.top - TOP_H - HANDLE_H - PLAYBACK_H - bottomSafe - MIN_STAGE_H)}
                        onHeight={setBottomH}
                    />
                    <PlaybackRow
                        // Zoomed in, the time to the tenth of a second.
                        label={zoom >= 3 ? `${clockTenths(time)} / ${clock(total)}` : `${clock(time)} / ${clock(total)}`}
                        playing={running}
                        onPlay={togglePlay}
                        canUndo={past.current.length > 0}
                        canRedo={future.current.length > 0}
                        onUndo={() => travel('undo')}
                        onRedo={() => travel('redo')}
                        onFullscreen={openPreview}
                        extra={<Pressable onPress={cyclePlatform} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr.hand.editor.previewUi(platform ? platformOf(platform).name : null)}
                            style={[styles.uiChip, { backgroundColor: platform ? c.accent : e.track }]}>
                            <Icon name="smartphone" size={13} color={platform ? c.onAccent : e.fg} />
                            <Text style={[styles.uiChipText, { color: platform ? c.onAccent : e.fg }]}>{platform ? platformOf(platform).short : tr.hand.editor.appUi}</Text>
                        </Pressable>}
                    />

                    {/* The deck runs to the screen's edge: its colour fills the safe area below the toolbar. */}
                    <View style={{ height: bottomH + bottomSafe, paddingBottom: bottomSafe, backgroundColor: e.deck, transform: [{ translateY: kb ? -(kb - bottomSafe) : 0 }] }}>
                        {panel === 'style' ? (
                            <StylePanel
                                tab={styleTab}
                                onTab={setStyleTab}
                                onDone={done}
                                style={panelStyle}
                                onStyle={onStyle}
                                overlay={selRunout && selRunout.variant !== 'board' ? selRunout.variant : null}
                                onOverlay={(v) => { if (selRunout) patchLayer(selRunout.id, { variant: v } as Partial<RunoutLayer>); }}
                                hookSize={selText?.place.scale ?? null}
                                overlaySize={selRunout?.place.scale ?? null}
                                onSize={(part, z, live) => {
                                    const l = part === 'hook' ? selText : selRunout;
                                    if (l) patchLayer(l.id, { place: { ...l.place, scale: z } }, live);
                                }}
                                onSlide={recordDrag}
                                textScope={selText ? 'one' : 'all'}
                                onEquityAnim={showEquityAnim}
                                kitId={draft.kitId ?? null}
                                onKit={(kid) => edit((x) => kitOn(x, kid))}
                                density={density}
                                onDensity={(v) => updateHandDraft((x) => ({ ...x, density: v }), draft.id)}
                                pieces={{ total: layers.filter((l) => l.priority !== undefined).length, shown: presentLayers(layers.filter((l) => l.priority !== undefined), density).length }}
                                onCreateKit={() => setCreateKitOpen(true)}
                                onAddPiece={addKitPiece}
                            />
                        ) : panel === 'safe' ? (
                            <SafePanel
                                preview={platform}
                                onPreview={setPlatform}
                                postingTo={postingTo}
                                issues={issues.map((i) => ({ id: i.id, label: layerLabel(layers.find((l) => l.id === i.id)!), note: noteOf(i, draft, true) }))}
                                onSelect={(lid) => select(lid)}
                                onFixAll={() => fixIssues(issues)}
                                onDone={done}
                            />
                        ) : panel === 'photo' ? (
                            <LibraryPanel kind="photo" title={tr.hand.editor.panel.photo} hint={tr.hand.editor.photoHint} onDone={done}
                                onPick={(a) => addImage('image', a.uri, a.width / a.height)} />
                        ) : panel === 'sfx' ? (
                            <SfxPanel onAdd={addSoundEffect} onDone={done} style={styleSounds} />
                        ) : panel === 'record' ? (
                            <RecordPanel startAt={voice?.from ?? time} atEnd={!!voice && time >= duration - 0.05}
                                onStart={startVoice} onStop={stopVoice} onDone={done} />
                        ) : panel === 'video' ? (
                            <LibraryPanel kind="video" title={tr.hand.editor.soundFromVideo} hint={tr.hand.editor.videoHint} onDone={done}
                                onPick={addSound} />
                        ) : panel ? (
                            <HandPanel
                                panel={panel}
                                onDone={done}
                                draft={draft}
                                reading={reading}
                                unsure={unsure}
                                slotView={slotView}
                                onUnknown={(seat) => setSlotOpen({ kind: 'player', seat, index: 0 })}
                                onRunout={addRunout}
                                onStamp={(k) => edit((x) => ({ ...x, stamp: k }))}
                                soundVolume={soundVolume}
                                volume={volumeOf}
                                volumeLabel={sel?.kind === 'audio' ? sel.name : tr.hand.editor.originalSound}
                                onVolume={(v, live) => (sel?.kind === 'audio'
                                    ? patchLayer(sel.id, { volume: v } as Partial<AudioLayer>, live)
                                    : live ? updateHandDraft((x) => ({ ...x, soundVolume: v }), draft.id) : edit((x) => ({ ...x, soundVolume: v })))}
                                onSlide={recordDrag}
                                onAddSound={() => setPanel('video')}
                                onSfx={() => setPanel('sfx')}
                                onRecord={() => { setPlaying(false); setPanel('record'); }}
                                onOwnVoice={() => { setPlaying(false); setVoiceOpen(true); }}
                                fx={fxLevel(draft)}
                                rows={soundRows(draft, soundLayers)}
                                onFx={(v) => updateHandDraft((x) => withFxLevel(x, v), draft.id)}
                                onRow={(row, v) => updateHandDraft((x) => withRowLevel(x, row, v), draft.id)}
                                onChangeSounds={draft.replay ? () => { setPlaying(false); setReplaySheet('sounds'); } : undefined}
                                fade={sel && isVisual(sel) ? { fadeIn: sel.fadeIn ?? 0, fadeOut: sel.fadeOut ?? 0, max: Math.max(0.1, Math.min(MAX_FADE, (Math.min(sel.to, end) - sel.from) / 2)) } : null}
                                onFade={(which, v, live) => { if (sel) patchLayer(sel.id, { [which]: v > 0 ? v : undefined } as Partial<ReelLayer>, live); }}
                            />
                        ) : (
                            <View style={{ flex: 1, backgroundColor: e.deck }}>
                                {reading || draft.read.step === 'error' ? (
                                    <View style={styles.banner}>
                                        <Icon name={draft.read.step === 'error' ? 'alert' : 'clock'} size={14} color={draft.read.step === 'error' ? c.negative : c.accentInk} />
                                        <Text style={[styles.bannerText, { color: c.textSecondary }]} numberOfLines={1}>
                                            {draft.read.step === 'error' ? tr.hand.editor.readFailed(draft.read.error ?? '') : tr.hand.editor.stillReading}
                                        </Text>
                                        {draft.read.step === 'error' ? (
                                            <Pressable onPress={() => startRead(draft.id)} hitSlop={8}><Text style={[styles.bannerText, { color: c.accentInk }]}>{tr.hand.editor.retry}</Text></Pressable>
                                        ) : null}
                                    </View>
                                ) : selIssue ? (
                                    <View style={styles.banner}>
                                        <Icon name="alert" size={14} color={c.amber} />
                                        <Text style={[styles.bannerText, { color: c.textSecondary, flex: 1 }]} numberOfLines={1}>{noteOf(selIssue)}</Text>
                                        <Pressable onPress={() => fixIssues([selIssue])} hitSlop={8} accessibilityRole="button">
                                            <Text style={[styles.bannerText, { color: c.accentInk, fontFamily: font.sansSemiBold }]}>{tr.hand.editor.moveIntoSafe}</Text>
                                        </Pressable>
                                    </View>
                                ) : !selected && issues.length ? (
                                    <View style={styles.banner}>
                                        <Icon name="alert" size={14} color={c.amber} />
                                        <Text style={[styles.bannerText, { color: c.textSecondary, flex: 1 }]} numberOfLines={1}>
                                            {issues.length === 1 ? noteOf(issues[0]) : tr.hand.editor.elementsCovered(issues.length)}
                                        </Text>
                                        <Pressable onPress={() => openPanel('safe')} hitSlop={8} accessibilityRole="button">
                                            <Text style={[styles.bannerText, { color: c.accentInk, fontFamily: font.sansSemiBold }]}>{tr.hand.editor.show}</Text>
                                        </Pressable>
                                    </View>
                                ) : null}
                                <ZoomTimeline
                                    duration={end + hold}
                                    t={time}
                                    zoom={zoom}
                                    onZoom={setZoom}
                                    locked={timelineDrag}
                                    scrollX={timelineScroll}
                                    strip={(
                                        <View style={{ paddingHorizontal: TRACK_INSET, paddingTop: 4 }}>
                                            <TimelineStrip
                                                duration={end + hold}
                                                t={time}
                                                frames={draft.frames}
                                                markers={markers}
                                                onScrub={(x) => { setPlaying(false); seek(x); }}
                                                onMove={nudge}
                                                onDragging={recordDrag}
                                                scrollX={timelineScroll}
                                            />
                                        </View>
                                    )}
                                >
                                    <ReelTracks tracks={tracks} duration={end + hold} t={time} selected={selected} onSelect={select} onSpan={onSpan} onDragging={recordDrag}
                                        adders={[
                                            { key: 'add-audio', label: tr.hand.editor.addAudio, icon: 'music', onPress: () => openPanel('audio') },
                                            { key: 'add-text', label: tr.hand.editor.addText, icon: 'type', onPress: () => { setSelected(null); startWriting(); } },
                                        ]} />
                                </ZoomTimeline>
                                {selectedTools
                                    ? <Toolbar items={selectedTools} onPress={onTool} onBack={() => setSelected(null)} />
                                    : (
                                        <Toolbar items={tools} onPress={onTool} more
                                            // The hand chat: pinned at the end of the tools, not one of them.
                                            pinned={{ label: tr.hand.chat.tool, hint: tr.hand.chat.entryHint, icon: 'sparkles', onPress: () => { setPlaying(false); setChatOpen(true); } }} />
                                    )}
                            </View>
                        )}
                    </View>
                    </>
                    )}
                </>
            )}

            <CreateKitSheet visible={createKitOpen} onClose={() => setCreateKitOpen(false)} onStarted={setPendingKit} />

            {draft.replay ? (
                <>
                    <LookSheet visible={replaySheet === 'table'} replay={draft.replay} onChange={setReplay} onClose={() => setReplaySheet(null)}
                        onMove={() => { setReplaySheet(null); setPanel(null); setPlaying(false); setSelected('table'); }}
                        onResetPlace={tableMoved ? () => { tableBack(); setReplaySheet(null); } : undefined} />
                    <NamesSheet visible={replaySheet === 'players'} replay={draft.replay} onChange={setReplay} onClose={() => setReplaySheet(null)} />
                    <SoundsSheet visible={replaySheet === 'sounds'} replay={draft.replay} onChange={setReplay} onClose={() => setReplaySheet(null)} />
                </>
            ) : null}

            <VoiceSheet
                visible={voiceOpen}
                onClose={() => setVoiceOpen(false)}
                story={voiceOpen ? (draft.replay ? replayStory(draft.replay, draft.hook) : storyOf(draft)) : ''}
                // From the playhead to the clip's end: what a voice-over put on now has to fit in.
                seconds={Math.max(1, end - newSpan().from)}
                script={voiceScript}
                onScript={setVoiceScript}
                onVoiceOver={async (v) => { await addVoiceOver(v); setVoiceOpen(false); }}
            />

            <HandChatSheet
                visible={chatOpen}
                draftId={draft.id}
                reel
                onApply={(ops) => edit((x) => {
                    // A kit change or "start the edit over" lays the reel out again, as the Style panel's kit picker does.
                    const { next, relayout } = applyOps(x, ops);
                    if (!relayout) return next;
                    // On a replay the kit dresses the table (there's no filmed hand to lay out again).
                    if (next.replay) return next.kitId !== x.kitId ? withKit(next, kitById(next.kitId)) : next;
                    return withAutoEdit(next, buildStates(next), { style: styleOf(next), creator: getCreator(), kit: kitById(next.kitId) });
                })}
                onRestore={(before) => edit(() => before)}
                onKitStarted={setPendingKit}
                onClose={() => setChatOpen(false)}
            />

            <CheckReadSheet visible={checkOpen} onClose={() => setCheckOpen(false)} apply={edit} />

            <HandSheet visible={!!handSheet} tab={handSheet ?? 'action'} onTab={setHandSheet} onClose={closeHandSheet} />

            <CardPickerSheet
                visible={!!slot}
                title={slot ? slotTitle(draft, slot) : ''}
                initial={slot ? slotCard(draft, slot) : null}
                used={usedCards(draft)}
                nextLabel={tr.common.done}
                onPick={(card) => { if (slot) edit((x) => setSlot(x, slot, card)); setSlotOpen(null); }}
                onClose={() => setSlotOpen(null)}
                extra={slot?.kind === 'player' && !draft.players[slot.seat]?.me ? (
                    <Pressable
                        onPress={() => {
                            const seat = slot.seat;
                            edit((x) => ({ ...x, players: x.players.map((p, i) => (i === seat ? { ...p, unknown: true, cards: [null, null], sure: [false, false] } : p)) }));
                            setSlotOpen(null);
                        }}
                        hitSlop={8}
                    >
                        <Text style={[t.labelM, { color: c.accentInk }]}>{tr.hand.editor.mucked}</Text>
                    </Pressable>
                ) : null}
            />

            {writing ? (
                <TextComposer
                    value={writing.text}
                    // Updates go through the current text: a late autocorrect after ✓ must not reopen it.
                    onChange={(v) => setWriting((w) => w && { ...w, text: v })}
                    onDone={finishWriting}
                    font={writing.look.font} onFont={(f) => setWriting((w) => w && { ...w, look: { ...w.look, font: f } })}
                    color={writing.look.color} onColor={(col) => setWriting((w) => w && { ...w, look: { ...w.look, color: col } })}
                    label={!!writing.look.bg}
                    onLabel={() => setWriting((w) => w && { ...w, look: { ...w.look, bg: w.look.bg ? null : reelStyle.hook.bg ?? '#7C5CFF' } })}
                    ideas={suggestions}
                    bottom={textBottom}
                    inset={kb > 0 ? 0 : bottomSafe}
                    onHeight={setComposerH}
                />
            ) : null}

            {gifOpen ? <GifSheet onPick={(m) => { setGifOpen(false); void addGif(m); }} onClose={() => setGifOpen(false)} /> : null}


            <ReadySheet
                visible={ready}
                videoUri={exported?.uri.endsWith('.mp4') ? exported.uri : null}
                posterUri={exported?.poster ?? null}
                watermark={draft.watermark}
                onToggleWatermark={() => {
                    updateHandDraft((x) => ({ ...x, watermark: !x.watermark }), draft.id);
                    setReady(false);
                    // Re-render with the new setting; the draft is read fresh inside.
                    setTimeout(() => void runExport(), 350);
                }}
                feature={draft.feature?.ok ?? true}
                onToggleFeature={() => void recordFeature(draft.id, !(draft.feature?.ok ?? true))}
                onClose={() => setReady(false)}
            />

            <CreatorSheet
                visible={creatorOpen}
                mode={creatorMode}
                initial={creator}
                background={frameAt(draft.frames, Math.max(0, end - 0.05)) ?? draft.clip.thumbUri ?? null}
                reelStyle={reelStyle}
                outro={endsOnCard(draft.outro, creator)}
                onOutro={(on) => edit((x) => ({ ...x, outro: on }))}
                onSave={saveCreator}
                onSkip={() => {
                    skipCreator();
                    setCreatorOpen(false);
                    setTimeout(() => void runExport(), 350);
                }}
                onClose={() => setCreatorOpen(false)}
            />
        </View>
    );
}

/** Cards, Text, Overlay, Stamp, Audio and Volume as CapCut-style drawers in the bottom area. */
function HandPanel({
    panel, onDone, draft, reading, unsure, slotView, onUnknown, onRunout,
    onStamp, soundVolume, volume, volumeLabel, onVolume, onSlide, onAddSound, onSfx, onRecord, onOwnVoice, fx, rows, onFx, onRow, onChangeSounds, fade, onFade,
}: {
    panel: PanelKey; onDone: () => void;
    draft: HandDraft; reading: boolean; unsure: number;
    slotView: (s: Slot) => React.ReactNode; onUnknown: (seat: number) => void;
    onRunout: (style: RunoutStyle) => void;
    onStamp: (k: StampKind) => void;
    soundVolume: number;
    volume: number; volumeLabel: string; onVolume: (v: number, live: boolean) => void; onSlide: (on: boolean) => void;
    onAddSound: () => void;
    onSfx: () => void;
    onRecord: () => void;
    /** Voice-overs in the creator's own voice (components/hand/voice-sheet). */
    onOwnVoice: () => void;
    /**
     * The sound effects all together and each sound on its own (lib/hand/sound-levels),
     * live while a slider moves (onSlide brackets it). On a replay, its effects are changed in a sheet.
     */
    fx: number; rows: SoundRow[]; onFx: (v: number) => void; onRow: (row: SoundRow, v: number) => void; onChangeSounds?: () => void;
    /** The selected element's fades in seconds, and the most its span allows; null without one. */
    fade: { fadeIn: number; fadeOut: number; max: number } | null;
    onFade: (which: 'fadeIn' | 'fadeOut', seconds: number, live: boolean) => void;
}) {
    const { c } = useTheme();
    const tab = tr.hand.editor.panel[panel];
    // The Audio panel's list of each sound, folded away until asked for.
    const [each, setEach] = useState(false);

    return (
        <Panel tabs={[{ key: panel, label: tab }]} tab={panel} onTab={() => {}} onDone={onDone}>
            {panel === 'cards' ? (
                <ScrollView contentContainerStyle={{ paddingTop: 14, gap: 12 }} showsVerticalScrollIndicator={false}>
                    {unsure ? (
                        <View style={styles.flag}><Icon name="alert" size={13} color={c.amber} /><Text style={[styles.hint, { color: c.amber }]}>{tr.hand.editor.cardsToCheck(unsure)}</Text></View>
                    ) : <Text style={[styles.hint, { color: c.textSecondary }]}>{reading ? tr.hand.editor.stillReadingShort : tr.hand.editor.tapToFix}</Text>}
                    <View style={styles.cardGroups}>
                        {draft.players.map((p, seat) => (
                            <View key={seat} style={{ gap: 6 }}>
                                <Text style={[styles.cardLabel, { color: c.textSecondary }]} numberOfLines={1}>{p.me ? tr.hand.me : playerName(p.name)}</Text>
                                <CardRow gap={4}>
                                    {p.unknown ? (
                                        <Pressable onPress={() => onUnknown(seat)} style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={tr.hand.editor.unknownA11y}>
                                            <PlayingCard code={null} size="s" tone="back" /><PlayingCard code={null} size="s" tone="back" />
                                        </Pressable>
                                    ) : [0, 1].map((index) => slotView({ kind: 'player', seat, index }))}
                                </CardRow>
                            </View>
                        ))}
                        <View style={{ gap: 6 }}>
                            <Text style={[styles.cardLabel, { color: c.textSecondary }]}>{tr.hand.board}</Text>
                            <CardRow gap={4}>{[0, 1, 2, 3, 4].map((index) => slotView({ kind: 'board', index }))}</CardRow>
                        </View>
                    </View>
                    {draft.actions.length ? <Text style={[styles.hint, { color: c.textSecondary }]} numberOfLines={2}>{actionSummary(draft)}</Text> : null}
                </ScrollView>
            ) : null}

            {panel === 'overlay' ? (
                <View style={{ gap: 4 }}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roundRow}>
                        <RoundTool icon="layers" label={tr.hand.card} on={false} onPress={() => onRunout('card')} />
                        <RoundTool icon="minus" label={tr.hand.strip} on={false} onPress={() => onRunout('strip')} />
                        <RoundTool icon="users" label={tr.hand.separate} on={false} onPress={() => onRunout('separate')} />
                    </ScrollView>
                    <Text style={[styles.hint, { color: c.textSecondary }]}>{tr.hand.editor.overlayHint}</Text>
                </View>
            ) : null}

            {panel === 'stamp' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.roundRow}>
                    {STAMPS.map((k) => (
                        <RoundTool key={k} icon={k === 'none' ? 'close' : k === 'eliminated' || k === 'bad-beat' ? 'skull' : 'trophy'}
                            label={k === 'none' ? poker.stamps.none : poker.stamps[k].toLowerCase().replace(/^./, (m) => m.toUpperCase())}
                            on={draft.stamp === k} onPress={() => onStamp(k)} />
                    ))}
                </ScrollView>
            ) : null}

            {panel === 'audio' ? (
                <ScrollView contentContainerStyle={{ gap: 6 }} showsVerticalScrollIndicator={false}>
                    {rows.length ? (
                        <View style={{ paddingTop: 12 }}>
                            <View style={styles.soundsHead}>
                                <Text style={[styles.cardLabel, { color: c.textSecondary }]}>{tr.hand.editor.soundEffects}</Text>
                                {onChangeSounds ? (
                                    <Pressable onPress={onChangeSounds} hitSlop={8} accessibilityRole="button">
                                        <Text style={[styles.changeLink, { color: c.accentInk }]}>{tr.hand.editor.changeSounds}</Text>
                                    </Pressable>
                                ) : null}
                            </View>
                            {/* All the sound effects together: 100 % as made. */}
                            <Slider value={fx} min={0} max={MAX_LEVEL} step={0.05} mark={1} format={pct} onChange={onFx} onSlide={onSlide} />
                            <Pressable onPress={() => { void Haptics.selectionAsync(); setEach((x) => !x); }} style={styles.eachHead} accessibilityRole="button" accessibilityState={{ expanded: each }}>
                                <Text style={[styles.cardLabel, { color: c.textSecondary, flex: 1 }]}>{tr.hand.editor.eachSound}</Text>
                                <Icon name={each ? 'chevron-up' : 'chevron-down'} size={16} color={c.textTertiary} />
                            </Pressable>
                            {each ? rows.map((row) => (
                                <View key={row.key} style={styles.eachRow}>
                                    <Text style={[styles.eachName, { color: c.text }]} numberOfLines={1}>
                                        {row.kind === 'cue' ? tr.replay.sounds.kinds[row.cue] : row.name}
                                    </Text>
                                    <View style={{ flex: 1 }}>
                                        <Slider value={row.value} min={0} max={MAX_LEVEL} step={0.05} mark={1} format={pct} onChange={(v) => onRow(row, v)} onSlide={onSlide} />
                                    </View>
                                </View>
                            )) : null}
                        </View>
                    ) : null}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.roundRow, rows.length ? { paddingTop: 4 } : null]}>
                        <RoundTool icon="zap" label={tr.hand.editor.soundFx} on={false} onPress={onSfx} />
                        <RoundTool icon="mic" label={tr.hand.editor.recordVoice} on={false} onPress={onRecord} />
                        <RoundTool icon="sparkles" label={tr.hand.ownVoice.entry} on={false} onPress={onOwnVoice} />
                        <RoundTool icon="film" label={tr.hand.editor.fromVideo} on={false} onPress={onAddSound} />
                        {/* A replay has no clip of its own to hear. */}
                        {draft.replay ? null : (
                            <RoundTool icon="volume" label={soundVolume === 0 ? tr.hand.editor.unmuteClip : tr.hand.editor.muteClip} on={soundVolume === 0}
                                onPress={() => onVolume(soundVolume === 0 ? 1 : 0, false)} />
                        )}
                    </ScrollView>
                    {rows.length ? null : <Text style={[styles.hint, { color: c.textSecondary }]}>{tr.hand.editor.audioHint}</Text>}
                </ScrollView>
            ) : null}

            {panel === 'volume' ? (
                <View style={{ paddingTop: 16, gap: 6 }}>
                    <Text style={[styles.cardLabel, { color: c.textSecondary }]} numberOfLines={1}>{volumeLabel}</Text>
                    <Slider value={volume} min={0} max={1} mark={1} format={pct} onChange={(v) => onVolume(v, true)} onSlide={onSlide} />
                </View>
            ) : null}

            {panel === 'fade' && fade ? (
                <View style={{ paddingTop: 12, gap: 10 }}>
                    {([['fadeIn', tr.hand.editor.fadeIn], ['fadeOut', tr.hand.editor.fadeOut]] as const).map(([k, label]) => (
                        <View key={k} style={{ gap: 2 }}>
                            <Text style={[styles.cardLabel, { color: c.textSecondary }]}>{label}</Text>
                            <Slider value={Math.min(fade[k], fade.max)} min={0} max={fade.max} step={0.1}
                                format={(v) => (v <= 0 ? tr.hand.editor.none : `${formatNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`)} onChange={(v) => onFade(k, v, true)} onSlide={onSlide} />
                        </View>
                    ))}
                </View>
            ) : null}
        </Panel>
    );
}

/** A grip where the preview meets the deck: drag up to grow the deck, down to shrink it back; a double tap resets it. */
function DeckHandle({ height, max, onHeight }: { height: number; max: number; onHeight: (h: number) => void }) {
    const e = useEditorColors();
    const [active, setActive] = useState(false);
    const live = useRef({ height, max, onHeight });
    live.current = { height, max, onHeight };
    const start = useRef(height);
    const lastTap = useRef(0);
    const clamp = (h: number) => Math.round(Math.max(BOTTOM_H, Math.min(live.current.max, h)));
    const responder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
            start.current = live.current.height;
            setActive(true);
            const now = Date.now();
            if (now - lastTap.current < 300) live.current.onHeight(BOTTOM_H);
            lastTap.current = now;
        },
        onPanResponderMove: (_, gs) => live.current.onHeight(clamp(start.current - gs.dy)),
        onPanResponderRelease: () => setActive(false),
        onPanResponderTerminate: () => setActive(false),
    })).current;
    return (
        <View {...responder.panHandlers} hitSlop={{ top: 8, bottom: 4 }} style={styles.handle}
            accessibilityRole="adjustable" accessibilityLabel={tr.hand.editor.timelineHeight}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(ev) => onHeight(clamp(height + (ev.nativeEvent.actionName === 'increment' ? 60 : -60)))}>
            <View style={[styles.grip, { backgroundColor: active ? e.fg : e.faint }]} />
        </View>
    );
}

function sameRect(a: PartRect | undefined, b: PartRect): boolean {
    return !!a && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
}

const styles = StyleSheet.create({
    handle: { height: HANDLE_H, alignItems: 'center', justifyContent: 'center' },
    grip: { width: 36, height: 4, borderRadius: 2 },
    screen: { flex: 1 },
    canvas: { position: 'absolute', left: 0, top: 0, width: CANVAS_W, height: CANVAS_H, backgroundColor: 'transparent' },
    measure: { position: 'absolute', left: -2 * CANVAS_W, top: 0, width: CANVAS_W, height: CANVAS_H, opacity: 0 },
    uiChip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 26, paddingHorizontal: 9, borderRadius: radius.full },
    uiChipText: { fontFamily: font.sansSemiBold, fontSize: 11.5 },
    previewChip: { position: 'absolute', top: 10, right: 16 },
    stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    banner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: TRACK_INSET, paddingTop: 8 },
    bannerText: { flexShrink: 1, fontFamily: font.sans, fontSize: 12 },
    flag: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    hint: { fontFamily: font.sans, fontSize: 12 },
    cardGroups: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 12 },
    cardLabel: { fontFamily: font.sansMedium, fontSize: 12 },
    soundsHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    eachHead: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, marginTop: 4 },
    changeLink: { fontFamily: font.sansSemiBold, fontSize: 13 },
    eachRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    eachName: { width: 96, fontFamily: font.sansMedium, fontSize: 13 },
    roundRow: { flexDirection: 'row', gap: 4, paddingTop: 18, paddingRight: 8 },
    previewClose: { position: 'absolute', top: 8, left: 12, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
    previewPlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
    previewPlayDisc: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)', paddingLeft: 3 },
    exportHint: {
        position: 'absolute', left: 16, right: 16, zIndex: 5, flexDirection: 'row', alignItems: 'center', gap: 8,
        paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth,
    },
    exportHintText: { flex: 1, fontFamily: font.sans, fontSize: 13, lineHeight: 18 },
});
