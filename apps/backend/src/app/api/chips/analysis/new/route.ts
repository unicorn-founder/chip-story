// app/api/chips/analysis/new/route.ts
//
// Single reference-chip analyzer for chip registration.
//   1. Read the image from multipart form-data (preferred) or JSON base64 (legacy).
//   2. Normalize the uploaded image once.
//   3. Locate the chip with the Roboflow reference model (returns a mask).
//   4. Enforce ONE chip per photo — reject multi-chip / stack shots.
//   5. Sample the REAL rim color from the pixels inside that mask.
//   6. Use Claude only to READ the printed value and NAME the color.
//
// Multipart is the primary path now: base64-in-JSON inflated the body ~33% and
// could be truncated by the request body limit, producing a partial/clipped
// decode. Multipart streams the raw file bytes with no size blow-up.

import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { generateText, Output } from "ai";
import { runSegmentation, RoboflowResponse, RoboflowPrediction } from "@/app/lib/roboflow";
import { decodeImage, DecodedImage, Point } from "@/app/lib/color";
import { deriveReferenceColorFromPolygon, ReferenceColor } from "@/app/lib/referenceColor";

export const runtime = "nodejs"; // sharp + Buffer need Node, not edge
export const maxDuration = 30;

const MAX_DIM = 1600;
const REF_MIN_CONF = 0.45;       // ignore weak detections when counting chips
const REF_MIN_AREA_FRAC = 0.02;  // ignore specks / far background chips (frac of image area)

// Claude reads the chip face. value optional (may be unreadable); NO hex here —
// the color comes from pixels.
const labelSchema = z.object({
    value: z.number().int().positive().optional(),
    colorName: z.string().min(1),
});

// Pull the raw base64 out of a data URL or bare base64 string (legacy JSON path).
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

// Read the image bytes from either multipart form-data ("image" file field) or a
// JSON body ({ image: base64 | dataURL }). Returns a raw input Buffer for sharp.
async function readInputBuffer(req: NextRequest): Promise<Buffer> {
    const contentType = req.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
        const formData = await req.formData();
        const file = formData.get("image");
        if (!file || typeof file === "string") {
            throw new Error("Missing or invalid image file field");
        }
        const arrayBuffer = await (file as File).arrayBuffer();
        const buf = Buffer.from(arrayBuffer);
        if (buf.length === 0) throw new Error("Empty image file");
        return buf;
    }

    // Legacy JSON path.
    const body = await req.json();
    const { image } = body ?? {};
    if (!image || typeof image !== "string") {
        throw new Error("Missing or invalid image field");
    }
    const { base64 } = extractImagePayload(image);
    const buf = Buffer.from(base64, "base64");
    if (buf.length === 0) throw new Error("Empty image payload");
    return buf;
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

// Scale a prediction's mask polygon into decoded-image space.
function scaledPolygon(p: RoboflowPrediction, seg: RoboflowResponse, img: DecodedImage): Point[] {
    const sx = seg.image.width ? img.width / seg.image.width : 1;
    const sy = seg.image.height ? img.height / seg.image.height : 1;
    return p.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy }));
}

export async function POST(req: NextRequest) {
    try {
        // Bytes from multipart (preferred) or legacy JSON base64.
        const inputBuffer = await readInputBuffer(req);

        // Normalize ONCE; the same bytes go to Roboflow and the pixel decode so the
        // mask coordinates line up.
        const normalized = await sharp(inputBuffer)
            .rotate()
            .resize({ width: MAX_DIM, height: MAX_DIM, fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 90 })
            .toBuffer();
        const normalizedB64 = normalized.toString("base64");

        const refModelId = "chip-references";
        const refVersion = "2";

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

        // Count confident, sizeable chips. "Fill the frame" => the real subject is
        // large; a second sizeable detection means a stack / multiple chips in frame.
        const imageArea = seg ? seg.image.width * seg.image.height : 0;
        const confident = seg
            ? seg.predictions.filter(
                (p) =>
                    p.confidence >= REF_MIN_CONF &&
                    (imageArea <= 0 || (p.width * p.height) / imageArea >= REF_MIN_AREA_FRAC)
            )
            : [];

        console.log(JSON.stringify(confident))

        // One-chip-at-a-time gate: reject multi-chip shots outright.
        if (confident.length > 1) {
            console.log("Here")
            return NextResponse.json(
                {
                    status: "multiple",
                    error: "We detected more than one chip. Photograph a single chip at a time.",
                    chip: null,
                    chips: [],
                    total: 0,
                },
                { status: 200 }
            );
        }

        // Color from pixels: the single detected chip's mask only. No guide fallback —
        // if the detector misses, report no chip rather than sampling the felt.
        let color: ReferenceColor | null = null;
        if (confident.length === 1 && seg) {
            color = deriveReferenceColorFromPolygon(img, scaledPolygon(confident[0], seg, img));
        }

        if (!color) {
            return NextResponse.json(
                {
                    status: "none",
                    error: "Could not locate a chip in the image",
                    chip: null,
                    chips: [],
                    total: 0,
                },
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
            status: "ok",
            chip,
            chips,
            total,
            meta: { colorSource: "polygon", ...color.debug },
        });
    } catch (error: any) {
        console.error("[chips/analysis]", error);
        return NextResponse.json(
            { status: "error", error: error?.message ?? "Internal server error", chip: null, chips: [], total: 0 },
            { status: 200 }
        );
    }
}