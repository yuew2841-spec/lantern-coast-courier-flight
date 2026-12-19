# Lantern Coast Courier

A small mail-plane flight game for the desktop browser. You fly the evening
mail out of Lantern Field, thread a chain of lit harbour rings over a dusk
coast — sea, lighthouse, village, ridge turbines — and bring the aeroplane
home to runway 36, rolling to a stop with fuel and hull to spare.

## Play

Serve the `game/` folder with any static file server and open `index.html`,
for example:

```sh
cd game && python3 -m http.server 8080
# then open http://localhost:8080
```

No build step, no network requests, no libraries: the 3D world is a software
renderer on a 2D canvas, and every sound is synthesised with WebAudio.

## Sorties

- **Evening Mail** — six rings in the last of the light, a full tank, light wind.
- **Storm Mail** — nine tighter rings, a crosswind off the sea, a short tank.
- **Night Lanterns** — eight rings by lantern light; trust the strip lights
  and the PAPI (two red, two white means you are on the slope).

Score comes from rings (dead centre pays most), your landing grade (S–D),
fuel and hull remaining, and beating par time. Run the tank dry and you glide;
meet the ground too hard, ditch in the sea, or stop in a field and the sortie
is over.

## Controls

| Input | Action |
| --- | --- |
| W / S or ↑ / ↓ | pitch (climb / descend) |
| A / D or ← / → | bank and turn |
| Shift / Ctrl, + / −, mouse wheel | throttle |
| Drag mouse | steer (pitch and bank) |
| Space | flaps |
| B | brake |
| C | chase / cockpit view |
| P or H | pause and help |
| M | sound on/off |
| R | restart sortie |
| 1 / 2 / 3, Enter, click | choose and start a sortie |

## Layout

- `game/index.html` — the page; loads `game/src/main.js`
- `game/src/terrain.js` — the coast height field and scenery placement
- `game/src/physics.js` — flight model, stall, wind, touchdown judgement
- `game/src/missions.js` — sorties, ring geometry, scoring, win/lose
- `game/src/render3d.js` — software 3D: sky, terrain, sea, runway, rings, props
- `game/src/aircraft.js` — the mail plane and the cockpit frame
- `game/src/hud.js` — instruments, chart, warnings, title and debrief screens
- `game/src/audio.js` — synthesised engine and effects
- `game/src/input.js` — keyboard and mouse
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to the
  output directory and writes `dossier.json` (see `vendor/makefun-game.ts`)
- `screenshots/` — real renders of the game (`?shot=cover` etc. in the URL
  parks the aeroplane in the composed scene each shot was taken from)

MIT licensed; see `LICENSE`.
