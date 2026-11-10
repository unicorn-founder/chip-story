// src/components/auth/QrCode.tsx
//
// A QR code as crisp SVG squares, drawn on the server from qr.ts.

import { qrMatrix } from './qr';

const QUIET = 2; // modules of white around the code; the bordered box adds the rest

export function QrCode({ text, size = 100, label }: { text: string; size?: number; label: string }) {
    const m = qrMatrix(text);
    const span = m.length + QUIET * 2;
    let d = '';
    m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`; }));
    return (
        <svg viewBox={`0 0 ${span} ${span}`} width={size} height={size} shapeRendering="crispEdges" role="img" aria-label={label}>
            <rect width={span} height={span} fill="#fff" />
            <path d={d} fill="#11142A" />
        </svg>
    );
}
