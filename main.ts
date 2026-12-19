// Lantern Coast Courier — hand-in program (Node 22, standard library only).
//
// The game is the static site in game/ beside this file: index.html plus its
// ES modules, no build step and no network. This program copies game/ and
// screenshots/ into the output directory (/output in the grader, or
// MAKEFUN_OUTPUT_DIR locally) and writes dossier.json there with the vendored
// make.fun library, under the same caps the gate applies. It writes no
// timestamps or random values, so two runs produce identical bytes.
//
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// Caps mirroring the gate: dossier text, screenshot count/size, and the size
// of the game tree that shares /output with screenshots/ and dossier.json.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`Lantern Coast Courier: wrote ${join(out, 'dossier.json')} (${dossier.length} bytes)`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`Lantern Coast Courier: dossier refused — ${err.message}`);
    console.error('Check screenshots/ holds 3-4 PNG/JPEG files of at most 256 KiB each,');
    console.error('and that game/ stays within the file-count and size caps, then run again.');
    process.exitCode = 1;
  } else {
    throw err;
  }
}
