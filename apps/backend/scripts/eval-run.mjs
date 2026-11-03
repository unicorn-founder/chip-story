#!/usr/bin/env node
//
// Sweep the eval suite and record the result.
//
//   node scripts/eval-run.mjs --split representative --repeats 3
//
// Plain .mjs on purpose: this is an orchestrator that only speaks HTTP to a
// running server, so it needs no TypeScript toolchain, no path-alias
// resolution, and no dependency on how the app is built. All scoring happens
// server-side in app/lib/eval-scoring.ts, which is what keeps a CLI sweep and a
// sweep started from /eval scoring identically.
//
// Why the CLI at all, when the page can run a suite: a run needs a git sha to
// be worth comparing to last week's, it should survive a closed laptop lid, and
// tuning constants means running this from the same terminal you edit in.

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Read the project's env files, the way the server does.
 *
 * Without this the CLI sees only the shell environment, while REVIEW_SECRET
 * lives in .env.local where Next picks it up — so the server is authenticated
 * and the script is not, for no reason a user could be expected to guess.
 *
 * Quote handling deliberately mirrors dotenv: strip a surrounding pair only
 * when the value both opens and closes with the same quote. An unbalanced
 * leading quote stays part of the value — which is the case in this project's
 * .env.local today, and the server reads it that way too, so matching the
 * behaviour matters more than tidying it.
 *
 * Precedence: real shell environment wins, then .env.local, then .env.
 */
function loadEnvFiles() {
    const loaded = [];
    for (const name of ['.env.local', '.env']) {
        const path = resolve(BACKEND_DIR, name);
        if (!existsSync(path)) continue;
        loaded.push(name);
        for (const line of readFileSync(path, 'utf8').split('\n')) {
            const m = line.match(/^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*?)\s*$/);
            if (!m || line.trimStart().startsWith('#')) continue;
            const [, key, rawValue] = m;
            if (process.env[key] !== undefined) continue;
            let value = rawValue;
            const q = value[0];
            if ((q === '"' || q === "'") && value.length > 1 && value.endsWith(q)) {
                value = value.slice(1, -1);
                if (q === '"') value = value.replace(/\\n/g, '\n');
            }
            process.env[key] = value;
        }
    }
    return loaded;
}

const envFiles = loadEnvFiles();

const argv = process.argv.slice(2);

function flag(name, fallback = null) {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
}
function flags(name) {
    const out = [];
    argv.forEach((a, i) => { if (a === `--${name}` && argv[i + 1]) out.push(argv[i + 1]); });
    return out;
}
const has = (name) => argv.includes(`--${name}`);

if (has('help')) {
    console.log(`
Usage: node scripts/eval-run.mjs [options]

Runs EVERY case by default, labelled or not. Unlabelled results are stored
unscored — judge them in /eval → Label, and the run scores itself on the way out
without re-running inference.

  --base <url>         Server to run against      (default http://localhost:3000)
  --key <secret>       Eval key                   (default $EVAL_KEY / $EVAL_SECRET / $REVIEW_SECRET)
  --labelled-only      Only images that already have ground truth (skips unscoreable inference)
  --split <name>       Narrow the scope. Repeatable: regression | representative | holdout
  --tag <tag>          Only cases carrying this tag
  --case <id>          Repeatable: run specific case ids
  --repeats <n>        Times to run each case     (default 1)
  --concurrency <n>    Cases in flight at once    (default 2)
  --count-mode <mode>  perStack | fullImage | hybrid  (default: the pipeline's own)
  --hybrid-min-count <n>   hybrid: re-scan stacks counting >= n   (default 11)
  --hybrid-max-count <n>   hybrid: ...and <= n                    (default off, uncapped)
  --hybrid-max-conf <n>    hybrid: ...and mean confidence <= n    (default off)
  --seg-confidence <n> Per-chip segmentation threshold (default: the pipeline's own)
  --label <text>       Run label
  --notes <text>       Run notes
  --out <path>         Write the full result JSON here
`);
    process.exit(0);
}

const BASE = (flag('base') ?? process.env.EVAL_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = flag('key') ?? process.env.EVAL_KEY ?? process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
const SPLITS = flags('split');
const CASE_IDS = flags('case');
const TAG = flag('tag');
const REPEATS = Math.max(1, Number(flag('repeats', '1')));
// Modest by default: the pipeline already fans out one segmentation and one
// OCR call per stack, so a handful of images in flight is a lot of concurrent
// inference. Raise it only if the providers are keeping up.
const CONCURRENCY = Math.max(1, Number(flag('concurrency', '2')));

// Pipeline overrides. Omitted from the request when unset, so an unflagged run
// measures whatever the code currently defaults to — the incumbent — rather
// than a value this script decided to pin.
const COUNT_MODE = flag('count-mode');
if (COUNT_MODE && !['perStack', 'fullImage', 'hybrid'].includes(COUNT_MODE)) {
    console.error(`--count-mode must be perStack, fullImage or hybrid (got "${COUNT_MODE}").`);
    process.exit(1);
}
const HYBRID_MIN_COUNT = flag('hybrid-min-count') != null ? Number(flag('hybrid-min-count')) : null;
const HYBRID_MAX_COUNT = flag('hybrid-max-count') != null ? Number(flag('hybrid-max-count')) : null;
const HYBRID_MAX_CONF = flag('hybrid-max-conf') != null ? Number(flag('hybrid-max-conf')) : null;
if ((HYBRID_MIN_COUNT != null || HYBRID_MAX_COUNT != null || HYBRID_MAX_CONF != null) && COUNT_MODE !== 'hybrid') {
    console.error('--hybrid-* only applies with --count-mode hybrid.');
    process.exit(1);
}
const SEG_CONFIDENCE = flag('seg-confidence') != null ? Number(flag('seg-confidence')) : null;
if (SEG_CONFIDENCE != null && !(SEG_CONFIDENCE > 0 && SEG_CONFIDENCE <= 1)) {
    console.error(`--seg-confidence must be in (0, 1] (got "${flag('seg-confidence')}").`);
    process.exit(1);
}
/**
 * autoFit, which pads the frame to 9:16 before framing and counting.
 *
 * Accepts both `--auto-fit` (this script's kebab convention) and `--autoFit`,
 * because the camelCase spelling is what gets typed and until now it was
 * silently discarded: run aae72120 is stored with the note "autoFit off" and had
 * autoFit fully ON for all 258 images. Only an explicit false is sent — an
 * unflagged run must measure the pipeline's own default, not a value this script
 * decided to pin.
 */
const AUTO_FIT_RAW = flag('auto-fit') ?? flag('autoFit');
if (AUTO_FIT_RAW != null && !['true', 'false'].includes(AUTO_FIT_RAW)) {
    console.error(`--auto-fit must be true or false (got "${AUTO_FIT_RAW}").`);
    process.exit(1);
}
const AUTO_FIT = AUTO_FIT_RAW == null ? null : AUTO_FIT_RAW === 'true';

/** Send each denomination's enrolled reference photo with every label read.
 *  Measured only on stacks production already got wrong (54.9% of 51 misreads
 *  fixed); a full run is what shows whether it breaks stacks that work today.
 *  Roughly triples label-read cost, so it is never a default. */
const REFERENCE_MATCH = argv.includes('--reference-match') || argv.includes('--referenceMatch');

/**
 * Anything unrecognised is a hard error, not a shrug.
 *
 * This is the actual lesson of aae72120: 32 minutes and ~$3 produced a run whose
 * stored notes contradicted what it measured, because a typo'd flag was dropped
 * in silence. A mislabelled baseline is worse than no baseline — it gets quoted.
 */
const BOOLEAN_EXTRA = ['reference-match', 'referenceMatch'];
const KNOWN_FLAGS = new Set([
    'base', 'key', 'split', 'case', 'tag', 'repeats', 'concurrency', 'label', 'notes',
    'count-mode', 'hybrid-min-count', 'hybrid-max-count', 'hybrid-max-conf', 'seg-confidence', 'max-dim',
    'auto-fit', 'autoFit', 'out',
]);
BOOLEAN_EXTRA.forEach((f) => KNOWN_FLAGS.add(f));
const BOOLEAN_FLAGS = new Set(['labelled-only', 'labeled-only', 'help', 'dry-run']);
const unknown = argv
    .filter((a) => a.startsWith('--'))
    .map((a) => a.slice(2).split('=')[0])
    .filter((n) => !KNOWN_FLAGS.has(n) && !BOOLEAN_FLAGS.has(n));
if (unknown.length) {
    console.error(`Unknown flag(s): ${unknown.map((u) => `--${u}`).join(', ')}`);
    console.error('Refusing to run — a dropped flag produces a run whose notes lie about it.');
    console.error('See --help for the supported set.');
    process.exit(1);
}

// Every override goes in the run's own label and notes. A stored run whose
// configuration is not written down is unattributable a week later, which is
// the failure this whole flag exists to prevent.
const OVERRIDES = [
    COUNT_MODE ? `countMode=${COUNT_MODE}` : null,
    SEG_CONFIDENCE != null ? `segConfidence=${SEG_CONFIDENCE}` : null,
    HYBRID_MIN_COUNT != null ? `hybridMinCount=${HYBRID_MIN_COUNT}` : null,
    HYBRID_MAX_COUNT != null ? `hybridMaxCount=${HYBRID_MAX_COUNT}` : null,
    HYBRID_MAX_CONF != null ? `hybridMaxConf=${HYBRID_MAX_CONF}` : null,
    AUTO_FIT != null ? `autoFit=${AUTO_FIT}` : null,
    REFERENCE_MATCH ? 'referenceMatch=true' : null,
].filter(Boolean);

if (!KEY) {
    console.error(`No eval key found.

Looked at: --key, then $EVAL_KEY / $EVAL_SECRET / $REVIEW_SECRET in the shell,
then ${envFiles.length ? envFiles.join(' and ') : 'no env file (none found in ' + BACKEND_DIR + ')'}.

Set EVAL_SECRET (or REVIEW_SECRET) in apps/backend/.env.local, or pass --key.
It must match what the server you are hitting has — /api/eval/* accepts
EVAL_SECRET and falls back to REVIEW_SECRET.`);
    process.exit(1);
}

function gitSha() {
    try { return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
    catch { return null; }
}
function gitDirty() {
    try { return execSync('git status --porcelain', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().length > 0; }
    catch { return false; }
}

async function api(path, init = {}) {
    const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { 'x-eval-key': KEY, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
    });
    const text = await res.text();
    let body;
    try { body = text ? JSON.parse(text) : {}; } catch { body = { error: text.slice(0, 300) }; }
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status} on ${path}`);
    return body;
}

const pctf = (r) => (r == null ? '   —  ' : `${(r * 100).toFixed(1)}%`.padStart(6));
const decf = (n, d = 2) => (n == null ? '—' : n.toFixed(d));
const numf = (n) => (n == null ? '—' : n.toLocaleString('en-US'));

/**
 * Chip-level block. Reported before the pass rate because it is the number that
 * describes the pipeline: an image passes only if every stack is exactly right,
 * so per-stack errors compound and the pass rate reads far worse than the thing
 * behaves.
 *
 * Headlines the INDEPENDENTLY labelled subset. Cases whose label was saved
 * unchanged from pipeline output have the pipeline's own count as their
 * counting ground truth, so they cannot record a counting error and quietly
 * lift the average.
 */
function chipBlock(m) {
    const c = m.independent?.chips ?? m.chips;
    if (!c) return '';
    // Branch on `excluded`, not on independent.chips being present: when every
    // label is self-graded there IS no independent subset, and testing for one
    // would drop the warning in the exact run that most needs it.
    const excluded = m.independent?.excluded ?? 0;
    const hasIndependent = !!m.independent?.chips;
    const inflated = excluded > 0 && hasIndependent;
    const allSelfGraded = excluded > 0 && !hasIndependent;
    const lines = [];
    if (allSelfGraded) {
        lines.push(
            '  !! EVERY figure below is self-graded !!',
            `     All ${excluded} labelled images were saved unchanged from pipeline output, so the`,
            '     counting ground truth IS the pipeline\'s own count. Count recall is 100% by',
            '     construction, not by measurement. Correct some labels by hand first.',
            ''
        );
    }
    lines.push(
        `  ─ chip level ─${inflated ? ` over ${m.independent.images} independently labelled images` : ''}`,
        `  End-to-end           ${pctf(c.endToEnd)}   ${numf(c.denomCorrect)} of ${numf(c.expected)} chips counted AND valued right`,
        `  Count recall         ${pctf(c.countRecall)}   ${numf(c.under)} chips missed`,
        `  Count precision      ${pctf(c.countPrecision)}   ${numf(c.over)} chips invented`,
        `  Denomination         ${pctf(c.denomGivenCounted)}   of counted chips, right value`,
        `  Value accounted      ${pctf(c.valueAccuracy)}   of ${numf(c.valueExpected)} on the table`
    );
    const chipImages = m.chipsMacro?.images ?? 0;
    if (chipImages > 0 && chipImages < m.cases.ran) {
        lines.push(
            `  (over ${chipImages} of ${m.cases.ran} scored images — denomination-level labels carry no`,
            '   per-stack attribution and contribute no chips)'
        );
    }
    if (inflated) {
        lines.push(
            `  (all ${m.independent.images + m.independent.excluded} labels would read ${pctf(m.chips.endToEnd)} — ` +
            `${m.independent.excluded} were saved unchanged from pipeline output)`
        );
    }
    const b = m.breakdown ?? {};
    const total = Object.values(b).reduce((a, x) => a + x, 0);
    if (total) {
        lines.push('', '  what broke, per image');
        for (const [k, label] of [
            ['clean', 'nothing'], ['countOnly', 'counting only'], ['both', 'counting + denom'],
            ['denomOnly', 'denomination only'],
            // 'framing' is legacy and no longer assigned; shown only when an
            // older stored run is being re-read.
            ['framing', 'framing only (passes)'],
        ]) {
            lines.push(`    ${label.padEnd(18)} ${String(b[k] ?? 0).padStart(4)}  ${pctf((b[k] ?? 0) / total)}`);
        }
    }
    return lines.join('\n') + '\n';
}

/** Run tasks with a fixed number in flight. */
async function pool(items, limit, worker) {
    const results = new Array(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (true) {
                const i = next++;
                if (i >= items.length) return;
                results[i] = await worker(items[i], i);
            }
        })
    );
    return results;
}

const sha = gitSha();
const dirty = gitDirty();
const autoNotes = [...OVERRIDES, dirty ? 'working tree dirty' : null].filter(Boolean).join(' · ');

console.log(`eval → ${BASE}`);
console.log(`  scope     ${SPLITS.length ? SPLITS.join(', ') : 'ALL cases'}${(has('labelled-only')||has('labeled-only')) ? ' · labelled only' : ''}${TAG ? ` · tag=${TAG}` : ''}`);
console.log(`  repeats   ${REPEATS}   concurrency ${CONCURRENCY}`);
console.log(`  pipeline  ${OVERRIDES.length ? OVERRIDES.join(' · ') : 'defaults (no overrides)'}`);
console.log(`  commit    ${sha ? sha.slice(0, 12) : 'unknown'}${dirty ? ' (working tree dirty)' : ''}`);
if (dirty) console.log('  NOTE: uncommitted changes — this run is not reproducible from the sha alone.');
console.log('');

/** Expected failures should read as guidance, not as a stack trace. */
function bail(message, hint) {
    console.error(`\n${message}${hint ? `\n\n${hint}` : ''}\n`);
    process.exit(1);
}

let run, cases;
try {
    ({ run, cases } = await api('/api/eval/runs', {
        method: 'POST',
        body: JSON.stringify({
            // No --split means every case. Sweeping the whole set is the default
            // because that is the run you label against; narrowing is the exception.
            splits: SPLITS,
            labeledOnly: has('labelled-only') || has('labeled-only'),
            caseIds: CASE_IDS.length ? CASE_IDS : undefined,
            tag: TAG ?? undefined,
            repeats: REPEATS,
            source: 'cli',
            gitSha: sha,
            label:
                flag('label') ??
                [`cli · ${SPLITS.length ? SPLITS.join('+') : 'all'}`, ...OVERRIDES].join(' · '),
            // Manual notes AND the machine record, not one or the other. `??`
            // here meant that passing --notes silently dropped the override list
            // and the working-tree-dirty marker — which is why every run from
            // 2026-08-14 to 08-16 stores a sha that predates the code it ran.
            notes: [flag('notes'), autoNotes].filter(Boolean).join(' · ') || null,
        }),
    }));
} catch (e) {
    const msg = String(e.message ?? e);
    if (msg.includes('No cases match')) {
        const narrowed = SPLITS.length || CASE_IDS.length || TAG;
        bail(
            'No images to run.',
            narrowed
                ? 'Nothing matches that --split / --tag / --case selection. Drop the filters to sweep every image.'
                : `There are no eval cases yet. Import some first:\n\n` +
                  `  ${BASE}/eval  →  Images  →  Import from snapshots\n\n` +
                  `Or from the shell:\n\n` +
                  `  curl -s -X POST "${BASE}/api/eval/cases/import" \\\n` +
                  `    -H "x-eval-key: $EVAL_KEY" -H 'Content-Type: application/json' \\\n` +
                  `    -d '{"limit":50}'`
        );
    }
    if (msg.includes('Unauthorized')) {
        bail('The server rejected the eval key.', `It must match EVAL_SECRET (or REVIEW_SECRET) on ${BASE}.`);
    }
    if (msg.includes('fetch failed') || msg.includes('ECONNREFUSED')) {
        bail(`Could not reach ${BASE}.`, 'Start the server with `npm run dev`, or point elsewhere with --base.');
    }
    bail(msg);
}

console.log(`run ${run.id} — ${cases.length} cases × ${REPEATS}\n`);

// One job per (case, repeat). Flattened rather than nested so the pool keeps
// every slot busy right through the tail of the sweep.
const jobs = [];
for (let r = 0; r < REPEATS; r++) for (const c of cases) jobs.push({ c, r });

let done = 0;
let passed = 0;
let failed = 0;
let errored = 0;
let unlabelled = 0;

await pool(jobs, CONCURRENCY, async ({ c, r }) => {
    const started = Date.now();
    const name = c.label || c.eventName || c.id.slice(0, 8);
    try {
        const res = await fetch(`${BASE}/api/chips/count`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                imageUrl: c.imageUrl,
                eventId: c.eventId,
                debug: true,
                ...(COUNT_MODE ? { countMode: COUNT_MODE } : {}),
                ...(SEG_CONFIDENCE != null ? { segConfidence: SEG_CONFIDENCE } : {}),
                // The route only honours an explicit false (route.ts), so sending
                // `true` would be a no-op that still reads as a pinned setting.
                ...(AUTO_FIT === false ? { autoFit: false } : {}),
                ...(REFERENCE_MATCH ? { referenceMatch: true } : {}),
                ...(HYBRID_MIN_COUNT != null ? { hybridMinCount: HYBRID_MIN_COUNT } : {}),
                ...(HYBRID_MAX_COUNT != null ? { hybridMaxCount: HYBRID_MAX_COUNT } : {}),
                ...(HYBRID_MAX_CONF != null ? { hybridMaxConfidence: HYBRID_MAX_CONF } : {}),
            }),
        });
        const raw = await res.json();
        const durationMs = Date.now() - started;

        if (!res.ok) {
            errored++;
            await api('/api/eval/results', {
                method: 'POST',
                body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: r, error: raw.error ?? `HTTP ${res.status}`, durationMs }),
            });
            console.log(`  ${String(++done).padStart(3)}/${jobs.length}  ERROR  ${name} — ${raw.error ?? res.status}`);
            return;
        }

        const { score } = await api('/api/eval/results', {
            method: 'POST',
            body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: r, raw, durationMs }),
        });

        // No score means the case has no ground truth yet — ran and stored, to
        // be judged in the label queue and scored on the way out.
        let verdict;
        if (!score) { unlabelled++; verdict = 'TORUN'; }
        else if (score.pass) { passed++; verdict = 'PASS '; }
        else { failed++; verdict = 'FAIL '; }

        const bits = !score
            ? `${raw.stackCount} stacks · ${raw.count} chips · ${raw.total} — unlabelled`
            : score.chips
              ? `${pctf(score.chips.endToEnd)} of ${String(score.chips.expected).padStart(3)} chips · ` +
                `−${String(score.chips.under).padStart(2)} +${String(score.chips.over).padStart(2)} · ` +
                (score.bucket ?? '').padEnd(9) +
                // A framing miss can drop a whole stack, so a PASS here can sit
                // next to a large chip loss. Say so on the line rather than
                // leaving the reader to reconcile the two.
                (score.framing?.ok === false
                    ? ` (${score.framing.delta > 0 ? '+' : ''}${score.framing.delta} stack)`
                    : '') +
                (score.flags.silentCaseError ? ' SILENT' : '')
              : `counts ${score.counting.stacksExact}/${score.counting.stacksScored} · ` +
                `denoms ${score.denomination.stacksExact}/${score.denomination.stacksScored}`;
        console.log(`  ${String(++done).padStart(3)}/${jobs.length}  ${verdict}  ${name.padEnd(28).slice(0, 28)}  ${bits}`);
    } catch (e) {
        errored++;
        await api('/api/eval/results', {
            method: 'POST',
            body: JSON.stringify({ runId: run.id, caseId: c.id, repeatIndex: r, error: String(e.message ?? e), durationMs: Date.now() - started }),
        }).catch(() => {});
        console.log(`  ${String(++done).padStart(3)}/${jobs.length}  ERROR  ${name} — ${e.message ?? e}`);
    }
});

const { metrics: m } = await api(`/api/eval/runs/${run.id}`, { method: 'PATCH' });

// With nothing labelled there is no score to report, and a table of dashes
// reads as a failure rather than as the expected first half of the loop.
if (m.cases.ran === 0) {
    console.log(`
─────────────────────────────────────────────────────────────
  ${done} image(s) run${errored ? `, ${errored} errored` : ''} · none scored yet.

  Every result is stored with its full pipeline output, waiting for ground
  truth. Label them and the score appears — no re-running, the expensive part
  is already done:

      ${BASE}/eval  →  Label

─────────────────────────────────────────────────────────────
`);
    process.exit(errored > 0 ? 1 : 0);
}

if (unlabelled > 0) {
    console.log(`
─────────────────────────────────────────────────────────────
  ${unlabelled} of ${jobs.length} results have no ground truth yet — stored, not
  scored, and excluded from every figure below.

  Label them at ${BASE}/eval → Label; the run rescores itself as you go.
`);
}

/**
 * Gateway health, stated before any accuracy figure.
 *
 * Until 2026-08-17 this summary printed `ocrWrong` and `ocrAbstained` and not
 * `ocrFailed`, so a run that lost a third of its stacks to gateway timeouts read
 * as a run with mediocre denomination accuracy. Five consecutive runs were
 * interpreted that way; bb687256 reported 84.7% denomination where the 639
 * stacks that actually got a reply scored 90.3%.
 *
 * 2% is deliberately low for a threshold. A healthy run loses none, so any
 * visible loss is worth a sentence — and the cost of over-warning is a line of
 * output, against quoting an outage as an accuracy number.
 */
const gwLoss = m.denomination.gatewayLossRate ?? 0;
const gwFailed = m.denomination.ocrFailed ?? 0;
const gwAttempted = gwFailed + (m.denomination.exGateway?.stacksScored ?? 0);
const degradedBlock = gwLoss > 0.02
    ? `
  ⚠  DEGRADED RUN — the gateway lost ${gwFailed} of ${gwAttempted} stacks (${pctf(gwLoss)})
     Those stacks never reached OCR; they fell to colour matching. Every
     denomination, value, pass-rate and needsReview figure below is diluted by
     an outage rather than by the pipeline. Counting is unaffected.
     Compare "Denomination ex-gateway" across runs, not the raw figure.
`
    : '';

console.log(`
─────────────────────────────────────────────────────────────
  ${passed} passed · ${failed} failed · ${errored} errored${unlabelled ? ` · ${unlabelled} unlabelled` : ''}
${degradedBlock}
  Label coverage       ${pctf(m.labelCoverage)}   ${m.cases.ran} of ${m.cases.ran + m.cases.unscored} scored${
      m.cases.ignored
          ? `\n  Excluded             ${String(m.cases.ignored).padStart(6)}   ${Object.entries(m.ignoredByReason ?? {})
                .map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`)
                .join(', ')}`
          : ''
  }
${chipBlock(m)}
  Pass rate            ${pctf(m.passRate)}   images perfect in every MATCHED stack
  Framing exact        ${pctf(m.framing.rate)}   (+${m.framing.over} over, −${m.framing.under} under)
       ${m.framing.scored - m.framing.exact} image(s) framing-broken — judged on the stacks the detector
       found, so they can still pass here. Their missed chips ARE charged to
       every chip and value figure above; only the pass rate ignores them.
  Stack count exact    ${pctf(m.counting.stackExactRate)}   within ±1 ${pctf(m.counting.stackWithin1Rate)} · MAE ${decf(m.counting.chipMae)}
  Total value exact    ${pctf(m.value.exactRate)}   MAPE ${decf(m.value.mape, 1)}%

  By tier              ocr ${pctf(m.denomination.bySource.ocr.rate)} (n=${m.denomination.bySource.ocr.n})
                       colorName ${pctf(m.denomination.bySource.colorName.rate)} (n=${m.denomination.bySource.colorName.n})
                       colorMatch ${pctf(m.denomination.bySource.colorMatch.rate)} (n=${m.denomination.bySource.colorMatch.n})
                       unresolved n=${m.denomination.bySource.unresolved.n}
  OCR                  ${m.denomination.ocrWrong} wrong · ${m.denomination.ocrAbstained} abstained · ${gwFailed} LOST TO GATEWAY${gwFailed ? ` (${pctf(gwLoss)})` : ''}
  Denomination         ${pctf(m.denomination.stackExactRate)}   raw, diluted by any gateway loss above
  Denomination ex-gwy  ${pctf(m.denomination.exGateway?.stackExactRate)}   over the ${m.denomination.exGateway?.stacksScored ?? 0} stacks OCR actually answered
                       ${pctf(m.denomination.exGateway?.chipExactRate)} chip-weighted · COMPARE THIS ACROSS RUNS

  needsReview          recall ${pctf(m.flags.recall)} · precision ${pctf(m.flags.precision)}
  Silent errors        ${m.flags.silentCaseErrors}   ${pctf(m.flags.silentCaseErrorRate)} of scored runs
  Unstable cases       ${m.stability.unstableCases} of ${m.stability.repeatedCases} repeated
─────────────────────────────────────────────────────────────
  ${BASE}/eval  →  Runs
`);

if (m.stability.unstableCases > 0) {
    console.log(`  ${m.stability.unstableCases} case(s) disagreed with themselves across repeats. That spread is the`);
    console.log(`  floor on what this suite can resolve — a movement smaller than it is noise.\n`);
}
if (REPEATS === 1 && m.cases.ran > 0) {
    console.log('  Single repeat: no stability signal. Use --repeats 3 before trusting a delta.\n');
}
if (m.labelCoverage != null && m.labelCoverage < 1) {
    console.log(`  Every rate above covers the ${m.cases.ran} labelled result(s), not all ${jobs.length}.\n`);
}

const out = flag('out');
if (out) {
    const detail = await api(`/api/eval/runs/${run.id}`);
    writeFileSync(out, JSON.stringify({ run: detail.run, results: detail.results, gitSha: sha, dirty }, null, 2));
    console.log(`  wrote ${out}\n`);
}

process.exit(failed > 0 || errored > 0 ? 1 : 0);
