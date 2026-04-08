import { generateText } from 'ai';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { image } = body;

        if (!image || typeof image !== 'string') {
            return NextResponse.json(
                { error: 'Missing or invalid image field' },
                { status: 400 }
            );
        }

        const base64 = image.replace(/^data:image\/\w+;base64,/, '');

        const { text } = await generateText({
            model: 'anthropic/claude-sonnet-4.6',
            messages: [
                {
                    role: 'user',
                    content: [
                        {
                            type: 'image',
                            image: base64,
                            mediaType: 'image/jpeg',
                        },
                        {
                            type: 'text',
                            text: `Analyze this image of poker chips. Identify every distinct chip denomination visible — including stacked chips of the same type (count them if possible).

Respond ONLY with a valid JSON array — no markdown, no explanation, no extra text.

Each element:
{
  "value": <numeric denomination printed on the chip, e.g. 5000, or null if unreadable>,
  "color": <dominant hex color of the chip edge/rim, e.g. "#fbbf24", or null if unclear>,
  "colorName": <simple English color name, e.g. "Yellow", or null if unclear>,
  "count": <number of chips of this denomination visible in the image, best estimate>
}

Return one entry per denomination, not per physical chip. Sort by value descending.`,
                        },
                    ],
                },
            ],
        });

        const clean = text.replace(/```json|```/g, '').trim();

        let parsed: unknown;
        try {
            parsed = JSON.parse(clean);
        } catch {
            return NextResponse.json({ chips: [], total: null });
        }

        if (!Array.isArray(parsed)) {
            return NextResponse.json({ chips: [], total: null });
        }

        const chips = parsed.map((chip: any) => ({
            value: typeof chip.value === 'number' ? chip.value : null,
            color: typeof chip.color === 'string' ? chip.color : null,
            colorName: typeof chip.colorName === 'string' ? chip.colorName : null,
            count: typeof chip.count === 'number' && chip.count > 0 ? chip.count : 1,
        }));

        const total = chips.every((c) => c.value !== null)
            ? chips.reduce((sum, c) => sum + c.value! * c.count, 0)
            : null;

        return NextResponse.json({ chips, total });

    } catch (error: any) {
        console.error('[chips/analysis]', error);
        return NextResponse.json(
            { error: 'Internal server error' },
            { status: 500 }
        );
    }
}