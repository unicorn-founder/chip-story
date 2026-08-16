// app/lib/framing.ts
import { RoboflowPrediction } from '@/app/lib/roboflow';

// Retrained detector (2026-08-14), addressing tight boxes clipping the bottom
// chip on short stacks and duplicate detections per stack. Probed against the
// live endpoint before switching: class name unchanged ('Framing-Detector'),
// and on a 7-stack eval image it returned exactly 7 boxes at >=0.89 — three of
// them short stacks, the old model's weak case. NOT yet measured by a full
// eval run; the counting metrics are the judge.
export const FRAMING_MODEL_ID = 'felixs-workspace-cvkfl';
export const FRAMING_VERSION = 'framing-detector-3-yolov8s-t1';
export const FRAMING_STACK_CLASS = 'Framing-Detector';
// 0.75 with the retrained model (was 0.40 with v2). NB this is passed to
// Roboflow as the API confidence parameter, so boxes below it are never
// returned at all — a stack the detector is unsure of vanishes silently rather
// than arriving flagged. If recall drops on the next eval, this is the knob.
export const FRAMING_MIN_CONF = 0.75;

const MIN_BOX_AREA_FRAC = 0.004;
const BASE_SPREAD_FACTOR = 0.7;   // your calibrated value
const OVERLAP_MAX = 0.6;
const WIDTH_CV_MAX = 0.55;

export interface Validity { valid: boolean; reason?: string; }
type Box = { x: number; y: number; width: number; height: number };

const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const std = (xs: number[]) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));

export function filterStacks(preds: RoboflowPrediction[], imageArea: number): RoboflowPrediction[] {
    return preds.filter(
        (p) =>
            p.class === FRAMING_STACK_CLASS &&
            p.confidence >= FRAMING_MIN_CONF &&
            (imageArea <= 0 || (p.width * p.height) / imageArea >= MIN_BOX_AREA_FRAC)
    );
}

export function validateArrangement(stacks: Box[]): Validity {
    if (stacks.length === 0)
        return { valid: false, reason: "We couldn't find any chip stacks. Line them up inside the box and retake." };
    if (stacks.length === 1) return { valid: true };

    const widths = stacks.map((s) => s.width);
    const medianW = median(widths);

    const bottoms = stacks.map((s) => s.y + s.height / 2);
    if (Math.max(...bottoms) - Math.min(...bottoms) > BASE_SPREAD_FACTOR * medianW)
        return { valid: false, reason: 'Lay your stacks in a single row, side by side, then retake.' };

    const sorted = [...stacks].sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i - 1], b = sorted[i];
        const frac = ((a.x + a.width / 2) - (b.x - b.width / 2)) / Math.min(a.width, b.width);
        if (frac > OVERLAP_MAX)
            return { valid: false, reason: 'Your stacks are bunched together. Spread them into one row, side by side.' };
    }

    if (std(widths) / mean(widths) > WIDTH_CV_MAX)
        return { valid: false, reason: 'Some stacks look closer than others. Line them up at the same distance and retake.' };

    return { valid: true };
}