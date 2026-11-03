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
//
// Grouping: chips are grouped into stacks either by the framing-detector boxes
// (opts.stackBoxes, "option A") when provided, or by gap-based x-clustering
// (clusterByX) as the fallback. Box grouping gives cleaner stacks than x-gaps,
// which feeds a cleaner per-stack centroid and a better match.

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

/** A stack bounding box from the framing detector, in the SAME coordinate space
 *  as DetectedChip.center (decoded-image pixels). Center-based (x,y = center). */
export interface StackBox {
  x: number;
  y: number;
  width: number;
  height: number;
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
  // Set when this chip's cluster looks unreliable and should be tap-confirmed.
  // `reasons` lists every check that tripped:
  //  - "near-tie": assigned colour beat the runner-up by < REVIEW_MARGIN
  //  - "high-variance": member colours too spread out to be one denomination
  //    (e.g. a wrong merge fused two differently-coloured stacks)
  //  - "no-match": even the best reference costs more than NO_MATCH_COST, i.e.
  //    nothing actually fits this colour (usually a missing/garbage reference)
  // `cost` is the assigned reference's cost (single digits = good; ~100 = nothing fit).
  // `alternative` is the runner-up reference (null only if there is a single reference).
  review?: {
    reasons: Array<"near-tie" | "high-variance" | "no-match">;
    margin: number;
    spread: number;
    cost: number;
    alternative: ChipMatch | null;
  } | null;
};

export interface DenominationTally {
  eventChipId: string;
  value: number;
  colorName: string | null;
  color: string;
  count: number;
  subtotal: number;
  needsReview: boolean; // a contributing cluster was a near-tie (see ClassifiedChip.review)
  alternative?: { value: number; colorName: string | null; color: string } | null;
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
// How saturated a sample must be to match a CHROMATIC reference, as a FRACTION
// of that reference's own chroma. A vivid reference (orange, chroma ~85) demands
// a saturated sample (~25+) so dull dark chips fall to the neutral/black ref; a
// muted reference (purple, chroma ~27) accepts a desaturated sample (~8+) so a
// washed-out purple chip still matches Purple instead of Black. Replaces the old
// absolute floor, which wrongly demanded the same chroma for every colour.
const GRAY_PENALTY_FRACTION = 0.3;
// Penalty per unit the sample is DULLER than the chromatic reference. Stops a
// low-chroma sample from matching a far more saturated reference; one-sided, so
// a sample more saturated than its (often over-saturated) reference isn't hurt.
const W_CHROMA_DEFICIT = 0.1;
const STACK_GAP_FACTOR = 0.6; // new stack when x-gap exceeds this * median width
// Two stacks are the SAME denomination when their colours match. Compared by
// HUE for chromatic colours (lighting-stable, so a shadowed red column still
// merges with a lit one) and by LIGHTNESS for neutrals. The hue window sits
// below the gap between genuinely-distinct-but-close denominations (e.g. gold
// vs yellow, ~11 deg apart) so those stay separate, yet well above the spread
// between two columns of the same chip (~3-5 deg) so they merge and count
// together.
const MERGE_HUE_DEG = 8;
const MERGE_MIN_CHROMA_RATIO = 0.5; // and chroma not wildly different
const MERGE_NEUTRAL_L = 15; // neutral stacks merge if lightness within this
// When a cluster's assigned reference beats the runner-up by less than this, the
// choice is a coin-flip (e.g. a warm chip sitting between Red and Orange refs).
// Flag it for tap-to-confirm instead of silently committing.
const REVIEW_MARGIN = 4;
// A single denomination's chips cluster tightly in colour. If a cluster's members
// spread further than this from their centroid, it's almost certainly a wrong merge
// (two differently-coloured stacks fused) or a badly-contaminated read — flag it.
// Clean stacks measure <=20 ΔLab; a fused red+teal stack measures ~54.
const CLUSTER_SPREAD_REVIEW = 30;
// If even the assigned (best) reference costs more than this, nothing actually fits
// the cluster's colour — almost always a missing or garbage reference (e.g. vivid
// blue chips with no blue reference score ~100). Good matches are single digits;
// neutral matches top out around the mid-20s; so this sits well clear of both.
const NO_MATCH_COST = 50;
// ---------------------------------------------------------------------------

function chroma(lab: Lab): number {
  return Math.hypot(lab.a, lab.b);
}

// Plain Euclidean distance in Lab. Used only for intra-cluster spread, where a
// simple, predictable metric is what the CLUSTER_SPREAD_REVIEW threshold is tuned to.
function labDistance(p: Lab, q: Lab): number {
  return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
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
  const grayPenalty = Math.max(0, GRAY_PENALTY_FRACTION * cR - cS) * W_GRAY_PENALTY;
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
 * Group chips into stacks using framing-detector boxes (option A). Each chip is
 * assigned to the box that contains its center; if several boxes contain it the
 * nearest box center wins, and a chip outside every box falls to its nearest box.
 * Boxes that end up with no chips are dropped. Returns the same shape as
 * clusterByX (arrays of chip indices), so the rest of the pipeline is unchanged.
 *
 * NOTE: chips outside every box are still assigned to the nearest box. In a
 * cropped, framing-validated single row that's fine; if strays become a problem,
 * add a distance cap here and route the leftovers to their own clusters.
 */
function groupByBoxes(chips: DetectedChip[], boxes: StackBox[]): number[][] {
  const d2 = (cx: number, cy: number, b: StackBox) =>
      (cx - b.x) * (cx - b.x) + (cy - b.y) * (cy - b.y);

  const groups: number[][] = boxes.map(() => []);
  chips.forEach((chip, i) => {
    const cx = chip.center.x;
    const cy = chip.center.y;

    const containing: number[] = [];
    boxes.forEach((b, bi) => {
      const left = b.x - b.width / 2;
      const right = b.x + b.width / 2;
      const top = b.y - b.height / 2;
      const bottom = b.y + b.height / 2;
      if (cx >= left && cx <= right && cy >= top && cy <= bottom) containing.push(bi);
    });

    let target: number;
    if (containing.length === 1) {
      target = containing[0];
    } else if (containing.length > 1) {
      target = containing.reduce(
          (best, bi) => (d2(cx, cy, boxes[bi]) < d2(cx, cy, boxes[best]) ? bi : best),
          containing[0]
      );
    } else {
      target = boxes.reduce(
          (best, _b, bi) => (d2(cx, cy, boxes[bi]) < d2(cx, cy, boxes[best]) ? bi : best),
          0
      );
    }
    groups[target].push(i);
  });

  return groups.filter((g) => g.length > 0);
}

/**
 * Classify detected chips against the event's reference chips.
 *
 * @param sampleSource which sampled color to match on ("auto" default).
 * @param maxScore self-match cutoff — a chip's own match scoring worse than this
 *   won't contribute to its stack's vote (default: no cutoff).
 * @param consolidateStacks whether stack consensus may fill unreliable chips
 *   (default: true). Confident, chromatic chips are never overridden regardless.
 * @param stackBoxes framing-detector stack boxes (option A). When provided, chips
 *   are grouped by box instead of by x-gap; falls back to clusterByX when omitted
 *   or empty. Must be in the same coordinate space as DetectedChip.center.
 */
export function classifyChips(
    detected: DetectedChip[],
    eventChips: EventChip[],
    opts: {
      sampleSource?: SampleSource;
      maxScore?: number;
      consolidateStacks?: boolean;
      stackBoxes?: StackBox[];
    } = {}
): { chips: ClassifiedChip[]; summary: StackSummary } {
  const sampleSource = opts.sampleSource ?? "auto";
  const maxScore = opts.maxScore ?? Infinity;
  const consolidate = opts.consolidateStacks ?? true;

  const references: Reference[] = [];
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

  // Pass 2: cluster-level assignment.
  // The per-chip matches above are kept as `selfMatch` for diagnostics, but the
  // DECISION is made per colour-cluster, not per chip. Chips are grouped into
  // stacks; stacks with near-identical colour are merged into one denomination
  // cluster; each cluster is assigned to ONE reference via a single global
  // (one-to-one) optimisation; every chip in the cluster inherits that
  // reference. This removes two whole failure classes: a single noisy chip can
  // no longer escape its column (edge spots / glare / inlay), and several
  // distinct colours can no longer collapse onto one reference, because each
  // reference is claimed by the cluster that fits it best.
  if (consolidate && references.length > 0) {
    // Group by framing-detector boxes when given (option A), else by x-gap.
    const stacks =
        opts.stackBoxes && opts.stackBoxes.length
            ? groupByBoxes(detected, opts.stackBoxes)
            : clusterByX(detected);

    const med = (xs: number[]) =>
        xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : 0;
    const centroidOf = (members: number[]): Lab | null => {
      const labs = members.map((i) => sampleLabs[i]).filter((l): l is Lab => !!l);
      if (!labs.length) return null;
      return { L: med(labs.map((l) => l.L)), a: med(labs.map((l) => l.a)), b: med(labs.map((l) => l.b)) };
    };

    type Cluster = { members: number[]; centroid: Lab };
    const clusters: Cluster[] = [];
    const colorless: number[][] = []; // stacks with no usable sample
    for (const st of stacks) {
      const c = centroidOf(st);
      if (c) clusters.push({ members: [...st], centroid: c });
      else colorless.push(st);
    }

    // Merge stacks that are the same colour (one denomination split in two).
    // Hue-based for chromatic colours so lighting/shadow doesn't split a column;
    // lightness-based for neutrals; never merge a chromatic with a neutral.
    const sameColor = (p: Lab, q: Lab): boolean => {
      const cp = chroma(p);
      const cq = chroma(q);
      if (cp >= NEUTRAL_CHROMA && cq >= NEUTRAL_CHROMA) {
        return (
            hueDiff(hueDeg(p), hueDeg(q)) <= MERGE_HUE_DEG &&
            Math.min(cp, cq) / Math.max(cp, cq) >= MERGE_MIN_CHROMA_RATIO
        );
      }
      if (cp < NEUTRAL_CHROMA && cq < NEUTRAL_CHROMA) {
        return Math.abs(p.L - q.L) <= MERGE_NEUTRAL_L;
      }
      return false;
    };
    for (let i = 0; i < clusters.length; i++) {
      for (let j = clusters.length - 1; j > i; j--) {
        if (sameColor(clusters[i].centroid, clusters[j].centroid)) {
          clusters[i].members.push(...clusters[j].members);
          const c = centroidOf(clusters[i].members);
          if (c) clusters[i].centroid = c;
          clusters.splice(j, 1);
        }
      }
    }

    const nearestRef = (lab: Lab): Reference =>
        references.reduce((best, r) =>
            scoreAgainst(lab, r.lab) < scoreAgainst(lab, best.lab) ? r : best
        );

    // One global one-to-one assignment of clusters -> distinct references,
    // minimising total cost. Sizes are tiny, so enumerate injective maps
    // exactly. (Only feasible when clusters <= references, which holds whenever
    // every chip belongs to a registered denomination; otherwise fall back to
    // nearest-reference per cluster.)
    let bestAssign: number[] | null = null;
    if (clusters.length <= references.length) {
      let bestCost = Infinity;
      const refIdx = references.map((_, i) => i);
      const search = (ci: number, used: boolean[], acc: number[], cost: number) => {
        if (cost >= bestCost) return;
        if (ci === clusters.length) { bestCost = cost; bestAssign = [...acc]; return; }
        for (const r of refIdx) {
          if (used[r]) continue;
          used[r] = true; acc.push(r);
          search(ci + 1, used, acc, cost + scoreAgainst(clusters[ci].centroid, references[r].lab));
          acc.pop(); used[r] = false;
        }
      };
      search(0, new Array(references.length).fill(false), [], 0);
    }

    // Commit: every chip in a cluster takes the cluster's assigned reference.
    clusters.forEach((cluster, ci) => {
      const ref = bestAssign ? references[bestAssign[ci]] : nearestRef(cluster.centroid);
      // Near-tie check: how much better is the assigned reference than the best
      // OTHER reference for this cluster's colour? A thin margin = coin-flip.
      const assignedCost = scoreAgainst(cluster.centroid, ref.lab);
      let runnerUp: Reference | null = null;
      let runnerUpCost = Infinity;
      for (const r of references) {
        if (r.id === ref.id) continue;
        const c = scoreAgainst(cluster.centroid, r.lab);
        if (c < runnerUpCost) {
          runnerUpCost = c;
          runnerUp = r;
        }
      }
      const margin = runnerUpCost - assignedCost;
      const nearTie = !!runnerUp && margin < REVIEW_MARGIN;

      // High-variance check: how far do the cluster's member colours spread from
      // their centroid? A real single-denomination stack is tight; a wrong merge
      // (two differently-coloured stacks fused) is not.
      let spread = 0;
      for (const idx of cluster.members) {
        const lab = sampleLabs[idx];
        if (lab) spread = Math.max(spread, labDistance(lab, cluster.centroid));
      }
      const highVariance = spread > CLUSTER_SPREAD_REVIEW;

      // No-match check: even the best reference is a poor fit, so nothing here
      // actually matches a registered colour (typically a missing/garbage reference).
      const noMatch = assignedCost > NO_MATCH_COST;

      const reasons: Array<"near-tie" | "high-variance" | "no-match"> = [];
      if (nearTie) reasons.push("near-tie");
      if (highVariance) reasons.push("high-variance");
      if (noMatch) reasons.push("no-match");

      const review =
          reasons.length > 0
              ? {
                reasons,
                margin: Number(margin.toFixed(2)),
                spread: Number(spread.toFixed(1)),
                cost: Number(assignedCost.toFixed(2)),
                alternative: runnerUp ? matchFor(runnerUp, runnerUpCost) : null,
              }
              : null;

      for (const idx of cluster.members) {
        chips[idx].stackId = ci;
        const lab = sampleLabs[idx];
        chips[idx].match = matchFor(ref, lab ? scoreAgainst(lab, ref.lab) : null);
        chips[idx].review = review;
      }
    });
    // Colorless stacks keep their per-chip selfMatch; just give them a stackId.
    colorless.forEach((st, k) => {
      for (const idx of st) chips[idx].stackId = clusters.length + k;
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
      if (c.review && !cur.needsReview) {
        cur.needsReview = true;
        cur.alternative = c.review.alternative
            ? {
              value: c.review.alternative.value,
              colorName: c.review.alternative.colorName,
              color: c.review.alternative.color,
            }
            : null;
      }
    } else {
      tallies.set(c.match.eventChipId, {
        eventChipId: c.match.eventChipId,
        value: c.match.value,
        colorName: c.match.colorName,
        color: c.match.color,
        count: 1,
        subtotal: c.match.value,
        needsReview: !!c.review,
        alternative: c.review?.alternative
            ? {
              value: c.review.alternative.value,
              colorName: c.review.alternative.colorName,
              color: c.review.alternative.color,
            }
            : null,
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
  return Promise.all(
      eventChips.map(async (ec) => {
        if (!ec.photo_url) return ec;
        // Restored. While this line was commented out, `onlyMissing` did
        // nothing and EVERY count re-derived EVERY reference chip: an image
        // fetch + sharp normalise + Roboflow inference + decode per chip, all
        // awaited before counting could begin. On a five-denomination event
        // that is five extra round trips on the critical path of every scan —
        // latency the user waits through, and five more chances to fail or
        // time out. It also made `?rederive=1` meaningless, since the default
        // already re-derived everything.
        //
        // The intended pattern is the one described at the top of this
        // section: derive once, persist to event_chips.color, then let
        // classifyChips read the stored value at zero network cost.
        if (opts.onlyMissing !== false && ec.color) return ec;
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