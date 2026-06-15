// app/lib/match.ts
// Match each detected chip's color against the event's reference chips, then
// consolidate chips into stacks.
//
// Matching is hue-based and lightness-invariant. Stack consensus is applied
// CONSERVATIVELY: it only fills in chips whose own sampled color is unreliable
// (too gray/achromatic to trust their hue) or missing. A chip that shows real
// color keeps its own confident per-chip match — consensus never flips it.
// This prevents an over-merged stack (two columns that got clustered together)
// from steamrolling a whole denomination into its neighbour.

import { ColorResult, Lab, hexToRgb, rgbToLab } from "@/app/lib/color";

/** Row shape from public.event_chips. */
export interface EventChip {
  id: string;
  value: number;
  color: string | null;
  color_name: string | null;
}

/** A chip produced by inference + color sampling. */
export interface DetectedChip {
  id: string;
  class: string;
  confidence: number;
  center: { x: number; y: number };
  bbox: { width: number; height: number };
  color: ColorResult | null;
}

export interface ChipMatch {
  eventChipId: string;
  value: number;
  colorName: string | null;
  color: string;
  score: number | null; // distance to the assigned denomination (lower = better)
}

export type ClassifiedChip = DetectedChip & {
  match: ChipMatch | null; // final assignment (per-chip, with conservative stack fill)
  selfMatch: ChipMatch | null; // this chip's own color match, before any stack fill
  stackId: number | null;
};

export interface DenominationTally {
  eventChipId: string;
  value: number;
  colorName: string | null;
  color: string;
  count: number;
  subtotal: number;
}

export interface StackSummary {
  totalChips: number;
  matched: number;
  unmatched: number;
  totalValue: number;
  byDenomination: DenominationTally[];
}

interface Reference {
  id: string;
  value: number;
  color: string;
  colorName: string | null;
  lab: Lab;
}

export type SampleSource = "auto" | "mean" | "dominant";

// --- Tunable matching constants -------------------------------------------
const NEUTRAL_CHROMA = 12; // chroma below this is treated as achromatic
const W_NEUTRAL_CHROMA = 2.0;
const W_NEUTRAL_LIGHT = 0.5;
const W_HUE = 1.0;
const W_GRAY_PENALTY = 4.0;
const STACK_GAP_FACTOR = 0.6; // new stack when x-gap exceeds this * median width
// A chip whose sampled chroma is >= this keeps its own match UNLESS it's a
// near-tie with its column (see CONSENSUS_TIE_MARGIN). Below it, the chip is
// too gray to trust its own hue, so the stack may fill it in regardless.
const CONSENSUS_PROTECT_CHROMA = 12;
// Even a chromatic, "reliable" chip is snapped to its column's consensus when
// its own best score and its score against the consensus differ by no more
// than this. This resolves coin-flips between near-identical references
// (e.g. Gold #c8960c vs Yellow #ffd700, only ~8 deg apart) toward what the
// rest of the column says, without flipping a chip that's a confident,
// clearly-different colour (which has a large gap and stays put).
const CONSENSUS_TIE_MARGIN = 3.0;
// ---------------------------------------------------------------------------

function chroma(lab: Lab): number {
  return Math.hypot(lab.a, lab.b);
}

function hueDeg(lab: Lab): number {
  const h = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
  return h >= 0 ? h : h + 360;
}

function hueDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d <= 180 ? d : 360 - d;
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Score how well a sampled color matches a reference. Lower is better. */
function scoreAgainst(sampleLab: Lab, refLab: Lab): number {
  const cS = chroma(sampleLab);
  const cR = chroma(refLab);
  if (cR < NEUTRAL_CHROMA) {
    return cS * W_NEUTRAL_CHROMA + Math.abs(sampleLab.L - refLab.L) * W_NEUTRAL_LIGHT;
  }
  const dh = hueDiff(hueDeg(sampleLab), hueDeg(refLab));
  const grayPenalty = Math.max(0, NEUTRAL_CHROMA - cS) * W_GRAY_PENALTY;
  return dh * W_HUE + grayPenalty;
}

function sampleLabFor(color: ColorResult, source: SampleSource): Lab {
  const meanLab = color.lab;
  const domLab = rgbToLab(color.dominant.rgb);
  if (source === "mean") return meanLab;
  if (source === "dominant") return domLab;
  return chroma(meanLab) >= chroma(domLab) ? meanLab : domLab;
}

/** Group chips into vertical stacks by x-position (gap-based 1D clustering). */
function clusterByX(chips: DetectedChip[]): number[][] {
  if (chips.length === 0) return [];
  const widths = chips.map((c) => c.bbox.width).filter((w) => w > 0);
  const medW = median(widths) || 80;
  const gap = Math.max(40, STACK_GAP_FACTOR * medW);

  const order = chips.map((_, i) => i).sort((a, b) => chips[a].center.x - chips[b].center.x);
  const clusters: number[][] = [];
  let cur: number[] = [order[0]];
  for (let k = 1; k < order.length; k++) {
    if (chips[order[k]].center.x - chips[order[k - 1]].center.x > gap) {
      clusters.push(cur);
      cur = [order[k]];
    } else {
      cur.push(order[k]);
    }
  }
  clusters.push(cur);
  return clusters;
}

/**
 * Classify detected chips against the event's reference chips.
 *
 * @param sampleSource which sampled color to match on ("auto" default).
 * @param maxScore self-match cutoff — a chip's own match scoring worse than this
 *   won't contribute to its stack's vote (default: no cutoff).
 * @param consolidateStacks whether stack consensus may fill unreliable chips
 *   (default: true). Confident, chromatic chips are never overridden regardless.
 */
export function classifyChips(
    detected: DetectedChip[],
    eventChips: EventChip[],
    opts: { sampleSource?: SampleSource; maxScore?: number; consolidateStacks?: boolean } = {}
): { chips: ClassifiedChip[]; summary: StackSummary } {
  const sampleSource = opts.sampleSource ?? "auto";
  const maxScore = opts.maxScore ?? Infinity;
  const consolidate = opts.consolidateStacks ?? true;

  const references: Reference[] = [];
  const refById = new Map<string, Reference>();
  for (const ec of eventChips) {
    if (!ec.color) continue;
    const rgb = hexToRgb(ec.color);
    if (!rgb) continue;
    const ref: Reference = {
      id: ec.id,
      value: ec.value,
      color: ec.color,
      colorName: ec.color_name,
      lab: rgbToLab(rgb),
    };
    references.push(ref);
    refById.set(ref.id, ref);
  }

  const matchFor = (ref: Reference, score: number | null): ChipMatch => ({
    eventChipId: ref.id,
    value: ref.value,
    colorName: ref.colorName,
    color: ref.color,
    score: score === null ? null : Number(score.toFixed(2)),
  });

  // Pass 1: per-chip color match.
  const sampleLabs: (Lab | null)[] = [];
  const chips: ClassifiedChip[] = detected.map((chip) => {
    if (!chip.color || references.length === 0) {
      sampleLabs.push(null);
      return { ...chip, match: null, selfMatch: null, stackId: null };
    }
    const sampleLab = sampleLabFor(chip.color, sampleSource);
    sampleLabs.push(sampleLab);

    let best: Reference | null = null;
    let bestScore = Infinity;
    for (const ref of references) {
      const s = scoreAgainst(sampleLab, ref.lab);
      if (s < bestScore) {
        bestScore = s;
        best = ref;
      }
    }
    const selfMatch = best && bestScore <= maxScore ? matchFor(best, bestScore) : null;
    return { ...chip, match: selfMatch, selfMatch, stackId: null };
  });

  // Pass 2: stack consensus — ONLY fills unreliable (gray / missing-color) chips.
  if (consolidate && references.length > 0) {
    const clusters = clusterByX(detected);
    clusters.forEach((group, stackId) => {
      const weight = new Map<string, number>();
      for (const idx of group) {
        const sm = chips[idx].selfMatch;
        const lab = sampleLabs[idx];
        if (!sm || !lab) continue;
        weight.set(sm.eventChipId, (weight.get(sm.eventChipId) ?? 0) + chroma(lab));
      }

      let consensusId: string | null = null;
      let bestW = -1;
      for (const [id, w] of weight) {
        if (w > bestW) {
          bestW = w;
          consensusId = id;
        }
      }
      const consensusRef = consensusId ? refById.get(consensusId) ?? null : null;

      for (const idx of group) {
        chips[idx].stackId = stackId;
        if (!consensusRef) continue;

        const sm = chips[idx].selfMatch;
        // Already agrees with the column — nothing to do.
        if (sm && sm.eventChipId === consensusRef.id) continue;

        const lab = sampleLabs[idx];

        // Colorless chip (no usable sample): let the stack fill it in.
        if (lab === null) {
          chips[idx].match = matchFor(consensusRef, null);
          continue;
        }

        const consScore = scoreAgainst(lab, consensusRef.lab);
        const reliable = chroma(lab) >= CONSENSUS_PROTECT_CHROMA;

        if (!reliable) {
          // Too gray to trust its own hue: the stack decides.
          chips[idx].match = matchFor(consensusRef, consScore);
          continue;
        }

        // Reliable, chromatic chip whose own match differs from the column.
        // Snap to the column ONLY if it's a near-tie (its own best score and
        // the consensus score are within CONSENSUS_TIE_MARGIN). selfMatch.score
        // is this chip's global-best score, so consScore >= selfScore always.
        const selfScore = sm?.score ?? Infinity;
        if (consScore - selfScore <= CONSENSUS_TIE_MARGIN) {
          chips[idx].match = matchFor(consensusRef, consScore);
        }
        // Otherwise it's a confident, clearly-different colour — keep its own
        // match so an over-merged column can't steamroll a real denomination.
      }
    });
  }

  // Tally the summary from the final per-chip matches.
  const tallies = new Map<string, DenominationTally>();
  let totalValue = 0;
  let unmatched = 0;
  for (const c of chips) {
    if (!c.match) {
      unmatched++;
      continue;
    }
    totalValue += c.match.value;
    const cur = tallies.get(c.match.eventChipId);
    if (cur) {
      cur.count += 1;
      cur.subtotal += c.match.value;
    } else {
      tallies.set(c.match.eventChipId, {
        eventChipId: c.match.eventChipId,
        value: c.match.value,
        colorName: c.match.colorName,
        color: c.match.color,
        count: 1,
        subtotal: c.match.value,
      });
    }
  }

  const byDenomination = [...tallies.values()].sort((a, b) => b.value - a.value);

  return {
    chips,
    summary: {
      totalChips: chips.length,
      matched: chips.length - unmatched,
      unmatched,
      totalValue,
      byDenomination,
    },
  };
}
