import { generateText, Output } from 'ai';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const chipSchema = z.object({
    value: z.number().int().positive(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    colorName: z.string().min(1),
    count: z.number().int().positive(),
});

function extractImagePayload(image: string): {
    mediaType: string;
    base64: string;
} {
    if (typeof image !== 'string' || !image.trim()) {
        throw new Error('Missing image payload');
    }

    const trimmed = image.trim();

    // Case 1: full data URL
    const dataUrlMatch = trimmed.match(
        /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/
    );

    if (dataUrlMatch) {
        return {
            mediaType: dataUrlMatch[1],
            base64: dataUrlMatch[2].replace(/\s/g, ''),
        };
    }

    // Case 2: raw base64 string
    const rawBase64 = trimmed.replace(/\s/g, '');

    const looksLikeBase64 = /^[A-Za-z0-9+/=]+$/.test(rawBase64);
    if (!looksLikeBase64) {
        throw new Error('Invalid base64 image payload');
    }

    // Default to jpeg if client only sends raw base64
    return {
        mediaType: 'image/jpeg',
        base64: rawBase64,
    };
}

function normalizeHexColor(hex: string): string {
    return hex.toLowerCase();
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { image } = body ?? {};

        if (!image || typeof image !== 'string') {
            return NextResponse.json(
                { error: 'Missing or invalid image field' },
                { status: 400 }
            );
        }

        const { mediaType, base64 } = extractImagePayload(image);

        const { output } = await generateText({
            model: 'anthropic/claude-sonnet-4.6',
            messages: [
                {
                    role: 'user',
                    content: [
                        {
                            type: 'image',
                            image: base64,
                            mediaType,
                        },
                        {
                            type: 'text',
                            text: `
Analyze this image of poker chips.

Return only poker chips for which BOTH of these are clearly identifiable from the image:
1. the printed denomination/value
2. the chip's dominant edge/rim color

Rules:
- Ignore dealer buttons and any non-chip markers.
- Ignore chips whose value is partially hidden, blurred, cropped, or otherwise not readable with confidence.
- Ignore chips whose color cannot be identified confidently.
- Do not infer hidden chips in a stack.
- Count only chips that are actually visible enough to identify.
- Combine chips of the same denomination/color into one entry.
- Use a simple English color name such as Yellow, Red, Black, White, Blue, Green, Purple, Orange, Pink, Gray.
- Use the dominant edge/rim color for the hex value.
- Be conservative. If uncertain, exclude the chip.
- Return entries sorted by value descending.
              `.trim(),
                        },
                    ],
                },
            ],
            output: Output.array({
                element: chipSchema,
            }),
        });

        const grouped = new Map<
            string,
            { value: number; color: string; colorName: string; count: number }
        >();

        for (const chip of output) {
            if (
                !Number.isInteger(chip.value) ||
                chip.value <= 0 ||
                typeof chip.color !== 'string' ||
                typeof chip.colorName !== 'string' ||
                !Number.isInteger(chip.count) ||
                chip.count <= 0
            ) {
                continue;
            }

            const normalized = {
                value: chip.value,
                color: normalizeHexColor(chip.color),
                colorName: chip.colorName.trim(),
                count: chip.count,
            };

            const key = `${normalized.value}|${normalized.color}|${normalized.colorName.toLowerCase()}`;
            const existing = grouped.get(key);

            if (existing) {
                existing.count += normalized.count;
            } else {
                grouped.set(key, normalized);
            }
        }

        const chips = Array.from(grouped.values()).sort((a, b) => b.value - a.value);
        const total = chips.reduce((sum, chip) => sum + chip.value * chip.count, 0);

        return NextResponse.json({ chips, total });
    } catch (error: any) {
        console.error('[chips/analysis]', error);

        return NextResponse.json(
            {
                error: error?.message ?? 'Internal server error',
                chips: [],
                total: 0,
            },
            { status: 200 }
        );
    }
}