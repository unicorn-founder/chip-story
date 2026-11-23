// scripts/sync-renderer.mjs
//
// The reel renderer lives in the web app (apps/web/src/lib/reel/render.ts and
// the files it reads, down to from-mobile.ts, whose PhoneBase types.ts names).
// The backend renders exports with the very same code (app/lib/reel-export.ts),
// so this copies those files into src/app/lib/reel-render/, pointing their two
// web-only type imports at web-types.ts there. There's no shared package (see
// the root CLAUDE.md), so the copy is checked in; edit the web files and run
// this, never the copies. Then run `npx tsc --noEmit` here: a web file that
// starts importing one that isn't in FILES breaks the backend's build.
//
//   node scripts/sync-renderer.mjs           copy them
//   node scripts/sync-renderer.mjs --check   fail if a copy is out of date

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FROM = join(here, '../../web/src/lib/reel');
const TO = join(here, '../src/app/lib/reel-render');
const FILES = ['render.ts', 'end-card.ts', 'hand.ts', 'platforms.ts', 'types.ts', 'style.ts', 'kit.ts', 'density.ts', 'kit-layout.ts', 'autosound.ts', 'from-mobile.ts', 'replay.ts'];
const check = process.argv.includes('--check');

const header = (f) => `// GENERATED from apps/web/src/lib/reel/${f} by apps/backend/scripts/sync-renderer.mjs.\n// Edit the web file and run \`npm run sync:renderer\`; changes here are overwritten.\n/* eslint-disable */\n\n`;

let stale = 0;
for (const f of FILES) {
    if (!existsSync(join(FROM, f))) continue;
    const src = readFileSync(join(FROM, f), 'utf8')
        .replace(/from '@\/lib\/data\/profile'/g, "from './web-types'")
        .replace(/from '@\/components\/ui\/primitives'/g, "from './web-types'");
    if (/from '@\//.test(src)) throw new Error(`${f} imports something from the web app that web-types.ts doesn't stand in for.`);
    const out = header(f) + src;
    const dest = join(TO, f);
    if (check) {
        if (!existsSync(dest) || readFileSync(dest, 'utf8') !== out) { console.error(`out of date: ${f}`); stale++; }
    } else {
        writeFileSync(dest, out);
    }
}
if (check && stale) { console.error('Run `npm run sync:renderer` in apps/backend.'); process.exit(1); }
console.log(check ? 'The renderer copy is up to date.' : `Copied ${FILES.length} files into src/app/lib/reel-render/.`);
