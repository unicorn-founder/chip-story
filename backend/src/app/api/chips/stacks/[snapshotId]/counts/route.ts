// app/api/chips/stacks/[snapshotId]/counts/route.ts
import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { runSegmentation, RoboflowResponse } from "@/app/lib/roboflow";
import { decodeImage, sampleColorInPolygon, DecodedImage } from "@/app/lib/color";
import {
  classifyChips,
  resolveEventChipColors,
  DetectedChip,
  EventChip,
} from "@/app/lib/match";
import { getSupabaseAdmin } from "@/app/lib/supabase";
import { STACK_COUNT_MODEL_ID, STACK_COUNT_VERSION } from "@/app/lib/count-pipeline";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_DIM = 1600;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

function assertAllowedUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Invalid photo_url.");
  }
  if (url.protocol !== "https:") {
    throw new Error("photo_url must use https.");
  }
  const projectUrl =
      process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const allowedHost = projectUrl ? new URL(projectUrl).host : null;
  if (allowedHost) {
    if (url.host !== allowedHost) throw new Error("photo_url host not allowed.");
  } else if (!url.host.endsWith(".supabase.co")) {
    throw new Error("photo_url host not allowed.");
  }
  if (!url.pathname.startsWith("/storage/v1/object/")) {
    throw new Error("photo_url must point to a Supabase Storage object.");
  }
  return url;
}

async function fetchImage(url: URL): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Failed to fetch photo (${res.status}).`);
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.startsWith("image/")) {
      throw new Error(`photo_url did not return an image (${contentType || "unknown"}).`);
    }
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_SOURCE_BYTES) throw new Error("Photo exceeds maximum size.");
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > MAX_SOURCE_BYTES) throw new Error("Photo exceeds maximum size.");
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

// Next.js 15: params is a Promise. (On Next 14 use `{ params }: { params: { snapshotId: string } }`.)
export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ snapshotId: string }> }
) {
  try {
    const { snapshotId } = await params;
    // ?rederive=1 forces every reference color to be re-derived from its photo
    // (use it to migrate events whose references still hold idealized colors).
    // Default: only references lacking a color are derived, then cached.
    const rederive = ["1", "true"].includes(
        (new URL(req.url).searchParams.get("rederive") ?? "").toLowerCase()
    );

    const supabase = getSupabaseAdmin();

    // 1. Load the snapshot.
    const { data: snapshot, error: snapErr } = await supabase
        .from("stack_snapshots")
        .select("id, event_id, photo_url")
        .eq("id", snapshotId)
        .single();

    if (snapErr || !snapshot) {
      return NextResponse.json({ error: "Snapshot not found." }, { status: 404 });
    }
    if (!snapshot.photo_url) {
      return NextResponse.json({ error: "Snapshot has no photo_url." }, { status: 400 });
    }

    // 2. Load the event's reference chips (incl. photo_url so we can derive color).
    const { data: eventChips, error: chipsErr } = await supabase
        .from("event_chips")
        .select("id, value, color, color_name, photo_url")
        .eq("event_id", snapshot.event_id);

    if (chipsErr) {
      return NextResponse.json({ error: chipsErr.message }, { status: 500 });
    }
    if (!eventChips || eventChips.length === 0) {
      return NextResponse.json(
          { error: "No event_chips defined for this event." },
          { status: 400 }
      );
    }

    // 2b. Resolve reference colors from their photos via the REFERENCE model.
    // Kicked off now so it runs concurrently with the snapshot's own inference.
    // onlyMissing (default) => no-op once colors are cached; rederive forces it.
    const refsPromise = resolveEventChipColors(eventChips as EventChip[], {
      modelId: "chip-references",
      version: "2",
      onlyMissing: true,
    });

    // 3. Fetch + normalize the snapshot photo.
    const url = assertAllowedUrl(snapshot.photo_url);
    const original = await fetchImage(url);
    const normalized = await sharp(original)
        .rotate()
        .resize({ width: MAX_DIM, height: MAX_DIM, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 90 })
        .toBuffer();
    const normalizedB64 = normalized.toString("base64");

    // 4. Stack inference + pixel decode (concurrent, same bytes).
    const [seg, img]: [RoboflowResponse, DecodedImage] = await Promise.all([
      runSegmentation(normalizedB64, {
        // Was pinned inline to v18 and had fallen years behind the live
        // pipeline. Imported now so it cannot drift again.
        modelId: STACK_COUNT_MODEL_ID,
        version: STACK_COUNT_VERSION,
        confidence: 0.75,
        overlap: 0.8
      }),
      decodeImage(normalized),
    ]);

    // 5. Sample color per detection.
    const sx = seg.image.width ? img.width / seg.image.width : 1;
    const sy = seg.image.height ? img.height / seg.image.height : 1;
    const needsScale = Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6;

    const detected: DetectedChip[] = seg.predictions.map((p, i) => {
      const polygon = needsScale
          ? p.points.map((pt) => ({ x: pt.x * sx, y: pt.y * sy }))
          : p.points;
      return {
        id: p.detection_id ?? String(i),
        class: p.class,
        confidence: p.confidence,
        center: { x: p.x * sx, y: p.y * sy },
        bbox: { width: p.width * sx, height: p.height * sy },
        color: sampleColorInPolygon(img, polygon),
      };
    });

    // 5b. Await the resolved reference colors, then cache any that changed.
    const resolvedChips = await refsPromise;
    const changed = resolvedChips.filter(
        (c, idx) => c.color && c.color !== eventChips[idx].color
    );
    if (changed.length > 0) {
      // Best-effort persist; never fail the count because a cache write failed.
      await Promise.all(
          changed.map((c) =>
              supabase.from("event_chips").update({ color: c.color }).eq("id", c.id)
          )
      ).catch((e) => console.error("[counts] caching derived colors failed", e));
    }

    // 6. Classify against the (photo-derived) reference chips.
    const { chips, summary } = classifyChips(
        detected,
        resolvedChips
        // , { sampleSource: "mean", maxScore: 25 } // tune here
    );

    // 7. Respond — full per-chip metadata preserved, plus match + summary.
    return NextResponse.json({
      snapshotId,
      eventId: snapshot.event_id,
      count: chips.length,
      image: { width: img.width, height: img.height },
      references: resolvedChips.map((c) => ({
        id: c.id,
        value: c.value,
        colorName: c.color_name,
        color: c.color,
      })),
      summary,
      chips,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
