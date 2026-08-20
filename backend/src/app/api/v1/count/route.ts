// app/api/v1/count/route.ts
//
// Public, API-key-authenticated chip counting.
//
// Differs from the internal /api/chips/count in two ways that matter:
//   * Denominations arrive INLINE in the request. There is no event to look
//     them up from, and callers shouldn't have to create one to count a photo.
//   * The image is uploaded directly (multipart, or base64 in JSON). We
//     deliberately do NOT fetch a caller-supplied URL — that would turn this
//     endpoint into an SSRF gadget pointed at our own network, and the
//     mitigation (a resolve-then-check-every-redirect-hop private-IP filter) is
//     more machinery than an upload field is worth.
//
// No CORS headers, by design: an API key belongs on a server, never in a
// browser bundle where any visitor can read it.
//
//   POST /api/v1/count
//   Authorization: Bearer cs_live_...
//   Content-Type: multipart/form-data
//     image              (file, required)
//     denominations      (JSON string, required) — [{"value":100,"color_name":"red"}]
//     reference_image_N  (file, optional) — reference photo for denominations[N],
//                        0-based. Lets the label read match on appearance instead
//                        of digits alone; see docs/pipeline.md `referenceMatch`.
//
// or Content-Type: application/json
//     {"image_base64": "...", "denominations": [{"value":100,"image_base64":"..."}]}
//
// A reference photo is attached inline per call, not enrolled — every request
// pays to re-send it. There is no persistent enrollment; a caller with a fixed
// chip set (e.g. a casino) is expected to cache and resend the same bytes.

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateApiRequest, apiError } from '@/app/lib/api-auth';
import {
    runChipCount,
    FramingError,
    MAX_SOURCE_BYTES,
    type PipelineChip,
} from '@/app/lib/count-pipeline';

export const runtime = 'nodejs';
export const maxDuration = 60;

const ENDPOINT = '/v1/count';
const MAX_DENOMINATIONS = 24;
/** Same cap as the main photo — these get downscaled to 640px server-side, so
 *  nothing is gained by allowing a caller to send more than that. */
const MAX_REFERENCE_BYTES = MAX_SOURCE_BYTES;

const denominationSchema = z.object({
    value: z.number().int().positive(),
    /** Human colour name, e.g. "red". Improves accuracy: it lets the pipeline
     *  cross-check OCR against colour and resolve faces it couldn't read. */
    color_name: z.string().trim().min(1).max(40).optional(),
    /** Hex swatch, e.g. "#c0392b". Used only by the Delta-E fallback tier. */
    color: z.string().trim().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
    /** Base64 reference photo of this denomination — a whole-table shot or a
     *  crop of the caller's own chip, used to match the label read by
     *  appearance instead of digits alone. In multipart requests a raw file
     *  part named `reference_image_<index>` is preferred over this field. */
    image_base64: z.string().trim().min(1).optional(),
});

const denominationsSchema = z
    .array(denominationSchema)
    .min(1, 'At least one denomination is required.')
    .max(MAX_DENOMINATIONS, `At most ${MAX_DENOMINATIONS} denominations are supported.`);

type DenominationInput = z.infer<typeof denominationSchema>;

interface ParsedRequest {
    image: Buffer;
    denominations: DenominationInput[];
    /** Reference photo bytes per denomination, aligned by index. `null` where
     *  none was attached. */
    referenceImages: (Buffer | null)[];
    /** Reject photos that aren't a single row of side-by-side stacks. */
    strictFraming: boolean;
}

/** Default ON. A confidently wrong total is a worse failure than a clear
 *  rejection, so callers must opt OUT of the check rather than into it. */
function parseStrictFraming(raw: unknown): boolean {
    if (raw == null || raw === '') return true;
    if (typeof raw === 'boolean') return raw;
    return !['false', '0', 'no', 'off'].includes(String(raw).trim().toLowerCase());
}

class BadRequest extends Error {
    constructor(
        message: string,
        readonly code: 'invalid_request' | 'payload_too_large' | 'unsupported_media_type' = 'invalid_request'
    ) {
        super(message);
    }
}

function parseDenominations(raw: unknown): DenominationInput[] {
    let candidate = raw;
    if (typeof raw === 'string') {
        try {
            candidate = JSON.parse(raw);
        } catch {
            throw new BadRequest('`denominations` must be valid JSON.');
        }
    }
    const parsed = denominationsSchema.safeParse(candidate);
    if (!parsed.success) {
        throw new BadRequest(parsed.error.issues[0]?.message ?? 'Invalid `denominations`.');
    }
    const values = parsed.data.map((d) => d.value);
    if (new Set(values).size !== values.length) {
        throw new BadRequest('`denominations` contains duplicate values.');
    }
    return parsed.data;
}

function decodeReferenceBase64(raw: string, index: number): Buffer {
    const cleaned = raw.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
    const buf = Buffer.from(cleaned, 'base64');
    if (buf.byteLength === 0) {
        throw new BadRequest(`denominations[${index}].image_base64 did not decode to any bytes.`);
    }
    if (buf.byteLength > MAX_REFERENCE_BYTES) {
        throw new BadRequest(
            `denominations[${index}].image_base64 exceeds the ${Math.floor(MAX_REFERENCE_BYTES / 1024 / 1024)}MB limit.`,
            'payload_too_large'
        );
    }
    return buf;
}

/** One reference image per denomination, in order. A multipart file part
 *  named `reference_image_<index>` wins over an inline `image_base64` on the
 *  same denomination — the file part is the cheaper way to send bytes, so a
 *  caller using both is assumed to want the file. */
async function collectReferenceImages(
    denominations: DenominationInput[],
    form?: FormData
): Promise<(Buffer | null)[]> {
    return Promise.all(
        denominations.map(async (d, i) => {
            const filePart = form?.get(`reference_image_${i}`);
            if (filePart instanceof File && filePart.size > 0) {
                if (filePart.size > MAX_REFERENCE_BYTES) {
                    throw new BadRequest(
                        `reference_image_${i} exceeds the ${Math.floor(MAX_REFERENCE_BYTES / 1024 / 1024)}MB limit.`,
                        'payload_too_large'
                    );
                }
                return Buffer.from(await filePart.arrayBuffer());
            }
            return d.image_base64 ? decodeReferenceBase64(d.image_base64, i) : null;
        })
    );
}

async function parseRequest(req: NextRequest): Promise<ParsedRequest> {
    const contentType = req.headers.get('content-type') ?? '';

    if (contentType.includes('multipart/form-data')) {
        const form = await req.formData();
        const file = form.get('image');
        if (!(file instanceof File)) {
            throw new BadRequest('`image` file part is required.');
        }
        if (file.size > MAX_SOURCE_BYTES) {
            throw new BadRequest(
                `Image exceeds the ${Math.floor(MAX_SOURCE_BYTES / 1024 / 1024)}MB limit.`,
                'payload_too_large'
            );
        }
        const image = Buffer.from(await file.arrayBuffer());
        if (image.byteLength === 0) throw new BadRequest('`image` is empty.');
        const denominations = parseDenominations(form.get('denominations'));
        return {
            image,
            denominations,
            referenceImages: await collectReferenceImages(denominations, form),
            strictFraming: parseStrictFraming(form.get('strict_framing')),
        };
    }

    if (contentType.includes('application/json')) {
        let body: unknown;
        try {
            body = await req.json();
        } catch {
            throw new BadRequest('Request body is not valid JSON.');
        }
        const obj = (body ?? {}) as Record<string, unknown>;
        const b64 = obj.image_base64;
        if (typeof b64 !== 'string' || b64.length === 0) {
            throw new BadRequest('`image_base64` is required when sending JSON.');
        }
        // Strip a data: URL prefix if one was pasted in.
        const cleaned = b64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
        const image = Buffer.from(cleaned, 'base64');
        if (image.byteLength === 0) throw new BadRequest('`image_base64` did not decode to any bytes.');
        if (image.byteLength > MAX_SOURCE_BYTES) {
            throw new BadRequest(
                `Image exceeds the ${Math.floor(MAX_SOURCE_BYTES / 1024 / 1024)}MB limit.`,
                'payload_too_large'
            );
        }
        const denominations = parseDenominations(obj.denominations);
        return {
            image,
            denominations,
            referenceImages: await collectReferenceImages(denominations),
            strictFraming: parseStrictFraming(obj.strict_framing),
        };
    }

    throw new BadRequest(
        'Content-Type must be multipart/form-data or application/json.',
        'unsupported_media_type'
    );
}

/** Give the pipeline the `event_chips`-shaped rows it expects. The ids are
 *  synthetic and stable within one request; nothing is persisted. */
function toPipelineChips(denominations: DenominationInput[], referenceImages: (Buffer | null)[]): PipelineChip[] {
    return denominations.map((d, i) => ({
        id: `denom_${i}`,
        value: d.value,
        color: d.color ? (d.color.startsWith('#') ? d.color : `#${d.color}`) : null,
        color_name: d.color_name ?? null,
        photo_b64: referenceImages[i]?.toString('base64') ?? null,
    }));
}

export async function POST(req: NextRequest) {
    // Parse before gating so a malformed request doesn't burn quota. The
    // trade-off is that unauthenticated callers can make us parse a body —
    // bounded by MAX_SOURCE_BYTES, so it stays cheap.
    let parsed: ParsedRequest;
    try {
        parsed = await parseRequest(req);
    } catch (e) {
        if (e instanceof BadRequest) return apiError(e.code, e.message);
        return apiError('invalid_request', 'Could not read the request body.');
    }

    const gate = await authenticateApiRequest(req, { endpoint: ENDPOINT, units: 1 });
    if (!gate.ok) return gate.response;

    try {
        const result = await runChipCount(
            parsed.image,
            toPipelineChips(parsed.denominations, parsed.referenceImages),
            {
                framingCheck: parsed.strictFraming ? 'strict' : 'none',
                // Only pay for the extra label-read cost when the caller
                // actually attached a reference photo — see MAX_REFERENCE_BYTES
                // and `referenceMatch` on runChipCount.
                referenceMatch: parsed.referenceImages.some((b) => b !== null),
            }
        );

        return gate.finish(
            NextResponse.json({
                object: 'chip_count',
                total: result.total,
                chip_count: result.count,
                stack_count: result.stackCount,
                image: result.image,
                denominations: result.denominations.map((d) => ({
                    value: d.value,
                    count: d.count,
                    subtotal: d.value * d.count,
                    color: d.color,
                    needs_review: d.needsReview,
                })),
                stacks: result.stacks.map((s) => ({
                    id: s.stackId,
                    value: s.value,
                    count: s.count,
                    subtotal: s.subtotal,
                    color_name: s.colorName,
                    // How the denomination was determined: 'ocr' is the printed
                    // face read directly; the others are fallbacks and always
                    // carry needs_review.
                    resolved_by: s.source,
                    needs_review: s.needsReview,
                })),
                unmatched_chips: result.summary.unmatched,
                // Set only when the OCR tier failed outright — a gateway or
                // provider error, not a chip face that was hard to read. Those
                // stacks were valued by colour matching, which is a fallback and
                // materially less accurate. Without this the response looks
                // entirely normal while the primary path is down.
                ...(result.ocr.failed > 0
                    ? {
                          degraded: {
                              reason: 'ocr_unavailable',
                              stacks_affected: result.ocr.failed,
                              stacks_total: result.ocr.attempted,
                              detail: 'Denominations for the affected stacks were resolved by colour matching. Treat them as unverified.',
                          },
                      }
                    : {}),
                usage: {
                    units: 1,
                    quota_limit: gate.ctx.quotaLimit,
                    quota_remaining: Math.max(0, gate.ctx.quotaLimit - gate.ctx.quotaUsed),
                },
            })
        );
    } catch (err) {
        // The caller's photo is the problem, not our service. 422 keeps it out
        // of the 5xx bucket, and gate.fail only refunds on 5xx — which is right:
        // we ran the framing model, and a clear rejection is the product working.
        if (err instanceof FramingError) {
            return gate.fail(422, 'invalid_framing', err.message);
        }

        const message = err instanceof Error ? err.message : 'Unknown error';
        console.error('[v1/count] pipeline failed', err);
        // 5xx: gate.fail refunds the reserved unit — we took the request and
        // failed to serve it, so it isn't billable.
        return gate.fail(
            502,
            'upstream_error',
            `Chip counting failed: ${message}`
        );
    }
}

export async function GET() {
    return apiError('invalid_request', 'Use POST for this endpoint.');
}
