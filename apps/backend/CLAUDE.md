@AGENTS.md

# backend

The pipeline, the public API, and the internal tooling. See the repo root
`CLAUDE.md` for how the five projects fit together and which of the two Supabase
projects you are talking to.

Before touching counting or denominations, read **`../../docs/pipeline.md`** — it
records the current measured accuracy, why each tuned constant holds its value,
and which hypotheses have already been tested and killed. Several plausible
theories about the failure modes are wrong, and re-deriving that is expensive.

- `../../docs/pipeline.md` — the CV pipeline: architecture, constants, measured state
- `../../docs/value-errors.md` — the catastrophic totals: why ~1 photo in 8 comes back
  wildly wrong, and why it is a denomination problem rather than a counting one
- `../../docs/eval.md` — the eval harness: labelling, sweeps, reading the numbers
- `../../docs/api-portal.md` — public API, key auth, metering, quotas

Never change a tuned constant without an eval run. `npm run eval` scores the
labelled set; `npm run eval:sweep` sweeps the segmentation threshold.

## The MP4 export

`/api/reel/render` renders the web editor's exports to MP4 (`src/app/lib/reel-export.ts`):
ffmpeg decodes the clip, the web app's own renderer draws every frame on a Skia
canvas (`@napi-rs/canvas`), ffmpeg (`@ffmpeg-installer/ffmpeg`) encodes and mixes
the sound, and the file goes to `reel-exports`. The renderer in
`src/app/lib/reel-render/` is a **generated copy** of `apps/web/src/lib/reel/`:
edit the web files, then run `npm run sync:renderer` here (`npm run check:renderer`
fails if the copy is stale). The native binaries and fonts reach the function only
through `outputFileTracingIncludes` in `next.config.ts`.
