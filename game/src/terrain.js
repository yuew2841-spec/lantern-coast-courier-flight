// The Lantern Coast itself: an analytic height field (sea to the west, a flat
// airfield plain, a village, then rising hills and a ridge of wind turbines to
// the east) plus the deterministic placement of every tree, house and boat.
// No DOM here — physics and the Node tests read the same ground the renderer draws.

import { RUNWAY, clamp, lerp, smoothstep, seededRandom, hash01 } from './config.js';

export const VILLAGE = { x: 560, z: 720, radius: 340, elevation: 27 };
export const LIGHTHOUSE = { x: -560, z: -1500, elevation: 9 };

// Where the shoreline sits for a given northing; the coast bends in two bays.
export function shorelineX(z) {
  return -640 + 190 * Math.sin(z * 0.00085) + 95 * Math.sin(z * 0.0021 + 1.7);
}

function rawHeight(x, z) {
  const inland = x - shorelineX(z); // metres east of the waterline
  if (inland < 0) {
    // Seabed falling away westward, with a sand bar off the north bay.
    const bar = 7 * Math.exp(-(((x + 1150) / 420) ** 2 + ((z + 1750) / 520) ** 2));
    return Math.max(-46, inland * 0.035) + bar;
  }
  let h = 7 + 30 * (1 - Math.exp(-inland / 620));
  // Rolling farmland undulation, growing as you leave the shore.
  const roll = smoothstep(0, 900, inland);
  h += roll * (11 * Math.sin(x * 0.0038 + Math.sin(z * 0.0026) * 2.1) * Math.cos(z * 0.0031)
    + 6 * Math.sin(x * 0.0091 + z * 0.0052));
  // The eastern ridge: the big readable landmark of the coast.
  const ridge = smoothstep(250, 2100, x);
  h += ridge * 215 * (0.8 + 0.3 * Math.sin(x * 0.00135 + 2.0) * Math.cos(z * 0.00112 + 0.6));
  h += ridge * 46 * Math.sin(x * 0.0042 - z * 0.0028);
  // Headlands closing the chart to the north and south.
  h += smoothstep(-2300, -3600, z) * 150 * (0.6 + 0.4 * Math.sin(x * 0.0016));
  h += smoothstep(2400, 3700, z) * 120 * (0.6 + 0.4 * Math.cos(x * 0.0014 + 1.2));
  return h;
}

// Distance outside a rounded rectangle, 0 when inside it.
function rectOutside(x, z, cx, cz, halfW, halfL) {
  const dx = Math.max(Math.abs(x - cx) - halfW, 0);
  const dz = Math.max(Math.abs(z - cz) - halfL, 0);
  return Math.hypot(dx, dz);
}

export function terrainHeight(x, z) {
  let h = rawHeight(x, z);
  // The airfield plain is graded flat around the runway and its apron.
  const fieldBlend = 1 - smoothstep(0, 430, rectOutside(x, z, RUNWAY.x + 40, 0, 300, 760));
  h = lerp(h, RUNWAY.elevation, fieldBlend);
  // The village sits on its own gentle shelf.
  const villageBlend = 1 - smoothstep(0, 380, Math.hypot(x - VILLAGE.x, z - VILLAGE.z) - VILLAGE.radius);
  h = lerp(h, VILLAGE.elevation, villageBlend * 0.92);
  // A rocky knoll carries the lighthouse clear of the surf.
  const lightBlend = 1 - smoothstep(0, 190, Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) - 70);
  h = lerp(h, LIGHTHOUSE.elevation, lightBlend);
  return h;
}

// Surface the wheels would meet: water is a surface too, at sea level.
export function surfaceHeight(x, z) {
  return Math.max(terrainHeight(x, z), 0);
}
export function isWater(x, z) {
  return terrainHeight(x, z) < 0.4;
}
export function onRunway(x, z) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 && z >= RUNWAY.zMin && z <= RUNWAY.zMax;
}
// Steepness 0..1 from a cheap finite difference, for colouring and rough landings.
export function terrainSlope(x, z) {
  const e = 14;
  const dx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const dz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return clamp(Math.hypot(dx, dz) / (2 * e) / 1.15, 0, 1);
}

// Base (unlit) colour of a patch of ground, as [r,g,b] 0..255.
export function biomeColour(x, z, height, slope) {
  const patch = hash01(Math.floor(x / 215) * 57 + Math.floor(z / 215) * 131);
  const grain = hash01(Math.floor(x / 37) * 17 + Math.floor(z / 37) * 29);
  let rgb;
  if (height < 0.4) rgb = [38, 96, 128]; // open water (renderer adds the sun glitter)
  else if (height < 3.2) rgb = [216, 188, 138]; // wet sand
  else if (height < 7) rgb = [196, 178, 118]; // dry beach grass
  else if (slope > 0.62) rgb = [122, 106, 92]; // bare rock
  else if (height > 238) rgb = [214, 208, 196]; // pale summit stone
  else if (height > 150) rgb = patch > 0.5 ? [86, 112, 70] : [104, 124, 74]; // high pasture
  else if (patch > 0.78) rgb = [166, 148, 92]; // harvested gold field
  else if (patch > 0.58) rgb = [118, 148, 84]; // young crop
  else if (patch > 0.34) rgb = [84, 130, 72]; // meadow
  else rgb = [64, 110, 66]; // deep green / woodland floor
  const shade = 0.95 + grain * 0.1;
  return [rgb[0] * shade, rgb[1] * shade, rgb[2] * shade];
}

// ---- Scenery placement (built once, identical every run) --------------------

function scatterTrees(rand) {
  const trees = [];
  let guard = 0;
  while (trees.length < 1150 && guard++ < 14000) {
    const x = -520 + rand() * 3400;
    const z = -3400 + rand() * 6800;
    const h = terrainHeight(x, z);
    if (h < 6 || h > 185) continue;
    if (terrainSlope(x, z) > 0.55) continue;
    if (rectOutside(x, z, RUNWAY.x, 0, 190, 620) < 90) continue; // keep the strip clear
    if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 250) continue;
    const woodland = hash01(Math.floor(x / 420) * 31 + Math.floor(z / 420) * 47);
    if (rand() > 0.25 + woodland * 0.75) continue; // clump into woods, leave fields open
    trees.push({ x, z, y: h, size: 7 + rand() * 8, tone: rand(), pine: rand() > 0.42 });
  }
  return trees;
}

function villageHouses(rand) {
  const houses = [];
  // Two lanes of cottages with lit windows, a chapel with a spire, a harbour row.
  for (let i = 0; i < 30; i++) {
    const lane = i % 2 === 0 ? -70 : 80;
    const along = -260 + Math.floor(i / 2) * 38 + rand() * 14;
    const x = VILLAGE.x + lane + (rand() - 0.5) * 46;
    const z = VILLAGE.z + along;
    houses.push({ x, z, y: terrainHeight(x, z), w: 13 + rand() * 7, d: 11 + rand() * 6,
      h: 7 + rand() * 4, roof: rand(), wall: rand(), turn: (rand() - 0.5) * 0.5 });
  }
  for (let i = 0; i < 9; i++) { // scattered farmsteads inland
    const x = 250 + rand() * 1500;
    const z = -2600 + rand() * 5200;
    const h = terrainHeight(x, z);
    if (h < 8 || h > 140 || rectOutside(x, z, RUNWAY.x, 0, 320, 760) < 160) continue;
    houses.push({ x, z, y: h, w: 16, d: 12, h: 8, roof: rand(), wall: rand(), turn: rand() * 3 });
  }
  return houses;
}

function harbourBoats(rand) {
  const boats = [];
  for (let i = 0; i < 16; i++) {
    const z = -3000 + rand() * 6000;
    const x = shorelineX(z) - 260 - rand() * 1500;
    boats.push({ x, z, heading: rand() * Math.PI * 2, size: 9 + rand() * 9, tone: rand() });
  }
  return boats;
}

function ridgeTurbines() {
  const turbines = [];
  for (let i = 0; i < 6; i++) {
    const x = 1750 + i * 130;
    const z = -1500 + i * 560;
    turbines.push({ x, z, y: terrainHeight(x, z), phase: i * 1.37 });
  }
  return turbines;
}

export function buildScenery() {
  const rand = seededRandom(20261219);
  return {
    trees: scatterTrees(rand),
    houses: villageHouses(rand),
    boats: harbourBoats(rand),
    turbines: ridgeTurbines(),
    lighthouse: { ...LIGHTHOUSE },
    chapel: { x: VILLAGE.x + 6, z: VILLAGE.z - 40, y: terrainHeight(VILLAGE.x + 6, VILLAGE.z - 40) },
    hangars: [
      { x: 150, z: 300, y: RUNWAY.elevation, w: 64, d: 44, h: 17 },
      { x: 158, z: 180, y: RUNWAY.elevation, w: 52, d: 38, h: 14 },
      { x: -140, z: 390, y: RUNWAY.elevation, w: 44, d: 34, h: 12 },
    ],
    tower: { x: 118, z: -60, y: RUNWAY.elevation },
  };
}
