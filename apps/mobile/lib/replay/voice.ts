// lib/replay/voice.ts
//
// A voice-over in the creator's own voice on a table replay: the same voice
// sheet the clip editor uses (components/hand/voice-sheet.tsx, lib/hand/
// voice.ts), with the replay's hand as the story to write it from, landing as
// a web-format voice layer (its public URL and its words), which the player
// and the export draw subtitles from (render.ts drawCaptions), as on the web.

import { layerId } from '@/lib/replay/web/hand';
import { describeHand } from '@/lib/replay/web/replay';
import type { ReelDoc, ReelLayer } from '@/lib/replay/web/types';
import type { VoiceOver } from '@/lib/hand/voice';

/** The replay's hand in plain lines, as the web tells it (apps/web lib/reel/voice.ts storyOf). */
export function replayStory(doc: ReelDoc): string {
    const r = doc.replay;
    if (!r) return '';
    const lines: string[] = [];
    const hook = doc.layers.find((l) => l.id === doc.hookId)?.text;
    if (hook) lines.push(`The video's opening line: "${hook}"`);
    lines.push(`${r.hand.title}. As the player told it: ${r.told.text}`);
    for (const st of describeHand(r.hand)) {
        lines.push(`${st.street}${st.board.length ? ` [${st.board.filter(Boolean).join(' ')}]` : ''}: ${st.lines.join('; ') || 'no betting'}`);
    }
    const notes = r.coach?.streets.filter((s) => s.on && s.verdict !== 'none') ?? [];
    if (notes.length) lines.push(`Coach: ${notes.map((s) => `${s.street} ${s.label}: ${s.note}`).join(' ')} Lesson: ${r.coach!.lesson}`);
    return lines.join('\n');
}

/** The doc with the voice-over on it from `at`, trimmed to the reel, with its subtitles on. */
export function withVoiceOver(doc: ReelDoc, v: VoiceOver, at: number, total: number, name: string): ReelDoc {
    const from = Math.max(0, Math.min(at, total - 0.5));
    const layer: ReelLayer = {
        id: layerId(), kind: 'audio', from: Math.round(from * 10) / 10, until: Math.round(Math.min(total, from + v.length) * 10) / 10,
        sound: { src: v.url, name, offset: 0, length: v.length, volume: 1, role: 'voice', words: v.words, captions: true },
    };
    return { ...doc, layers: [...doc.layers, layer] };
}
