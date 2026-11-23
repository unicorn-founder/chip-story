// lib/replay/voice.ts
//
// A table replay's hand in plain lines, for "Write it for me" in the voice
// sheet (components/hand/voice-sheet.tsx): told as the web tells it (apps/web
// lib/reel/voice.ts storyOf), the action only.

import { describeHand, type ReplayDoc } from '@/lib/replay/web/replay';

export function replayStory(replay: ReplayDoc, hook?: string | null): string {
    const lines: string[] = [];
    if (hook) lines.push(`The video's opening line: "${hook}"`);
    lines.push(`${replay.hand.title}. As the player told it: ${replay.told.text}`);
    for (const st of describeHand(replay.hand)) {
        lines.push(`${st.street}${st.board.length ? ` [${st.board.filter(Boolean).join(' ')}]` : ''}: ${st.lines.join('; ') || 'no betting'}`);
    }
    return lines.join('\n');
}
