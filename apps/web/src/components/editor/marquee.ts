// src/components/editor/marquee.ts
//
// Selecting several layers at once on a stage, shared by the reel editor
// (Stage.tsx) and the end card editor (components/endcard/CardStage.tsx): drag
// across empty canvas and every layer the box touches joins the selection;
// shift-click adds or drops one; drag any of them and they all move together.
// Pure geometry on boxes in fractions of the frame, plus the DOM outlines a
// stage paints from each drawn frame (no React re-render while it plays).

export interface Box { id: string; x: number; y: number; w: number; h: number }

/** The box between two points, whichever way it was dragged. */
export function rectOf(a: { x: number; y: number }, b: { x: number; y: number }): Omit<Box, 'id'> {
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** Every box the rectangle touches, in drawing order. */
export function touching(boxes: Box[], r: Omit<Box, 'id'>): string[] {
    return boxes.filter((b) => b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y).map((b) => b.id);
}

/** The smallest box around them all. */
export function union(boxes: Box[]): Omit<Box, 'id'> | null {
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** A drag of the whole group held so it stays on the frame, as far as it can. */
export function clampMove(group: Omit<Box, 'id'>, dx: number, dy: number): { dx: number; dy: number } {
    const fit = (d: number, lo: number, size: number) => (size >= 1 ? 0 : Math.max(-lo, Math.min(1 - lo - size, d)));
    return { dx: fit(dx, group.x, group.w), dy: fit(dy, group.y, group.h) };
}

/** A click with shift (or ⌘/Ctrl) adds the layer to the selection or takes it out. */
export const toggles = (e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => e.shiftKey || e.metaKey || e.ctrlKey;

/**
 * Outlines for each selected layer and a dashed one around the group, kept as
 * absolutely positioned children of `layer` (created as needed, hidden when
 * unused). `outline` and `group` are the class names to give them.
 */
export function paintOutlines(layer: HTMLElement | null, boxes: Box[], outline: string, group: string) {
    if (!layer) return;
    const want = boxes.length > 1 ? boxes.length + 1 : 0;
    while (layer.children.length < want) layer.appendChild(document.createElement('div'));
    const kids = [...layer.children] as HTMLElement[];
    const all = boxes.length > 1 ? [...boxes, { id: '', ...union(boxes)! }] : [];
    kids.forEach((el, i) => {
        const b = all[i];
        if (!b) { el.style.display = 'none'; return; }
        el.className = i === boxes.length ? group : outline;
        el.style.display = 'block';
        el.style.left = `${b.x * 100}%`;
        el.style.top = `${b.y * 100}%`;
        el.style.width = `${b.w * 100}%`;
        el.style.height = `${b.h * 100}%`;
    });
}
