const { createClient } = require("@supabase/supabase-js");
const axios = require("axios");
const fs = require("fs");
const path = require("path");

// ─── Config ───────────────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ROBOFLOW_API_KEY = process.env.ROBOFLOW_API_KEY;
const ROBOFLOW_DATASET = process.env.ROBOFLOW_DATASET;
const ROBOFLOW_BATCH = process.env.ROBOFLOW_BATCH || "beta-upload";

const OUTPUT_DIR = "./framing-stacks";
const METADATA_FILE = "./framing-stacks-metadata.json";

// ─── Init ─────────────────────────────────────────────────────────────────────
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// ─── Step 1: Fetch snapshots from Supabase ────────────────────────────────────
async function fetchSnapshots() {
    console.log("Fetching stack snapshots from Supabase...");

    const allSnapshots = [];
    let from = 0;
    const batchSize = 1000;

    while (true) {
        const { data, error } = await supabase
            .from("stack_snapshots")
            .select("*")
            .not("photo_url", "is", null)
            .neq("photo_url", "")
            .gt("total_value", 0)
            .neq("user_id", "1b912483-999b-496c-8a88-b22a7352cb66")
            .neq("user_id", "d047e978-9803-4eee-a665-a62089cf3669");

        if (error) {
            throw new Error(`Supabase query failed: ${error.message}`);
        }

        if (!data || data.length === 0) break;

        allSnapshots.push(...data);
        console.log(`  Fetched ${allSnapshots.length} snapshots so far...`);

        if (data.length < batchSize) break;
        from += batchSize;
    }

    console.log(`Total snapshots with photos: ${allSnapshots.length}`);
    return allSnapshots;
}

// ─── Step 2: Download images ──────────────────────────────────────────────────
async function downloadImage(snapshot) {
    if (!snapshot.photo_url) return null;

    const filename = `${snapshot.id}.jpg`;
    const filepath = path.join(OUTPUT_DIR, filename);

    if (fs.existsSync(filepath)) {
        return filepath;
    }

    try {
        let downloadUrl;

        if (snapshot.photo_url.startsWith("http")) {
            downloadUrl = snapshot.photo_url;
        } else {
            const { data } = supabase.storage
                .from("chip-photos") // adjust bucket name if different
                .getPublicUrl(snapshot.photo_url);
            downloadUrl = data.publicUrl;
        }

        const response = await axios.get(downloadUrl, {
            responseType: "arraybuffer",
            timeout: 30000,
        });

        fs.writeFileSync(filepath, response.data);
        return filepath;
    } catch (e) {
        console.error(`  Failed to download ${snapshot.id}: ${e.message}`);
        return null;
    }
}

// ─── Step 3: Upload to Roboflow ───────────────────────────────────────────────
async function uploadStacksToRoboflow(filepath, filename, tags) {
    try {
        const image = fs.readFileSync(filepath, { encoding: "base64" });

        const params = {
            api_key: ROBOFLOW_API_KEY,
            name: filename,
            split: "train",
        };

        tags.forEach((tag, i) => {
            params[`tag${i > 0 ? i : ""}`] = tag;
        });

        const response = await axios({
            method: "POST",
            url: `https://api.roboflow.com/dataset/${ROBOFLOW_DATASET}/upload`,
            params,
            data: image,
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
            },
        });

        return response.data?.success === true;
    } catch (e) {
        console.error(`  Failed to upload ${filename}: ${e.message}`);
        return false;
    }
}

// ─── Main ─────────────────────────────────────────────────────────────────────
async function main() {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
        console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_KEY");
        process.exit(1);
    }
    if (!ROBOFLOW_API_KEY || !ROBOFLOW_DATASET) {
        console.error("Missing ROBOFLOW_API_KEY or ROBOFLOW_DATASET");
        process.exit(1);
    }

    if (!fs.existsSync(OUTPUT_DIR)) {
        fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    }

    let existingMetadata = [];
    if (fs.existsSync(METADATA_FILE)) {
        existingMetadata = JSON.parse(fs.readFileSync(METADATA_FILE, "utf-8"));
    }
    const processedIds = new Set(existingMetadata.map((m) => m.id));

    const snapshots = await fetchSnapshots();
    const newSnapshots = snapshots.filter((s) => !processedIds.has(s.id));
    console.log(`New snapshots to process: ${newSnapshots.length}`);

    if (newSnapshots.length === 0) {
        console.log("Nothing new to process. Done.");
        return;
    }

    const metadata = [...existingMetadata];
    let uploaded = 0;
    let failed = 0;

    for (let i = 0; i < newSnapshots.length; i++) {
        const snapshot = newSnapshots[i];
        const progress = `[${i + 1}/${newSnapshots.length}]`;

        console.log(`${progress} Downloading ${snapshot.id}...`);
        const filepath = await downloadImage(snapshot);

        if (!filepath) {
            failed++;
            continue;
        }

        const filename = `${snapshot.id}.jpg`;
        const tags = [
            `event:${snapshot.event_id}`,
            `total:${snapshot.total_value}`,
        ];

        console.log(`${progress} Uploading to Roboflow...`);
        const success = await uploadStacksToRoboflow(filepath, filename, tags);

        metadata.push({
            id: snapshot.id,
            filename,
            total_value: snapshot.total_value,
            event_id: snapshot.event_id,
            created_at: snapshot.created_at,
            roboflow_uploaded: success,
        });

        if (success) {
            uploaded++;
            console.log(`${progress} ✓ Uploaded`);
        } else {
            failed++;
            console.log(`${progress} ✗ Failed`);
        }

        fs.writeFileSync(METADATA_FILE, JSON.stringify(metadata, null, 2));

        await new Promise((r) => setTimeout(r, 200));
    }

    console.log("\n--- Summary ---");
    console.log(`Total processed: ${newSnapshots.length}`);
    console.log(`Uploaded: ${uploaded}`);
    console.log(`Failed: ${failed}`);
    console.log(`Metadata saved to: ${METADATA_FILE}`);
    console.log(`Images saved to: ${OUTPUT_DIR}/`);
}

main().catch(console.error);