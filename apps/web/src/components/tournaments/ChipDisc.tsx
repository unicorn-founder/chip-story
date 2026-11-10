// src/components/tournaments/ChipDisc.tsx
//
// A poker chip seen from above, in its colour (Figma 254:4646 → Chips in
// play): a disc with edge spots and an inner ring. Light chips get dark marks
// so a white chip still reads on a white card. Server-safe.

import { chipHex, isLight } from './lib';

export function ChipDisc({ color, colorName, size = 34, title }: { color?: string | null; colorName?: string | null; size?: number; title?: string }) {
    const fill = chipHex(color, colorName);
    const light = isLight(fill);
    const mark = light ? 'rgba(17, 20, 42, 0.22)' : 'rgba(255, 255, 255, 0.92)';
    return (
        <svg viewBox="0 0 40 40" width={size} height={size} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} style={{ flex: 'none' }}>
            <circle cx={20} cy={20} r={19} fill={fill} stroke={light ? 'rgba(17, 20, 42, 0.14)' : 'rgba(0, 0, 0, 0.12)'} strokeWidth={1} />
            {Array.from({ length: 8 }, (_, i) => (
                <rect key={i} x={17.5} y={1.5} width={5} height={6} rx={1.2} fill={mark} transform={`rotate(${i * 45} 20 20)`} />
            ))}
            <circle cx={20} cy={20} r={11.5} fill="none" stroke={mark} strokeWidth={1.4} strokeDasharray="2.2 2.6" />
            <circle cx={20} cy={20} r={8.5} fill={fill} />
        </svg>
    );
}
