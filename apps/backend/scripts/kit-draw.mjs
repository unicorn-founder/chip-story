#!/usr/bin/env node
// scripts/kit-draw.mjs
//
// Draws a style kit from a description, to check the pipeline end to end.
//
//   node scripts/kit-draw.mjs "cute trading card game, holo foil, a poker-chip mascot" --user <uuid>
//       POSTs /api/kits on the dev server as that user (eval key), then polls
//       the kit's row until it's ready or failed and prints its pieces.
//   node scripts/kit-draw.mjs "…" --local [--out dir]
//       Runs the drawing pipeline in this process instead (app/lib/kits:
//       brief, drawing, cutout, measuring) without the database or storage,
//       and writes the cut-out pieces and kit.json to --out. --only board,nameplate
//       draws just those pieces (after the mascot).
//   node scripts/kit-draw.mjs "…" --local --sounds [--out dir]
//       Just the brief and the kit's sound pack (app/lib/kits/sounds.ts), as
//       WAVs and sounds.json in --out. About $0.05. --only riser,win redraws
//       just those into an existing --out.
//
// Spends AI Gateway credit either way: about $0.70 a kit.
// Reads EVAL_SECRET / REVIEW_SECRET (quote included, see CLAUDE.md), AI_GATEWAY_API_KEY
// and the Supabase keys from .env.local.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

// .env.local, the way dotenv reads it: a quote pair is stripped only when the value opens and closes with one.
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!m || process.env[m[1]] !== undefined) continue;
    const v = m[2];
    process.env[m[1]] = /^(['"]).*\1$/.test(v) ? v.slice(1, -1) : v;
}

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const prompt = args.find((a, i) => !a.startsWith('--') && !['--user', '--out', '--base', '--only'].includes(args[i - 1]));
if (!prompt) { console.error('Usage: kit-draw.mjs "<description>" (--user <uuid> | --local [--out dir])'); process.exit(1); }

const out = flag('--out') ?? path.join(root, 'data', 'kits', String(Date.now()));
if (args.includes('--local') && args.includes('--sounds')) await localSounds(prompt, out);
else if (args.includes('--local')) await local(prompt, out);
else await remote(prompt, flag('--user'), flag('--base') ?? 'http://localhost:3000');

async function localSounds(description, out) {
    const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
    const P = await jiti.import('@/app/lib/kits/prompts.ts');
    const S = await jiti.import('@/app/lib/kits/sounds.ts');
    fs.mkdirSync(out, { recursive: true });
    const t0 = Date.now();
    let cost = 0;
    const { brief, cost: briefCost } = await P.writeBrief(description);
    cost += briefCost;
    console.log(`brief "${brief.name}" — sounds: ${brief.sound}`);
    const sounds = {};
    const only = flag('--only')?.split(',');
    const had = only && fs.existsSync(path.join(out, 'sounds.json')) ? JSON.parse(fs.readFileSync(path.join(out, 'sounds.json'), 'utf8')).sounds : {};
    Object.assign(sounds, had);
    await S.drawSoundPack(brief, (usd) => { cost += usd; }, async (slot, { wav, length }) => {
        fs.writeFileSync(path.join(out, `sound-${slot}.wav`), wav);
        sounds[slot] = { file: `sound-${slot}.wav`, length };
        console.log(`${slot.padEnd(8)} ${length}s`);
    }, only);
    fs.writeFileSync(path.join(out, 'sounds.json'), JSON.stringify({ name: brief.name, sound: brief.sound, sounds }, null, 2));
    console.log(`\n${out}\n${((Date.now() - t0) / 1000).toFixed(0)} s, $${cost.toFixed(3)}`);
}

async function local(description, out) {
    const jiti = createJiti(import.meta.url, { alias: { '@': path.join(root, 'src') } });
    const P = await jiti.import('@/app/lib/kits/prompts.ts');
    const D = await jiti.import('@/app/lib/kits/draw.ts');
    const C = await jiti.import('@/app/lib/kits/cutout.ts');
    const M = await jiti.import('@/app/lib/kits/measure.ts');
    fs.mkdirSync(out, { recursive: true });
    const t0 = Date.now();
    let cost = 0;
    const { brief, cost: briefCost } = await P.writeBrief(description);
    cost += briefCost;
    console.log(`brief "${brief.name}" ${brief.palette.join(' ')} ($${briefCost.toFixed(3)})`);
    const save = async (name, img) => { fs.writeFileSync(path.join(out, `${name}.png`), await C.toPng(img)); return { w: img.w, h: img.h }; };
    const [mascotSpec, ...rest] = P.PIECES;
    const { png: mascotPng, cost: c0 } = await D.drawImage(P.piecePrompt(mascotSpec, brief), mascotSpec.aspect);
    cost += c0;
    const kit = { name: brief.name, palette: brief.palette, pieces: { mascot: await save('mascot', C.trim(C.keyOut(await C.decode(mascotPng)))) } };
    const measures = {
        board: (img) => ({ slots: M.measureBoard(img) }),
        nameplate: (img) => M.measureNameplate(img),
        check: (img) => ({ text: M.measureBubble(img) }), bet: (img) => ({ text: M.measureBubble(img) }), allin: (img) => ({ text: M.measureBubble(img) }),
        cutaway: (img) => M.measureCutaway(img),
    };
    const only = flag('--only')?.split(',');
    await Promise.all(rest.filter((spec) => !only || only.includes(spec.id)).map(async (spec) => {
        for (let attempt = 1; ; attempt++) {
            const { png, cost: c } = await D.drawImage(P.piecePrompt(spec, brief), spec.aspect, mascotPng);
            cost += c;
            const img = spec.keyed ? C.trim(C.keyOut(await C.decode(png))) : await C.decode(png);
            // Every attempt is kept, so a piece that failed to measure can be looked at.
            await save(`${spec.id}-try${attempt}`, img);
            try {
                if (spec.id === 'stickers') {
                    const parts = C.splitStickers(img);
                    if (parts.length < 2) throw new M.MeasureFailed('stickers', `found ${parts.length}`);
                    kit.pieces.stickers = await Promise.all(parts.map(async (p, i) => ({ name: `sticker-${i + 1}`, ...(await save(`sticker-${i + 1}`, C.trim(p))) })));
                } else {
                    kit.pieces[spec.id] = { ...(await save(spec.id, img)), ...(measures[spec.id]?.(img) ?? {}) };
                }
                console.log(`${spec.id.padEnd(9)} ok${attempt > 1 ? ' (second try)' : ''}`);
                return;
            } catch (e) {
                if (e instanceof M.MeasureFailed && attempt < 2) { console.log(`${spec.id.padEnd(9)} ${e.message}, drawing again`); continue; }
                console.log(`${spec.id.padEnd(9)} FAILED ${e.message}`);
                kit.pieces[spec.id] = { failed: e.message };
                return;
            }
        }
    }));
    fs.writeFileSync(path.join(out, 'kit.json'), JSON.stringify(kit, null, 2));
    console.log(`\n${out}\n${((Date.now() - t0) / 1000).toFixed(0)} s, $${cost.toFixed(2)}`);
}

async function remote(description, userId, base) {
    if (!userId) { console.error('--user <uuid> is needed (the user the kit is drawn for)'); process.exit(1); }
    const key = process.env.EVAL_SECRET ?? process.env.REVIEW_SECRET;
    const res = await fetch(`${base}/api/kits`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-eval-key': key, 'x-user-id': userId }, body: JSON.stringify({ prompt: description }),
    });
    const body = await res.json();
    console.log(res.status, body);
    if (!res.ok) process.exit(1);
    const { createClient } = await import('@supabase/supabase-js');
    const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    for (;;) {
        await new Promise((r) => setTimeout(r, 4000));
        const { data } = await db.from('reel_kits').select('name, status, progress, error, cost_usd, pieces').eq('id', body.kitId).single();
        console.log(`${data.status} ${data.progress.done}/${data.progress.total} ${data.name}`);
        if (data.status !== 'drawing') { console.log(JSON.stringify({ ...data }, null, 2)); break; }
    }
}
