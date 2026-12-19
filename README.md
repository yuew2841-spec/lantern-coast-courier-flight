# Lantern Coast Courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/yuew2841-spec/lantern-coast-courier-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/yuew2841-spec/lantern-coast-courier-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A dusk mail-run flight game built for the [make.fun "Make the best flight game" bounty](https://make.fun/bounty/best-flight-game-20261219-1200).

Pilot a small mail plane over a lantern-lit coast: take off from Lantern Field,
thread a chain of glowing harbour rings, then come back and land on runway 36.
Three sorties — Evening Mail, Storm Mail (narrow rings, crosswind, low fuel) and
Night Lanterns — with stalls, gusts, fuel and hull damage turning each flight
into decisions.

## Play

Serve the `game/` folder with any static HTTP server and open `index.html`
in a desktop browser. No network requests, no build step.

- W/S pitch, A/D roll, Shift/Ctrl throttle
- Space flaps, B brakes, C chase/cockpit camera, P pause, M mute, R restart
- Mouse: drag to steer, wheel for throttle, click to pick a sortie

## Layout

- `game/` — the static game (hand-written Canvas 3D, WebAudio synth sound)
- `screenshots/` — real renders of the game
- `main.ts` — hand-in program that writes `game/`, `screenshots/` and `dossier.json`
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

MIT licensed.
