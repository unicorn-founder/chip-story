// lib/replay/voice.ts
//
// A table replay's hand in plain lines, for "Write it for me" in the voice
// sheet (components/hand/voice-sheet.tsx): told as the web tells it (apps/web
// lib/reel/voice.ts storyOf), with the coach's notes when there are some.

import { describeHand, type ReplayDoc } from '@/lib/replay/web/replay';

export function replayStory(replay: ReplayDoc, hook?: string | null): string {
    const lines: string[] = [];
    if (hook) lines.push(`The video's opening line: "${hook}"`);
    lines.push(`${replay.hand.title}. As the player told it: ${replay.told.text}`);
    for (const st of describeHand(replay.hand)) {
        lines.push(`${st.street}${st.board.length ? ` [${st.board.filter(Boolean).join(' ')}]` : ''}: ${st.lines.join('; ') || 'no betting'}`);
    }
    const notes = replay.coach?.streets.filter((s) => s.on && s.verdict !== 'none') ?? [];
    if (notes.length) lines.push(`Coach: ${notes.map((s) => `${s.street} ${s.label}: ${s.note}`).join(' ')} Lesson: ${replay.coach!.lesson}`);
    return lines.join('\n');
}
