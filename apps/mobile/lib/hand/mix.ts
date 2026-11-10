// lib/hand/mix.ts
//
// The exported reel's sound as an ffmpeg filter graph (lib/hand/video composite
// runs it): the clip's own sound and every sound layer, mixed the way an
// editor would:
//
//   - effects back off a little whenever someone speaks or shouts: the clip's
//     sound and any voice-over drive a compressor on the effects (sidechain), so
//     a sound never buries the players' reaction or the creator's voice
//   - the clip dips a little under each effect, so a hit still lands
//   - music sits underneath, as it was added
//   - with an end card, the clip and what was added fade out over its last
//     moment; effects run on into the end card (its whoosh)
//   - the whole reel is evened out to the loudness the platforms play at
//     (−14 LUFS, peaks under −1.5 dB), so a quiet phone clip isn't drowned out
//     by the reels around it and a loud one doesn't clip
//
// Pure, so the graph can be run on a computer too.

export interface MixSound {
    /** The ffmpeg input index of its file. */
    input: number;
    role: 'fx' | 'voice' | 'music';
    /** Seconds into the reel it starts at. */
    at: number;
    /** Where in the file it starts, and how much of it plays. */
    offset: number;
    length: number;
    volume: number;
    /** Seconds it fades out over before its end (the end card's music). */
    fadeOut?: number;
}

export interface MixInput {
    /** The clip has sound and it isn't muted: input 0's audio at `clipVolume`. */
    clip: boolean;
    clipVolume: number;
    sounds: MixSound[];
    duration: number;
    /** An end card follows: what isn't an effect fades out over this many seconds before `duration`. */
    tail: number | null;
}

/**
 * Effects back off a little once the voices pass about −20 dB: a safety net, as
 * auto sounds are already set against the clip around them (lib/hand/autosound).
 */
const DUCK_FX = 'threshold=0.1:ratio=1.6:attack=5:release=350';
/** The clip dips a few dB under each effect, so a hit lands. */
const DIP_CLIP = 'threshold=0.06:ratio=3:attack=5:release=300';
/** What Instagram and TikTok normalise to, give or take. */
const LOUDNESS = 'loudnorm=I=-14:TP=-1.5:LRA=11';

/** The filter graph's audio part and the label of its output, or null when there is no sound at all. */
export function mixGraph({ clip, clipVolume, sounds, duration, tail }: MixInput): { chain: string[]; out: string | null } {
    const chain: string[] = [];
    const label = (s: MixSound, i: number) => {
        const ms = Math.round(Math.max(0, s.at) * 1000);
        chain.push(`[${s.input}:a]atrim=start=${s.offset.toFixed(3)}:end=${(s.offset + s.length).toFixed(3)},asetpts=PTS-STARTPTS,`
            + `aformat=sample_rates=44100:channel_layouts=stereo,volume=${s.volume.toFixed(2)},`
            + (s.fadeOut ? `afade=t=out:st=${Math.max(0, s.length - s.fadeOut).toFixed(3)}:d=${Math.min(s.fadeOut, s.length).toFixed(3)},` : '')
            + `adelay=delays=${ms}:all=1[${s.role}${i}]`);
        return `[${s.role}${i}]`;
    };
    const mix = (inputs: string[], out: string) => {
        if (inputs.length === 1) { chain.push(`${inputs[0]}anull[${out}]`); return `[${out}]`; }
        chain.push(`${inputs.join('')}amix=inputs=${inputs.length}:duration=longest:dropout_transition=0:normalize=0[${out}]`);
        return `[${out}]`;
    };

    const fx = sounds.filter((s) => s.role === 'fx').map(label);
    const voices = sounds.filter((s) => s.role === 'voice').map(label);
    const music = sounds.filter((s) => s.role === 'music').map(label);
    let clipOut = clip ? '[clip]' : null;
    if (clip) chain.push(`[0:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${clipVolume.toFixed(2)}[clip]`);

    // The effects, backing off under whoever speaks; the clip dipping under them.
    let fxOut = fx.length ? mix(fx, 'fxbus') : null;
    const speakers = [...(clipOut ? [clipOut] : []), ...voices];
    if (fxOut && speakers.length) {
        const keys = speakers.map((sp, i) => {
            chain.push(`${sp}asplit=2[sp${i}][spk${i}]`);
            return `[spk${i}]`;
        });
        const spoken = speakers.map((_, i) => `[sp${i}]`);
        if (clipOut) clipOut = spoken[0];
        voices.splice(0, voices.length, ...spoken.slice(clipOut ? 1 : 0));
        const key = mix(keys, 'voicekey');
        // A compressor stops at the end of whichever of its two inputs ends first. Its
        // key is padded with silence so the effects run on past the clip (into the end card).
        chain.push(`${key}apad[voicepad]`);
        chain.push(`${fxOut}[voicepad]sidechaincompress=${DUCK_FX}[fxduck]`);
        fxOut = '[fxduck]';
        if (clipOut) {
            // Both sides padded: the clip mustn't go silent when the last effect ends, and
            // the compressor must keep reading the effects after the clip ends, or ffmpeg 6
            // (ffmpeg-kit's) stalls on the split. The reel's -t cuts the silence off.
            chain.push(`${fxOut}asplit=2[fxmain][fxkey]`);
            chain.push(`[fxkey]apad[fxkeypad]`);
            chain.push(`${clipOut}apad[clippad]`);
            chain.push(`[clippad][fxkeypad]sidechaincompress=${DIP_CLIP}[clipdip]`);
            clipOut = '[clipdip]';
            fxOut = '[fxmain]';
        }
    }

    // The clip, voices and music; faded out under an end card.
    const bed = [...(clipOut ? [clipOut] : []), ...voices, ...music];
    let out = bed.length ? mix(bed, 'bed') : null;
    if (out && tail) {
        const t = Math.min(tail, duration / 2);
        chain.push(`${out}afade=t=out:st=${(duration - t).toFixed(3)}:d=${t.toFixed(3)},apad[bedout]`);
        out = '[bedout]';
    }
    if (fxOut) out = out ? mix([out, fxOut], 'all') : fxOut;
    if (!out) return { chain, out: null };
    // Stereo named on both sides of the resample: ffmpeg 6's loudnorm only promises "2
    // channels", and the AAC encoder then can't pick a layout ("Cannot select channel layout").
    chain.push(`${out}${LOUDNESS},aformat=channel_layouts=stereo,aresample=44100,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[aout]`);
    return { chain, out: '[aout]' };
}
