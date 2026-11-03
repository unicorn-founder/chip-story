#!/usr/bin/env node
//
// Build a static page for eyeballing every registered chip against its reference
// photo, so "is this name even remotely close to the actual colour" is a question
// you can answer by scrolling rather than by querying.
//
//   node scripts/color-review-page.mjs                     # -> color-review.html
//   node scripts/color-review-page.mjs --out /tmp/r.html
//   node scripts/color-review-page.mjs --cache color-name-photo-cache.json
//
// Reads only. Writes one HTML file. The photos are referenced by their Supabase
// public URL rather than inlined, so the file is ~200KB and opens instantly —
// open it in a normal browser, not a sandboxed viewer, or the images will not
// load.
//
// WHAT TO LOOK FOR, in the order the page sorts them:
//   1. COLLISION — two denominations in one event share a name. Neither yields a
//      prior; `snapByColorName` requires uniqueness. 18 of 135 events.
//   2. OUT OF VOCABULARY — a name the label model does not say ("teal", "light
//      blue"), so it can never match at count time even when it is accurate.
//   3. DISAGREES — the model named the reference photo differently to what is
//      registered. On this data the STORED name has usually been right, so these
//      are for judgement, not bulk replacement.
//   4. Everything else.
//
// The hex swatch is shown next to the photo deliberately: `event_chips.color` is
// sampled from the reference photo's pixels and is badly contaminated by ambient
// light, so a swatch that looks nothing like the chip is the normal case and is
// why colour matching scores 64.6% against colour names at 91.1%.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function loadEnvFiles() {
    for (const name of ['.env.local', '.env']) {
        const path = resolve(BACKEND_DIR, name);
        if (!existsSync(path)) continue;
        for (const line of readFileSync(path, 'utf8').split('\n')) {
            const m = line.match(/^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*?)\s*$/);
            if (!m || line.trimStart().startsWith('#')) continue;
            const [, key, rawValue] = m;
            if (process.env[key] !== undefined) continue;
            let value = rawValue;
            const q = value[0];
            if ((q === '"' || q === "'") && value.length > 1 && value.endsWith(q)) value = value.slice(1, -1);
            process.env[key] = value;
        }
    }
}
loadEnvFiles();

const argv = process.argv.slice(2);
const flag = (n, d = null) => {
    const i = argv.indexOf(`--${n}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const OUT = flag('out', resolve(BACKEND_DIR, 'color-review.html'));
const CACHE = flag('cache', resolve(BACKEND_DIR, 'color-name-photo-cache.json'));

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
});

// Same set the label prompt offers the model, plus brown — a name outside it is
// unlikely to be the word that comes back, so it cannot match.
const MATCHABLE = new Set(['white', 'gray', 'black', 'red', 'pink', 'orange',
    'brown', 'gold', 'yellow', 'green', 'blue', 'purple']);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v) => Number(v).toLocaleString('en-US');

const { data: chips, error } = await db
    .from('event_chips')
    .select('id, event_id, value, color, color_name, photo_url')
    .order('event_id').order('value', { ascending: false });
if (error) throw new Error(`event_chips: ${error.message}`);

// Event names make the page navigable; the eval label is the most human handle.
const { data: cases } = await db.from('eval_cases').select('event_id, label');
const eventLabel = new Map();
for (const c of cases ?? []) if (c.event_id && !eventLabel.has(c.event_id)) eventLabel.set(c.event_id, c.label);

const named = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};

// Distinct DENOMINATIONS per name, per event — the quantity snapByColorName
// actually tests. Several rows sharing one value is fine; two values is not.
const byEvent = new Map();
for (const c of chips) byEvent.set(c.event_id, [...(byEvent.get(c.event_id) ?? []), c]);
const collidingNames = new Map();
for (const [ev, list] of byEvent) {
    const m = new Map();
    for (const c of list) {
        const n = (c.color_name ?? '').trim().toLowerCase();
        if (!n) continue;
        m.set(n, new Set([...(m.get(n) ?? []), Number(c.value)]));
    }
    collidingNames.set(ev, new Set([...m.entries()].filter(([, v]) => v.size > 1).map(([k]) => k)));
}

const rows = chips.map((c) => {
    const reg = (c.color_name ?? '').trim().toLowerCase();
    const n = named[c.id] ?? null;
    const flags = [];
    if (collidingNames.get(c.event_id)?.has(reg)) flags.push('collision');
    if (!reg) flags.push('blank');
    else if (!MATCHABLE.has(reg)) flags.push('out-of-vocabulary');
    if (n && n.photoName && n.photoName !== reg) flags.push('disagrees');
    if (!c.photo_url) flags.push('no-photo');
    if (n?.denominationFound === false) flags.push('denom-not-in-photo');
    const rank = flags.includes('collision') ? 0
        : flags.includes('out-of-vocabulary') || flags.includes('blank') ? 1
        : flags.includes('disagrees') ? 2 : 3;
    return { c, reg, n, flags, rank };
});
rows.sort((a, b) => a.rank - b.rank
    || String(a.c.event_id).localeCompare(String(b.c.event_id))
    || Number(b.c.value) - Number(a.c.value));

const counts = {
    total: rows.length,
    collision: rows.filter((r) => r.flags.includes('collision')).length,
    vocab: rows.filter((r) => r.flags.includes('out-of-vocabulary') || r.flags.includes('blank')).length,
    disagrees: rows.filter((r) => r.flags.includes('disagrees')).length,
    noPhoto: rows.filter((r) => r.flags.includes('no-photo')).length,
};

const card = (r) => `
<article class="card ${r.flags.map((f) => 'f-' + f).join(' ')}" data-flags="${esc(r.flags.join(' '))}">
  <div class="shot">${r.c.photo_url
        ? `<img loading="lazy" src="${esc(r.c.photo_url)}" alt="reference for ${fmt(r.c.value)}">`
        : `<div class="nophoto">no reference photo</div>`}</div>
  <div class="meta">
    <div class="denom">${fmt(r.c.value)}</div>
    <div class="event" title="${esc(r.c.event_id)}">${esc(eventLabel.get(r.c.event_id) ?? r.c.event_id.slice(0, 8))}</div>
    <div class="names">
      <span class="k">registered</span>
      <span class="v ${r.reg && !MATCHABLE.has(r.reg) ? 'bad' : ''}">${esc(r.reg || '(blank)')}</span>
    </div>
    <div class="names">
      <span class="k">model saw</span>
      <span class="v">${esc(r.n?.photoName ?? '—')}${r.n?.confidence ? ` <em>(${esc(r.n.confidence)})</em>` : ''}</span>
    </div>
    <div class="names">
      <span class="k">stored hex</span>
      <span class="v mono">${esc(r.c.color ?? '—')}
        ${r.c.color ? `<i class="sw" style="background:${esc(r.c.color)}"></i>` : ''}</span>
    </div>
    ${r.flags.length ? `<div class="flags">${r.flags.map((f) => `<span class="tag t-${f}">${f}</span>`).join('')}</div>` : ''}
  </div>
</article>`;

const html = `<!doctype html>
<meta charset="utf-8">
<title>Chip colour review</title>
<style>
  :root { color-scheme: light dark; --bg:#faf9f7; --fg:#1c1a17; --mut:#6b655c; --line:#e0dbd3; --card:#fff; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#16150f; --fg:#ece7dd; --mut:#9a9285; --line:#2f2c25; --card:#1e1c16; }
  }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px; background:var(--bg); color:var(--fg);
         font:14px/1.5 ui-sans-serif,system-ui,-apple-system,sans-serif; }
  h1 { font-size:19px; margin:0 0 4px; }
  .sub { color:var(--mut); margin-bottom:16px; }
  .bar { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:20px;
         position:sticky; top:0; background:var(--bg); padding:10px 0; border-bottom:1px solid var(--line); z-index:2; }
  button { font:inherit; padding:6px 12px; border:1px solid var(--line); border-radius:999px;
           background:var(--card); color:var(--fg); cursor:pointer; }
  button[aria-pressed="true"] { background:var(--fg); color:var(--bg); border-color:var(--fg); }
  .grid { display:grid; gap:14px; grid-template-columns:repeat(auto-fill,minmax(270px,1fr)); }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; overflow:hidden; display:flex; flex-direction:column; }
  .card.f-collision { border-color:#c2410c; box-shadow:inset 3px 0 0 #c2410c; }
  .card.f-out-of-vocabulary, .card.f-blank { box-shadow:inset 3px 0 0 #a16207; }
  .shot { aspect-ratio:4/3; background:#0002; }
  .shot img { width:100%; height:100%; object-fit:cover; display:block; }
  .nophoto { display:grid; place-items:center; height:100%; color:var(--mut); font-size:12px; }
  .meta { padding:10px 12px 12px; }
  .denom { font-size:17px; font-weight:650; }
  .event { color:var(--mut); font-size:12px; margin-bottom:8px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .names { display:flex; gap:8px; align-items:center; }
  .k { color:var(--mut); font-size:11px; width:68px; flex:none; text-transform:uppercase; letter-spacing:.04em; }
  .v { font-weight:550; }
  .v.bad { color:#c2410c; }
  .mono { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; font-weight:400; }
  .sw { display:inline-block; width:13px; height:13px; border-radius:3px; border:1px solid #0003; vertical-align:-2px; margin-left:4px; }
  em { color:var(--mut); font-style:normal; font-size:11px; }
  .flags { margin-top:8px; display:flex; gap:5px; flex-wrap:wrap; }
  .tag { font-size:10px; padding:2px 7px; border-radius:999px; background:#0001; color:var(--mut); text-transform:uppercase; letter-spacing:.04em; }
  .t-collision { background:#c2410c22; color:#c2410c; }
  .t-out-of-vocabulary, .t-blank { background:#a1620722; color:#a16207; }
  @media (prefers-color-scheme: dark) { .tag { background:#fff1; } }
</style>
<h1>Chip colour review</h1>
<div class="sub">${counts.total} registered chips across ${byEvent.size} events. Sorted worst-first.
The stored hex is sampled from the photo's pixels under table lighting — expect it to disagree with the chip.</div>
<div class="bar">
  <button data-f="all" aria-pressed="true">All ${counts.total}</button>
  <button data-f="collision" aria-pressed="false">Collision ${counts.collision}</button>
  <button data-f="out-of-vocabulary" aria-pressed="false">Unmatchable name ${counts.vocab}</button>
  <button data-f="disagrees" aria-pressed="false">Model disagrees ${counts.disagrees}</button>
  <button data-f="no-photo" aria-pressed="false">No photo ${counts.noPhoto}</button>
</div>
<div class="grid">${rows.map(card).join('')}</div>
<script>
  const cards = [...document.querySelectorAll('.card')];
  for (const b of document.querySelectorAll('.bar button')) {
    b.addEventListener('click', () => {
      const f = b.dataset.f;
      for (const o of document.querySelectorAll('.bar button')) o.setAttribute('aria-pressed', String(o === b));
      for (const c of cards) {
        const fl = (c.dataset.flags || '').split(' ');
        const show = f === 'all' || fl.includes(f) || (f === 'out-of-vocabulary' && fl.includes('blank'));
        c.style.display = show ? '' : 'none';
      }
    });
  }
</script>`;

writeFileSync(OUT, html);
console.log(`\n  ${counts.total} chips across ${byEvent.size} events`);
console.log(`    name collides with another denomination   ${counts.collision}`);
console.log(`    name outside the model's vocabulary       ${counts.vocab}`);
console.log(`    model named the photo differently         ${counts.disagrees}`);
console.log(`    no reference photo                        ${counts.noPhoto}`);
console.log(`\n  written to ${OUT}`);
console.log(`  open it in a real browser — photos load from Supabase, not inlined\n`);
