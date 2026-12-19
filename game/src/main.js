// Lantern Coast Courier — game shell. Owns the state machine (title, flying,
// paused, debrief), the camera, the fixed-step physics loop and the wiring
// between input, sound, world rendering and instruments. The flight model,
// missions, terrain and drawing each live in their own module.

import { VIEW, RUNWAY, clamp, angleDelta } from './config.js';
import { buildScenery } from './terrain.js';
import { createPlane, stepFlight } from './physics.js';
import { MISSIONS, createSortie, updateSortie } from './missions.js';
import { PALETTES, makeCamera, renderWorld } from './render3d.js';
import { drawAircraft, drawCockpitFrame, planeBasis } from './aircraft.js';
import { drawHud, drawTitle, drawDebrief, drawPause, titleButtons, debriefButtons } from './hud.js';
import { FlightAudio } from './audio.js';
import { PilotInput } from './input.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW.width;
canvas.height = VIEW.height;

const scenery = buildScenery();
const audio = new FlightAudio();

const game = {
  mode: 'title', // title | flying | paused | debrief
  selected: 0,
  hover: null,
  plane: createPlane(),
  sortie: createSortie(MISSIONS[0]),
  cockpit: false,
  time: 0,
  banner: '',
  bannerUntil: 0,
  popup: null,
  camHeading: 0,
  camPitch: -0.05,
  camPos: null,
  endTimer: 0,
  stallHornAt: 0,
  shot: null,
};

function palette() {
  return PALETTES[game.sortie.mission.palette];
}
function banner(text, seconds = 3.4) {
  game.banner = text;
  game.bannerUntil = game.time + seconds;
}
function popup(text) {
  game.popup = { text, started: game.time, until: game.time + 1.7 };
}

function startSortie(index) {
  game.selected = index;
  const mission = MISSIONS[index];
  game.sortie = createSortie(mission);
  game.plane = createPlane({ fuel: mission.fuel });
  game.mode = 'flying';
  game.cockpit = false;
  game.endTimer = 0;
  game.camHeading = 0;
  game.camPitch = -0.04;
  game.camPos = null;
  banner(`${mission.name} — throttle up (Shift), rotate at 60 kt`, 4.6);
  audio.ensure();
  audio.startEngine();
}

function toTitle() {
  game.mode = 'title';
  game.sortie = createSortie(MISSIONS[game.selected]);
  game.plane = createPlane({ fuel: MISSIONS[game.selected].fuel, throttle: 0.12 });
  game.plane.propAngle = 0.7;
  audio.setEngine(0, 0, false);
}

// ---- cameras ------------------------------------------------------------------

function chaseCamera(dt) {
  const plane = game.plane;
  const targetHeading = plane.heading;
  const headingError = angleDelta(game.camHeading, targetHeading);
  game.camHeading += headingError * Math.min(1, dt * 3.2);
  const targetPitch = clamp(plane.pitch * 0.5 - 0.045, -0.5, 0.42);
  game.camPitch += (targetPitch - game.camPitch) * Math.min(1, dt * 3.6);
  const distance = plane.onGround ? 27 : 26;
  const height = plane.onGround ? 6 : 4.6;
  const side = 3.2; // a rear-quarter view: fuselage, fin and wing all read at once
  const back = {
    x: plane.x - Math.sin(game.camHeading) * distance + Math.cos(game.camHeading) * side,
    y: plane.y + height,
    z: plane.z + Math.cos(game.camHeading) * distance + Math.sin(game.camHeading) * side,
  };
  if (!game.camPos) game.camPos = { ...back };
  const follow = Math.min(1, dt * 7);
  game.camPos.x += (back.x - game.camPos.x) * follow;
  game.camPos.y += (back.y - game.camPos.y) * follow;
  game.camPos.z += (back.z - game.camPos.z) * follow;
  return makeCamera(game.camPos.x, game.camPos.y, game.camPos.z,
    game.camHeading - Math.atan2(side, distance), game.camPitch, plane.roll * 0.52);
}

function cockpitCamera() {
  const plane = game.plane;
  const basis = planeBasis(plane);
  const eye = {
    x: plane.x + basis.up[0] * 1.55 + basis.forward[0] * 0.4,
    y: plane.y + basis.up[1] * 1.55 + basis.forward[1] * 0.4,
    z: plane.z + basis.up[2] * 1.55 + basis.forward[2] * 0.4,
  };
  return makeCamera(eye.x, eye.y, eye.z, plane.heading, plane.pitch - 0.045, plane.roll * 0.92);
}

function titleCamera() {
  // Front-quarter view from the south-east: the aeroplane in profile against
  // the sunset and the strip lights, swaying gently like a held breath.
  const angle = 0.95 + Math.sin(game.time * 0.07) * 0.16;
  const plane = game.plane;
  const x = plane.x + Math.sin(angle) * 31;
  const z = plane.z + Math.cos(angle) * 31;
  const heading = Math.atan2(plane.x - x, -(plane.z - z));
  return makeCamera(x, plane.y + 6.5, z, heading, -0.1, 0);
}

// ---- events from physics and missions --------------------------------------------

function handleHappenings(happenings, events) {
  for (const event of events) {
    if (event.type === 'liftoff') {
      banner('Airborne — climb to the gold ring', 3);
      audio.liftoff();
    } else if (event.type === 'touchdown-strip') {
      banner(`Touchdown grade ${event.verdict.grade} — ${event.verdict.sinkRate.toFixed(1)} m/s sink`, 3.6);
      audio.touchdown(event.verdict.damage > 18);
    } else if (event.type === 'touchdown-rough') {
      banner('Rough field landing! Get her rolling and climb out', 3.8);
      audio.touchdown(true);
    } else if (event.type === 'crashed') audio.crash();
    else if (event.type === 'ditched') audio.splash();
    else if (event.type === 'overspeed') audio.warning();
  }
  for (const happening of happenings) {
    if (happening.type === 'gate') {
      popup(happening.centre ? `+${happening.points}  CENTRE!` : `+${happening.points}  RING ${happening.flown}/${happening.total}`);
      audio.gate(happening.centre);
      if (happening.flown < happening.total) banner(`Ring ${happening.flown} of ${happening.total} — next ring lit teal`, 2.6);
    } else if (happening.type === 'all-gates') {
      banner(happening.message, 5);
    } else if (happening.type === 'near-miss') {
      banner(happening.message, 3.2);
      audio.nearMiss();
    } else if (happening.type === 'engine-out') {
      banner(happening.message, 4.5);
      audio.warning();
    }
  }
}

// ---- one physics tick ----------------------------------------------------------------

function tick(dt) {
  const plane = game.plane;
  const mission = game.sortie.mission;
  const input = inputDevice.poll(dt);
  const gust = Math.sin(game.time * 0.9) * 0.6 + Math.sin(game.time * 2.37 + 1.3) * 0.4;
  const env = {
    windX: mission.wind.x + gust * mission.wind.gust,
    windZ: mission.wind.z + Math.cos(game.time * 0.73) * mission.wind.gust * 0.6,
  };
  const prev = { x: plane.x, y: plane.y, z: plane.z };
  const events = stepFlight(plane, input, dt, env);
  const happenings = updateSortie(game.sortie, plane, prev, dt, events);
  handleHappenings(happenings, events);
  if (plane.stalled && game.time > game.stallHornAt) {
    audio.stallHorn();
    game.stallHornAt = game.time + 0.55;
  }
  audio.setEngine(plane.throttle, plane.speed, game.sortie.status === 'flying' || plane.speed > 1);
  if (game.sortie.status !== 'flying') {
    game.endTimer += dt;
    if (game.endTimer > 1.7 && game.mode === 'flying') {
      game.mode = 'debrief';
      audio.setEngine(0, 0, false);
      if (game.sortie.status === 'won') audio.win();
      else audio.lose();
    }
  }
}

// ---- deterministic screenshot scenes (?shot=cover|cockpit|ring|landing|title) --------
// Each scene parks the aeroplane in a composed moment of a real sortie — same
// renderer, same HUD, frozen clock — so the screenshots are honest renders.

function setupShot(name) {
  game.shot = name;
  const mission = MISSIONS[0];
  game.sortie = createSortie(mission);
  game.mode = 'flying';
  game.time = 14.25;
  const scenes = {
    cover: {
      plane: { x: -462, y: 191, z: -1772, heading: -0.79, pitch: 0.035, roll: -0.34, speed: 57, throttle: 0.68, fuel: 84, onGround: false },
      gateIndex: 1, score: 720, sortieTime: 78, banner: 'Ring 1 of 6 — next ring lit teal',
    },
    cockpit: {
      plane: { x: -400, y: 192, z: -1690, heading: -0.79, pitch: 0.02, roll: -0.22, speed: 55, throttle: 0.64, fuel: 81, onGround: false },
      gateIndex: 1, score: 720, sortieTime: 84, cockpit: true,
    },
    ring: {
      plane: { x: -645, y: 174, z: 1108, heading: 2.41, pitch: 0.01, roll: 0.27, speed: 54, throttle: 0.6, fuel: 57, onGround: false },
      gateIndex: 4, score: 2980, sortieTime: 196, popup: '+690  CENTRE!',
    },
    landing: {
      plane: { x: -12, y: 43, z: 902, heading: 0.012, pitch: -0.055, roll: 0.045, speed: 34, throttle: 0.27, fuel: 36, onGround: false },
      gateIndex: 6, score: 4310, sortieTime: 274, flaps: true, banner: 'Mail delivered — bring her home to Lantern Field 36',
    },
  };
  const scene = scenes[name];
  if (!scene) { toTitle(); game.shot = 'title'; return; }
  game.plane = createPlane(scene.plane);
  game.plane.propAngle = scene.cockpit ? 0.14 : 0.65;
  game.plane.airborneOnce = true;
  game.plane.flaps = !!scene.flaps;
  game.plane.vy = scene.plane.speed * Math.sin(scene.plane.pitch);
  game.sortie.gateIndex = scene.gateIndex;
  game.sortie.score = scene.score;
  game.sortie.time = scene.sortieTime;
  game.cockpit = !!scene.cockpit;
  if (scene.banner) banner(scene.banner, 60);
  if (scene.popup) game.popup = { text: scene.popup, started: game.time - 0.45, until: game.time + 60 };
  game.camHeading = game.plane.heading;
  game.camPitch = clamp(game.plane.pitch * 0.5 - 0.1, -0.5, 0.42);
  game.camPos = null;
  chaseCamera(10); // settle the chase camera exactly behind her
}

// ---- input wiring -----------------------------------------------------------------------

function onAction(action) {
  audio.ensure();
  if (game.shot) return;
  if (action.startsWith('mission-')) {
    const index = Number(action.slice(-1));
    if (game.mode === 'title') {
      if (game.selected === index) startSortie(index);
      else { game.selected = index; game.sortie = createSortie(MISSIONS[index]); audio.click(); }
    }
    return;
  }
  switch (action) {
    case 'confirm':
      if (game.mode === 'title') startSortie(game.selected);
      else if (game.mode === 'debrief') startSortie(game.selected);
      break;
    case 'flaps':
      if (game.mode === 'flying') {
        game.plane.flaps = !game.plane.flaps;
        banner(game.plane.flaps ? 'Flaps down — slower stall, more drag' : 'Flaps up', 1.8);
        audio.click();
      }
      break;
    case 'view':
      if (game.mode === 'flying') { game.cockpit = !game.cockpit; audio.click(); }
      break;
    case 'pause':
    case 'help':
      if (game.mode === 'flying') game.mode = 'paused';
      else if (game.mode === 'paused') game.mode = 'flying';
      break;
    case 'mute': {
      const muted = audio.toggleMute();
      banner(muted ? 'Sound off' : 'Sound on', 1.6);
      break;
    }
    case 'restart':
      if (game.mode === 'flying' || game.mode === 'paused' || game.mode === 'debrief') startSortie(game.selected);
      break;
    default:
      break;
  }
}

function onPointer(kind, point) {
  audio.ensure();
  if (game.shot) return;
  const inside = (rect) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
  if (kind === 'move') {
    if (game.mode === 'title') {
      const found = titleButtons().findIndex(inside);
      game.hover = found >= 0 ? found : null;
      if (found >= 0 && found !== game.selected) {
        game.selected = found;
        game.sortie = createSortie(MISSIONS[found]);
      }
    } else if (game.mode === 'debrief') {
      const found = debriefButtons().find(inside);
      game.hover = found ? found.action : null;
    }
  } else if (kind === 'down') {
    if (game.mode === 'title') {
      const found = titleButtons().find(inside);
      if (found) startSortie(found.mission);
    } else if (game.mode === 'debrief') {
      const found = debriefButtons().find(inside);
      if (found?.action === 'again') startSortie(game.selected);
      else if (found?.action === 'menu') toTitle();
    }
  }
}

const inputDevice = new PilotInput(canvas, onAction, onPointer);

// ---- render + main loop ---------------------------------------------------------------------

function render(dt) {
  let cam;
  if (game.mode === 'title') cam = titleCamera();
  else if (game.cockpit) cam = cockpitCamera();
  else cam = chaseCamera(game.shot ? 0 : dt);
  renderWorld(ctx, {
    cam,
    palette: palette(),
    scenery,
    sortie: game.sortie,
    plane: game.plane,
    time: game.time,
    drawAircraft: () => {
      if (!game.cockpit || game.mode === 'title') drawAircraft(ctx, cam, game.plane, palette());
    },
  });
  if (game.mode === 'title') {
    drawTitle(ctx, MISSIONS, game.selected, game.hover, game.time);
    return;
  }
  if (game.cockpit) drawCockpitFrame(ctx, game.plane, palette(), game.time);
  drawHud(ctx, {
    cam,
    plane: game.plane,
    sortie: game.sortie,
    time: game.time,
    cockpit: game.cockpit,
    banner: game.banner,
    bannerUntil: game.bannerUntil,
    popup: game.popup,
  });
  if (game.mode === 'paused') drawPause(ctx);
  if (game.mode === 'debrief') drawDebrief(ctx, game.sortie, game.plane, game.hover);
}

let lastTimestamp = performance.now();
let accumulator = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - lastTimestamp) / 1000, 0, 0.06);
  lastTimestamp = now;
  if (game.shot) {
    render(0);
    return;
  }
  game.time += dt;
  if (game.mode === 'flying') {
    accumulator += dt;
    const step = 1 / 120;
    let guard = 0;
    while (accumulator >= step && guard++ < 14) {
      tick(step);
      accumulator -= step;
    }
  } else if (game.mode === 'title') {
    game.plane.propAngle += dt * 7;
  }
  render(dt);
}

const shotName = new URLSearchParams(window.location.search).get('shot');
if (shotName) setupShot(shotName);
else toTitle();
requestAnimationFrame(frame);

// A small handle for play-testing in the console; not used by the game itself.
window.LanternCoast = { game, startSortie, MISSIONS };
void RUNWAY;
