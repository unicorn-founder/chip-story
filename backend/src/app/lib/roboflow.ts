// app/lib/roboflow.ts
// Thin client for the Roboflow serverless instance-segmentation API.
//
// Model + version can now be passed per-call (so the same client serves both
// your stack-edge model and your single-chip reference model), and fall back to
// env when omitted. Backward compatible: runSegmentation(base64) still works.

export interface RoboflowPoint {
  x: number;
  y: number;
}

export interface RoboflowPrediction {
  x: number; // bbox center x (in submitted-image pixel space)
  y: number; // bbox center y
  width: number;
  height: number;
  confidence: number;
  class: string;
  class_id: number;
  detection_id: string;
  points: RoboflowPoint[]; // polygon outline of the mask
  mask_format?: "polygon" | "rle";
}

export interface RoboflowResponse {
  image: { width: number; height: number };
  predictions: RoboflowPrediction[];
}

export interface SegmentationOptions {
  /** Roboflow model id, e.g. "poker-chip-refs". Defaults to ROBOFLOW_MODEL_ID. */
  modelId?: string;
  /** Model version, e.g. "3". Defaults to ROBOFLOW_MODEL_VERSION. */
  version?: string;
  /** API key. Defaults to ROBOFLOW_API_KEY. */
  apiKey?: string;
  /** Min confidence, 0–100 (Roboflow's scale). Omitted => model default. */
  confidence?: number;
  /** Max overlap for NMS, 0–100. Omitted => model default. */
  overlap?: number;
}

/**
 * Runs a segmentation model against a base64-encoded image (no data: prefix).
 * Coordinates in the response are in the pixel space of the image you submit,
 * with the interpreted dimensions reported in `response.image`.
 */
export async function runSegmentation(
  base64Image: string,
  opts: SegmentationOptions = {}
): Promise<RoboflowResponse> {
  const model = opts.modelId ?? process.env.ROBOFLOW_MODEL_ID;
  const version = opts.version ?? process.env.ROBOFLOW_MODEL_VERSION;
  const apiKey = opts.apiKey ?? process.env.ROBOFLOW_API_KEY;

  if (!model || !version || !apiKey) {
    throw new Error(
      "Missing Roboflow config: pass { modelId, version } or set " +
        "ROBOFLOW_MODEL_ID / ROBOFLOW_MODEL_VERSION / ROBOFLOW_API_KEY"
    );
  }

  const params = new URLSearchParams({ api_key: apiKey, format: "json" });
  if (opts.confidence != null) params.set("confidence", String(opts.confidence));
  if (opts.overlap != null) params.set("overlap", String(opts.overlap));

  const url = `https://serverless.roboflow.com/${model}/${version}?${params.toString()}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: base64Image, // raw base64 string, NOT a data URL
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Roboflow inference failed (${res.status}): ${text}`);
  }

  return (await res.json()) as RoboflowResponse;
}
