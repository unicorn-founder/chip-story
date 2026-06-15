// app/lib/roboflow.ts
export interface RoboflowPoint {
  x: number;
  y: number;
}

export interface RoboflowPrediction {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
  class: string;
  class_id: number;
  detection_id: string;
  points: RoboflowPoint[];
  mask_format?: "polygon" | "rle";
}

export interface RoboflowResponse {
  image: { width: number; height: number };
  predictions: RoboflowPrediction[];
}

export interface InferenceOptions {
  confidence?: number; // 0–100 scale on the classic serverless endpoint
  overlap?: number; // 0–100 scale (NMS IoU threshold)
}

export async function runSegmentation(
    base64Image: string,
    options: InferenceOptions = {}
): Promise<RoboflowResponse> {
  const model = process.env.ROBOFLOW_MODEL_ID;
  const version = process.env.ROBOFLOW_MODEL_VERSION;
  const apiKey = process.env.ROBOFLOW_API_KEY;

  if (!model || !version || !apiKey) {
    throw new Error(
        "Missing env: ROBOFLOW_MODEL_ID / ROBOFLOW_MODEL_VERSION / ROBOFLOW_API_KEY"
    );
  }

  const confidence =
      options.confidence ?? Number(process.env.ROBOFLOW_CONFIDENCE ?? 80);
  const overlap =
      options.overlap ?? Number(process.env.ROBOFLOW_OVERLAP ?? 80);

  const params = new URLSearchParams({
    api_key: apiKey,
    format: "json",
    confidence: String(confidence),
    overlap: String(overlap),
  });

  const url = `https://serverless.roboflow.com/${model}/${version}?${params.toString()}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: base64Image,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Roboflow inference failed (${res.status}): ${text}`);
  }

  return (await res.json()) as RoboflowResponse;
}