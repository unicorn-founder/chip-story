
// app/api/chips/analysis/route.ts
//
// Single reference-chip analyzer for chip registration.
//   1. Normalize the uploaded image once.
//   2. Locate the chip with your Roboflow reference model (returns a mask).
//   3. Sample the REAL rim color from the pixels inside that mask.
//   4. Use Claude only to READ the printed value and NAME the color.
//
// Color (hex/lab) now comes from the photo, in the same domain as your stack
// samples — not from the vision model. Claude is kept for what it's good at:
// reading the denomination and giving a human color label.
//
// Env:
//   ROBOFLOW_API_KEY            (required)
//   ROBOFLOW_REF_MODEL_ID       reference detector model id   (required)
//   ROBOFLOW_REF_MODEL_VERSION  reference detector version    (required)
// Request body may override per-call: { image, modelId?, modelVersion? }

import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { generateText, Output } from "ai";
import { runSegmentation, RoboflowResponse } from "@/app/lib/roboflow";
import { decodeImage, DecodedImage, Point } from "@/app/lib/color";
import {deriveReferenceColorFromGuide, deriveReferenceColorFromPolygon, ReferenceColor} from "@/app/lib/referenceColor";

export const runtime = "nodejs"; // sharp + Buffer need Node, not edge
export const maxDuration = 30;

const MAX_DIM = 1600;

// Claude reads the chip face. value optional (may be unreadable); NO hex here —
// the color comes from pixels.
const labelSchema = z.object({
    value: z.number().int().positive().optional(),
    colorName: z.string().min(1),
});

function extractImagePayload(image: string): { mediaType: string; base64: string } {
    if (typeof image !== "string" || !image.trim()) {
        throw new Error("Missing image payload");
    }
    const trimmed = image.trim();
    const dataUrlMatch = trimmed.match(
        /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/
    );
    if (dataUrlMatch) {
        return { mediaType: dataUrlMatch[1], base64: dataUrlMatch[2].replace(/\s/g, "") };
    }
    const rawBase64 = trimmed.replace(/\s/g, "");
    if (!/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
        throw new Error("Invalid base64 image payload");
    }
    return { mediaType: "image/jpeg", base64: rawBase64 };
}

// Ask Claude only for the denomination + human color name.
async function readLabel(
    base64: string
): Promise<{ value?: number; colorName: string } | null> {
    try {
        const { output } = await generateText({
            model: "anthropic/claude-sonnet-4.6",
            messages: [
                {
                    role: "user",
                    content: [
                        { type: "image", image: base64, mediaType: "image/jpeg" },
                        {
                            type: "text",
                            text: `
This image shows a single poker chip. Return:
- "value": the printed denomination as an integer (omit it if not clearly readable).
- "colorName": a simple English name for the chip's dominant edge/rim color
  (e.g. Red, Orange, Pink, Gold, Yellow, Green, Blue, Purple, Black, White, Gray).
Do NOT return a hex color. Be conservative: if the value is blurred or cropped, omit it.
              `.trim(),
                        },
                    ],
                },
            ],
            output: Output.object({ schema: labelSchema }),
        });
        return output;
    } catch (e) {
        console.error("[chips/analysis] label read failed", e);
        return null;
    }
}

// Choose the chip the user is registering: the detection nearest the image
// center (the guide centers the subject), breaking ties by larger area.
function pickSubject(
    seg: RoboflowResponse,
    img: DecodedImage
): { polygon: Point[] } | null {
    if (!seg.predictions.length) return null;
    const sx = seg.image.width ? img.width / seg.image.width : 1;
    const sy = seg.image.height ? img.height / seg.image.height : 1;
    const cx0 = img.width / 2, cy0 = img.height / 2;

    const ranked = seg.predictions
        .map((p) => {
            const cx = p.x * sx, cy = p.y * sy;
            return {
                p,
                dist: Math.hypot(cx - cx0, cy - cy0),
                area: p.width * sx * (p.height * sy),
            };
        })
        .sort((a, b) => a.dist - b.dist || b.area - a.area);

    const best = ranked[0].p;
    const polygon = best.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy }));
    return { polygon };
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const { image, modelId, modelVersion } = body ?? {};
        if (!image || typeof image !== "string") {
            return NextResponse.json(
                { error: "Missing or invalid image field" },
                { status: 400 }
            );
        }

        const { base64 } = extractImagePayload(image);

        // Normalize ONCE; the same bytes go to Roboflow and the pixel decode so the
        // mask coordinates line up.
        const normalized = await sharp(Buffer.from(base64, "base64"))
            .rotate()
            .resize({ width: MAX_DIM, height: MAX_DIM, fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 90 })
            .toBuffer();
        const normalizedB64 = normalized.toString("base64");

        const refModelId = modelId ?? process.env.ROBOFLOW_REF_MODEL_ID;
        const refVersion = modelVersion ?? process.env.ROBOFLOW_REF_MODEL_VERSION;

        // Detection + pixel decode + label read, concurrently.
        const [seg, img, label] = await Promise.all([
            runSegmentation(normalizedB64, { modelId: refModelId, version: refVersion }).catch(
                (e) => {
                    console.error("[chips/analysis] segmentation failed", e);
                    return null;
                }
            ),
            decodeImage(normalized),
            readLabel(normalizedB64),
        ]);

        // Color from pixels: prefer the detected mask; fall back to the centered
        // guide circle if the detector returned nothing.
        let color: ReferenceColor | null = null;
        let source: "polygon" | "guide" = "polygon";
        const subject = seg ? pickSubject(seg, img) : null;
        if (subject) {
            color = deriveReferenceColorFromPolygon(img, subject.polygon);
        }
        if (!color) {
            source = "guide";
            color = await deriveReferenceColorFromGuide(normalized);
        }

        if (!color) {
            return NextResponse.json(
                { error: "Could not locate a chip in the image", chip: null, chips: [], total: 0 },
                { status: 200 }
            );
        }

        const chip = {
            value: label?.value ?? null,
            color: color.hex, // pixel-derived rim color
            colorName: label?.colorName ?? null, // human label from Claude
            lab: color.lab,
        };

        // Backward-compatible shape: chips[] + total. One reference chip => count 1.
        const chips =
            chip.value != null
                ? [{ value: chip.value, color: chip.color, colorName: chip.colorName ?? "", count: 1 }]
                : [];
        const total = chip.value ?? 0;

        return NextResponse.json({
            chip,
            chips,
            total,
            meta: { colorSource: source, ...color.debug },
        });
    } catch (error: any) {
        console.error("[chips/analysis]", error);
        return NextResponse.json(
            { error: error?.message ?? "Internal server error", chip: null, chips: [], total: 0 },
            { status: 200 }
        );
    }
}
