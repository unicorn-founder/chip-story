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

import sharp from "sharp";
import {
  ColorResult,
  Lab,
  hexToRgb,
  rgbToLab,
  decodeImage,
  DecodedImage,
  Point,
} from "@/app/lib/color";
import { runSegmentation, RoboflowResponse } from "@/app/lib/roboflow";
import {
  deriveReferenceColorFromPolygon,
  deriveReferenceColorFromGuide,
} from "@/app/lib/referenceColor";

/** Row shape from public.event_chips. */
export interface EventChip {
  id: string;
  value: number;
  color: string | null;
  color_name: string | null;
  photo_url?: string | null; // used by resolveEventChipColors()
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
// A sample whose chroma is below this is penalized when matching a CHROMATIC
// reference — it's too desaturated to confidently be a vivid colour. Higher
// than NEUTRAL_CHROMA so that dull, dark, warm-tinted chips (e.g. black chips
// that pick up a brown cast in-stack, chroma ~8–15) are pushed toward the
// neutral/black reference instead of matching a vivid orange by hue alone.
const GRAY_PENALTY_FLOOR = 20;
// Penalty per unit the sample is DULLER than the chromatic reference. Stops a
// low-chroma sample from matching a far more saturated reference; one-sided, so
// a sample more saturated than its (often over-saturated) reference isn't hurt.
const W_CHROMA_DEFICIT = 0.1;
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
  const grayPenalty = Math.max(0, GRAY_PENALTY_FLOOR - cS) * W_GRAY_PENALTY;
  const chromaDeficit = Math.max(0, cR - cS) * W_CHROMA_DEFICIT;
  return dh * W_HUE + grayPenalty + chromaDeficit;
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

// ============================================================================
// Reference-color resolution (async, network + image decode).
//
// Derives each reference chip's MATCH color from its own photo, using your
// Roboflow reference detector to locate the chip and the pixel sampler to read
// its rim. This puts references in the same color domain as stack samples.
//
// WHERE TO RUN THIS — important: do it ONCE at registration (you already have
// the analysis route for that) or as a one-time backfill, and store the result
// in event_chips.color. classifyChips() then just reads that stored color with
// zero network cost. Calling resolveEventChipColors() on every snapshot would
// re-detect every reference on every count — N extra Roboflow round-trips per
// classification. The default `onlyMissing: true` guards against that, but the
// right pattern is: resolve -> persist to event_chips.color -> classify reads it.
// ============================================================================

export interface ResolveReferenceOptions {
  modelId?: string; // Roboflow reference-detector model id (defaults to env)
  version?: string; // reference-detector version (defaults to env)
  confidence?: number; // 0–100
  overlap?: number; // 0–100
  maxDim?: number; // normalize longest side before inference (default 1600)
  onlyMissing?: boolean; // only derive chips with no color yet (default true)
  fetchImpl?: typeof fetch; // injectable fetch (tests)
}

const REF_MAX_DIM = 1600;

async function normalizeForInference(buffer: Buffer, maxDim: number) {
  const out = await sharp(buffer)
      .rotate()
      .resize({ width: maxDim, height: maxDim, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 90 })
      .toBuffer();
  return { buffer: out, b64: out.toString("base64") };
}

// The reference photo's subject is the chip nearest the image center (the
// capture guide centers it), tie-broken by larger area. Points are scaled from
// the detector's coordinate space into the decoded image's space.
function pickSubjectPolygon(seg: RoboflowResponse, img: DecodedImage): Point[] | null {
  if (!seg.predictions.length) return null;
  const sx = seg.image.width ? img.width / seg.image.width : 1;
  const sy = seg.image.height ? img.height / seg.image.height : 1;
  const cx0 = img.width / 2;
  const cy0 = img.height / 2;
  const best = seg.predictions
      .map((p) => ({
        p,
        dist: Math.hypot(p.x * sx - cx0, p.y * sy - cy0),
        area: p.width * sx * (p.height * sy),
      }))
      .sort((a, b) => a.dist - b.dist || b.area - a.area)[0].p;
  return best.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy }));
}

/**
 * Fetch a single reference photo and return its photo-derived rim color (hex),
 * using the Roboflow reference detector to locate the chip, then the pixel
 * sampler. Falls back to the centered-guide sampler if detection finds nothing.
 * Returns null only if no color could be sampled at all.
 */
export async function deriveColorFromPhotoUrl(
    photoUrl: string,
    opts: ResolveReferenceOptions = {}
): Promise<string | null> {
  const doFetch = opts.fetchImpl ?? fetch;
  const res = await doFetch(photoUrl);
  if (!res.ok) throw new Error(`fetch ${res.status}`);
  const input = Buffer.from(await res.arrayBuffer());

  const { buffer: normalized, b64 } = await normalizeForInference(
      input,
      opts.maxDim ?? REF_MAX_DIM
  );

  const seg = await runSegmentation(b64, {
    modelId: opts.modelId,
    version: opts.version,
    confidence: opts.confidence,
    overlap: opts.overlap,
  }).catch((e) => {
    console.error("[deriveColorFromPhotoUrl] segmentation failed", e);
    return null;
  });

  const img = await decodeImage(normalized);

  let color = null;
  if (seg) {
    const polygon = pickSubjectPolygon(seg, img);
    if (polygon) color = deriveReferenceColorFromPolygon(img, polygon);
  }
  if (!color) color = await deriveReferenceColorFromGuide(normalized); // fallback
  return color?.hex ?? null;
}

/**
 * Resolve photo-derived colors for a set of event chips. Returns a NEW array;
 * a chip keeps its existing color when it has no photo_url, when `onlyMissing`
 * is true and it already has a color, or when derivation fails. References are
 * processed concurrently.
 *
 * Typical use (resolve once, then persist):
 *   const resolved = await resolveEventChipColors(eventChips, { modelId, version });
 *   // write resolved[i].color back to event_chips, then:
 *   const { summary } = classifyChips(detected, resolved);
 */
export async function resolveEventChipColors(
    eventChips: EventChip[],
    opts: ResolveReferenceOptions = {}
): Promise<EventChip[]> {
  const onlyMissing = opts.onlyMissing ?? true;
  return Promise.all(
      eventChips.map(async (ec) => {
        if (!ec.photo_url) return ec;
        // if (onlyMissing && ec.color) return ec;
        try {
          const hex = await deriveColorFromPhotoUrl(ec.photo_url, opts);
          return hex ? { ...ec, color: hex } : ec;
        } catch (e) {
          console.error(`[resolveEventChipColors] ${ec.id}`, e);
          return ec;
        }
      })
  );
}
