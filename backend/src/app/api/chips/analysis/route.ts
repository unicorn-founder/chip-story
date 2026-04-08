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

        // @ts-ignore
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
                            text: `This is a poker chip. Respond ONLY with a valid JSON object — no markdown, no explanation, no extra text:
                            {
                              "value": <the numeric denomination printed on the chip, e.g. 5000, or null if unreadable>,
                              "color": <the dominant hex color of the chip, e.g. "#fbbf24", or null if unclear>,
                              "colorName": <a simple English color name, e.g. "Yellow", or null if unclear>
                            }`,
                        },
                    ],
                },
            ],
        });

        const clean = text.replace(/```json|```/g, '').trim();

        let parsed: { value: number | null; color: string | null; colorName: string | null };
        try {
            parsed = JSON.parse(clean);
        } catch {
            return NextResponse.json({ value: null, color: null, colorName: null });
        }

        const result = {
            value: typeof parsed.value === 'number' ? parsed.value : null,
            color: typeof parsed.color === 'string' ? parsed.color : null,
            colorName: typeof parsed.colorName === 'string' ? parsed.colorName : null,
        };

        return NextResponse.json(result);

    } catch (error: any) {
        console.error('[chips/analysis]', error);
        return NextResponse.json(
            { error: 'Internal server error' },
            { status: 500 }
        );
    }
}