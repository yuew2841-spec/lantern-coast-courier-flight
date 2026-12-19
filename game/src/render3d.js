// Software 3D renderer on a 2D canvas: painter-sorted height-field terrain,
// faceted sea, a lit runway, glowing harbour rings and every cottage, tree,
// boat and turbine on the coast. No libraries, no images — geometry and
// gradients only, so the whole world is in these files.

import { VIEW, RUNWAY, clamp, lerp, hash01 } from './config.js';
import { terrainHeight, biomeColour, shorelineX, VILLAGE } from './terrain.js';
import { approachGuidance } from './missions.js';

export const PALETTES = {
  dusk: {
    skyTop: '#2e4a7a', skyMid: '#7d7fae', skyLow: '#e8956d', horizon: '#f7b267',
    fog: [232, 160, 116], sunAzimuth: -1.42, sunElevation: 0.15, sunColour: '#ffd9a0',
    ambient: [1.02, 0.92, 0.82], light: 0.85, stars: 0.25, lampGlow: 0.85, sea: [46, 104, 138],
  },
  stormdusk: {
    skyTop: '#26324e', skyMid: '#5d6478', skyLow: '#b07a63', horizon: '#cf8a5e',
    fog: [168, 132, 112], sunAzimuth: -1.58, sunElevation: 0.1, sunColour: '#f2c184',
    ambient: [0.82, 0.8, 0.8], light: 0.62, stars: 0.1, lampGlow: 1, sea: [36, 82, 108],
  },
  night: {
    skyTop: '#060d24', skyMid: '#12244a', skyLow: '#274069', horizon: '#3d5a80',
    fog: [38, 58, 92], sunAzimuth: 0.7, sunElevation: 0.62, sunColour: '#e8efff',
    ambient: [0.42, 0.5, 0.68], light: 0.34, stars: 1, lampGlow: 1.25, sea: [18, 44, 76],
  },
};

export function makeCamera(x, y, z, heading, pitch, roll) {
  const cp = Math.cos(pitch);
  const forward = [Math.sin(heading) * cp, Math.sin(pitch), -Math.cos(heading) * cp];
  const right0 = [Math.cos(heading), 0, Math.sin(heading)];
  const up0 = [
    right0[1] * forward[2] - right0[2] * forward[1],
    right0[2] * forward[0] - right0[0] * forward[2],
    right0[0] * forward[1] - right0[1] * forward[0],
  ];
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const right = right0.map((v, i) => v * cr - up0[i] * sr);
  const up = right0.map((v, i) => v * sr + up0[i] * cr);
  return { x, y, z, heading, pitch, roll, forward, right, up };
}

// World point -> camera space [right, up, depth]. Depth <= 0 is behind us.
export function toCamera(cam, x, y, z) {
  const dx = x - cam.x;
  const dy = y - cam.y;
  const dz = z - cam.z;
  return [
    dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2],
    dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2],
    dx * cam.forward[0] + dy * cam.forward[1] + dz * cam.forward[2],
  ];
}
export function project(camPoint) {
  const [cx, cy, cz] = camPoint;
  return [VIEW.width / 2 + (VIEW.focal * cx) / cz, VIEW.height / 2 - (VIEW.focal * cy) / cz, cz];
}
export function projectWorld(cam, x, y, z) {
  const c = toCamera(cam, x, y, z);
  return c[2] > VIEW.nearPlane ? project(c) : null;
}

// Clip a camera-space polygon against the near plane, then fill it.
export function fillCameraPolygon(ctx, points, fill, stroke = null) {
  let poly = points;
  const clipped = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const aIn = a[2] >= VIEW.nearPlane;
    const bIn = b[2] >= VIEW.nearPlane;
    if (aIn) clipped.push(a);
    if (aIn !== bIn) {
      const t = (VIEW.nearPlane - a[2]) / (b[2] - a[2]);
      clipped.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, VIEW.nearPlane]);
    }
  }
  poly = clipped;
  if (poly.length < 3) return false;
  ctx.beginPath();
  poly.forEach((p, i) => {
    const s = project(p);
    if (i === 0) ctx.moveTo(s[0], s[1]);
    else ctx.lineTo(s[0], s[1]);
  });
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  return true;
}
export function fillWorldPolygon(ctx, cam, points, fill, stroke = null) {
  return fillCameraPolygon(ctx, points.map((p) => toCamera(cam, p[0], p[1], p[2])), fill, stroke);
}

const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
function fogged(colour, depth, palette, lit = 1) {
  const f = 1 - Math.exp(-Math.max(0, depth) / 1650);
  return rgb([
    lerp(colour[0] * palette.ambient[0] * lit, palette.fog[0], f),
    lerp(colour[1] * palette.ambient[1] * lit, palette.fog[1], f),
    lerp(colour[2] * palette.ambient[2] * lit, palette.fog[2], f),
  ]);
}
function sunDirection(palette) {
  const ce = Math.cos(palette.sunElevation);
  return [Math.sin(palette.sunAzimuth) * ce, Math.sin(palette.sunElevation), -Math.cos(palette.sunAzimuth) * ce];
}

// ---- sky, sun, stars, clouds ------------------------------------------------

function drawSky(ctx, cam, palette, time) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  grad.addColorStop(0, palette.skyTop);
  grad.addColorStop(0.42, palette.skyMid);
  grad.addColorStop(0.68, palette.skyLow);
  grad.addColorStop(0.8, palette.horizon);
  grad.addColorStop(1, palette.horizon);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  if (palette.stars > 0) {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 190; i++) {
      const az = hash01(i * 3 + 1) * Math.PI * 2;
      const el = 0.14 + hash01(i * 7 + 2) * 1.25;
      const dir = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
      const c = toCamera(cam, cam.x + dir[0] * 5000, cam.y + dir[1] * 5000, cam.z + dir[2] * 5000);
      if (c[2] <= 0) continue;
      const s = project(c);
      if (s[0] < 0 || s[0] > VIEW.width || s[1] < 0 || s[1] > VIEW.height * 0.72) continue;
      const twinkle = 0.55 + 0.45 * Math.sin(time * 2 + i * 1.7);
      ctx.globalAlpha = palette.stars * twinkle * clamp(1 - s[1] / (VIEW.height * 0.72), 0, 1);
      const r = hash01(i * 13) > 0.9 ? 1.9 : 1.1;
      ctx.fillRect(s[0], s[1], r, r);
    }
    ctx.globalAlpha = 1;
  }

  const sun = sunDirection(palette);
  const sc = toCamera(cam, cam.x + sun[0] * 5200, cam.y + sun[1] * 5200, cam.z + sun[2] * 5200);
  if (sc[2] > 0) {
    const s = project(sc);
    const glow = ctx.createRadialGradient(s[0], s[1], 4, s[0], s[1], 330);
    glow.addColorStop(0, palette.sunColour);
    glow.addColorStop(0.12, 'rgba(255,190,110,0.55)');
    glow.addColorStop(1, 'rgba(255,160,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(s[0] - 330, s[1] - 330, 660, 660);
    ctx.beginPath();
    ctx.arc(s[0], s[1], palette.stars > 0.6 ? 17 : 26, 0, Math.PI * 2);
    ctx.fillStyle = palette.sunColour;
    ctx.fill();
  }
}

const CLOUDS = Array.from({ length: 42 }, (_, i) => ({
  x: -3600 + hash01(i * 19 + 4) * 7600,
  y: 460 + hash01(i * 23 + 8) * 260,
  z: -3800 + hash01(i * 29 + 6) * 7600,
  size: 150 + hash01(i * 31 + 3) * 250,
  tone: hash01(i * 37 + 9),
}));

function drawClouds(ctx, cam, palette, time) {
  const items = [];
  for (const cloud of CLOUDS) {
    const drift = ((time * 4.5) % 8000);
    let x = cloud.x + drift;
    if (x > 4200) x -= 8400;
    const c = toCamera(cam, x, cloud.y, cloud.z);
    if (c[2] < 250 || c[2] > 6200) continue;
    items.push({ cloud, x, c });
  }
  items.sort((a, b) => b.c[2] - a.c[2]);
  for (const { cloud, x, c } of items) {
    const s = project(c);
    const w = (VIEW.focal * cloud.size) / c[2];
    if (s[0] < -w || s[0] > VIEW.width + w) continue;
    const warm = palette.stars > 0.6 ? 'rgba(70,90,140,' : cloud.tone > 0.5 ? 'rgba(255,214,188,' : 'rgba(242,218,205,';
    const alpha = clamp(0.85 - c[2] / 5200, 0.1, 0.42);
    ctx.fillStyle = `${warm}${alpha})`;
    for (let puff = 0; puff < 5; puff++) {
      const px = s[0] + (puff - 2) * w * 0.3;
      const py = s[1] + Math.sin(puff * 2.1 + cloud.tone * 9) * w * 0.045;
      const pr = w * (0.3 - Math.abs(puff - 2) * 0.045);
      ctx.beginPath();
      ctx.ellipse(px, py, pr, pr * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    void x;
  }
}

// ---- terrain and sea ---------------------------------------------------------

const GRID_STEP = 72;
const GRID_N = 66;
// The coast never moves, so grid heights are cached by lattice coordinate and
// reused frame after frame; only the projection is per-frame work.
const heightCache = new Map();
function gridHeight(gx, gz) {
  const key = gx * 100003 + gz;
  let h = heightCache.get(key);
  if (h === undefined) {
    if (heightCache.size > 90000) heightCache.clear();
    h = terrainHeight(gx * GRID_STEP, gz * GRID_STEP);
    heightCache.set(key, h);
  }
  return h;
}

function drawTerrain(ctx, cam, palette, time) {
  const aheadX = cam.x + Math.sin(cam.heading) * 760;
  const aheadZ = cam.z - Math.cos(cam.heading) * 760;
  const originGX = Math.round(aheadX / GRID_STEP) - GRID_N / 2;
  const originGZ = Math.round(aheadZ / GRID_STEP) - GRID_N / 2;
  const originX = originGX * GRID_STEP;
  const originZ = originGZ * GRID_STEP;
  const sun = sunDirection(palette);
  const heights = [];
  const camPts = [];
  for (let j = 0; j <= GRID_N; j++) {
    heights.push([]);
    camPts.push([]);
    for (let i = 0; i <= GRID_N; i++) {
      const x = originX + i * GRID_STEP;
      const z = originZ + j * GRID_STEP;
      const h = gridHeight(originGX + i, originGZ + j);
      heights[j].push(h);
      camPts[j].push(toCamera(cam, x, Math.max(h, 0), z));
    }
  }
  const quads = [];
  for (let j = 0; j < GRID_N; j++) {
    for (let i = 0; i < GRID_N; i++) {
      const corners = [camPts[j][i], camPts[j][i + 1], camPts[j + 1][i + 1], camPts[j + 1][i]];
      const depth = (corners[0][2] + corners[1][2] + corners[2][2] + corners[3][2]) / 4;
      if (depth < -GRID_STEP * 1.6 || depth > VIEW.farPlane) continue;
      if (corners.every((c) => c[2] < VIEW.nearPlane)) continue;
      quads.push({ i, j, corners, depth });
    }
  }
  quads.sort((a, b) => b.depth - a.depth);
  for (const quad of quads) {
    const { i, j } = quad;
    const x = originX + (i + 0.5) * GRID_STEP;
    const z = originZ + (j + 0.5) * GRID_STEP;
    const h00 = heights[j][i];
    const h10 = heights[j][i + 1];
    const h01 = heights[j + 1][i];
    const h11 = heights[j + 1][i + 1];
    const hAvg = (h00 + h10 + h01 + h11) / 4;
    const slopeX = (h10 + h11 - h00 - h01) / (2 * GRID_STEP);
    const slopeZ = (h01 + h11 - h00 - h10) / (2 * GRID_STEP);
    const slope = clamp(Math.hypot(slopeX, slopeZ) / 1.15, 0, 1);
    let colour;
    let lit = 1;
    if (hAvg < 0.4) {
      // Faceted sea with a glitter path toward the sun.
      const facet = hash01(Math.floor(x / GRID_STEP) * 41 + Math.floor(z / GRID_STEP) * 67);
      const glitter = facet > 0.95 ? (facet - 0.95) * 9 : 0;
      const wave = 0.975 + 0.04 * Math.sin(x * 0.012 + z * 0.009 + time * 0.7) + (facet - 0.5) * 0.035;
      colour = [
        palette.sea[0] * wave + glitter * 130,
        palette.sea[1] * wave + glitter * 105,
        palette.sea[2] * wave + glitter * 60,
      ];
      if (hAvg > -2.6) colour = [colour[0] + 52, colour[1] + 58, colour[2] + 44]; // foam shallows
    } else {
      colour = biomeColour(x, z, hAvg, slope);
      const inv = 1 / Math.hypot(slopeX, 1, slopeZ);
      const nDotL = clamp((-slopeX * sun[0] + sun[1] - slopeZ * sun[2]) * inv, 0, 1);
      lit = 0.62 + palette.light * nDotL * 0.75;
    }
    const fill = fogged(colour, quad.depth, palette, lit);
    fillCameraPolygon(ctx, quad.corners, fill, fill); // same-colour stroke seals hairline seams
  }
}

// ---- runway, lights, PAPI -----------------------------------------------------

function glowDot(ctx, cam, x, y, z, radius, colour, alpha = 1) {
  const s = projectWorld(cam, x, y, z);
  if (!s) return;
  const r = clamp((VIEW.focal * radius) / s[2], 1.1, 7);
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(s[0], s[1], r * 2.6, 0, Math.PI * 2);
  ctx.fillStyle = colour;
  ctx.globalAlpha = alpha * 0.22;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(s[0], s[1], r, 0, Math.PI * 2);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#fff6e0';
  ctx.fill();
  ctx.globalAlpha = 1;
}

// Painted runway number as flat segment quads, readable on final approach.
function drawRunwayNumber(ctx, cam, palette) {
  const digits = { '3': [1, 0, 1, 1, 0, 1, 1], '6': [1, 1, 1, 1, 1, 0, 1] };
  const segRect = [
    [0, 0, 1, 0.16], [0, 0, 0.16, 0.5], [0.84, 0, 0.16, 0.5], [0, 0.42, 1, 0.16],
    [0, 0.5, 0.16, 0.5], [0.84, 0.5, 0.16, 0.5], [0, 0.84, 1, 0.16],
  ];
  const paint = fogged([238, 238, 232], 600, palette);
  '36'.split('').forEach((digit, di) => {
    const baseX = RUNWAY.x - 17 + di * 19;
    const baseZ = RUNWAY.zMax - 118;
    digits[digit].forEach((on, si) => {
      if (!on) return;
      const [sx, sy, sw, sh] = segRect[si];
      const x0 = baseX + sx * 15;
      const x1 = baseX + (sx + sw) * 15;
      const z0 = baseZ - sy * 34;
      const z1 = baseZ - (sy + sh) * 34;
      const y = RUNWAY.elevation + 0.22;
      fillWorldPolygon(ctx, cam, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], paint);
    });
  });
}

function drawRunway(ctx, cam, palette, plane, time) {
  const y = RUNWAY.elevation + 0.14;
  const half = RUNWAY.width / 2;
  const depth = Math.hypot(cam.x - RUNWAY.x, cam.z);
  // Grass shoulder, then asphalt.
  fillWorldPolygon(ctx, cam, [
    [RUNWAY.x - half - 26, y - 0.05, RUNWAY.zMin - 40], [RUNWAY.x + half + 26, y - 0.05, RUNWAY.zMin - 40],
    [RUNWAY.x + half + 26, y - 0.05, RUNWAY.zMax + 40], [RUNWAY.x - half - 26, y - 0.05, RUNWAY.zMax + 40],
  ], fogged([86, 112, 62], depth, palette));
  fillWorldPolygon(ctx, cam, [
    [RUNWAY.x - half, y, RUNWAY.zMin], [RUNWAY.x + half, y, RUNWAY.zMin],
    [RUNWAY.x + half, y, RUNWAY.zMax], [RUNWAY.x - half, y, RUNWAY.zMax],
  ], fogged([52, 54, 60], depth, palette));
  const paint = fogged([240, 240, 234], depth, palette);
  // Edge stripes and centreline dashes.
  for (const side of [-1, 1]) {
    fillWorldPolygon(ctx, cam, [
      [RUNWAY.x + side * (half - 2.4), y + 0.05, RUNWAY.zMin + 8], [RUNWAY.x + side * (half - 1.2), y + 0.05, RUNWAY.zMin + 8],
      [RUNWAY.x + side * (half - 1.2), y + 0.05, RUNWAY.zMax - 8], [RUNWAY.x + side * (half - 2.4), y + 0.05, RUNWAY.zMax - 8],
    ], paint);
  }
  for (let z = RUNWAY.zMin + 90; z < RUNWAY.zMax - 130; z += 64) {
    fillWorldPolygon(ctx, cam, [
      [RUNWAY.x - 1.1, y + 0.06, z], [RUNWAY.x + 1.1, y + 0.06, z],
      [RUNWAY.x + 1.1, y + 0.06, z + 34], [RUNWAY.x - 1.1, y + 0.06, z + 34],
    ], paint);
  }
  // Threshold piano keys at both ends.
  for (const endZ of [RUNWAY.zMax - 6, RUNWAY.zMin + 6]) {
    const dir = endZ > 0 ? -1 : 1;
    for (let i = 0; i < 8; i++) {
      const x = RUNWAY.x - half + 5 + i * 6.6;
      fillWorldPolygon(ctx, cam, [
        [x, y + 0.06, endZ], [x + 3.4, y + 0.06, endZ],
        [x + 3.4, y + 0.06, endZ + dir * 42], [x, y + 0.06, endZ + dir * 42],
      ], paint);
    }
  }
  drawRunwayNumber(ctx, cam, palette);
  // Aiming-point bars.
  for (const side of [-1, 1]) {
    fillWorldPolygon(ctx, cam, [
      [RUNWAY.x + side * 13 - 3, y + 0.06, RUNWAY.zMax - 205], [RUNWAY.x + side * 13 + 3, y + 0.06, RUNWAY.zMax - 205],
      [RUNWAY.x + side * 13 + 3, y + 0.06, RUNWAY.zMax - 150], [RUNWAY.x + side * 13 - 3, y + 0.06, RUNWAY.zMax - 150],
    ], paint);
  }
  // Edge, threshold and approach lights — the strip reads from miles out.
  const glow = palette.lampGlow;
  for (let z = RUNWAY.zMin; z <= RUNWAY.zMax; z += 75) {
    glowDot(ctx, cam, RUNWAY.x - half - 4, y + 1.1, z, 0.85, '#ffb85e', 0.95 * glow);
    glowDot(ctx, cam, RUNWAY.x + half + 4, y + 1.1, z, 0.85, '#ffb85e', 0.95 * glow);
  }
  for (let i = 0; i < 7; i++) {
    const x = RUNWAY.x - half + i * (RUNWAY.width / 6);
    glowDot(ctx, cam, x, y + 1, RUNWAY.zMax + 3, 0.8, '#5eff9a', glow);
    glowDot(ctx, cam, x, y + 1, RUNWAY.zMin - 3, 0.8, '#ff6a5e', glow);
  }
  for (let i = 1; i <= 7; i++) {
    const z = RUNWAY.zMax + i * 95;
    const flash = (time * 1.6 - i * 0.16) % 1.6 < 0.24 ? 1.5 : 0.75;
    glowDot(ctx, cam, RUNWAY.x, terrainHeight(RUNWAY.x, z) + 3.4, z, 0.9, '#ffffff', flash * glow);
    glowDot(ctx, cam, RUNWAY.x - 13, terrainHeight(RUNWAY.x - 13, z) + 3, z, 0.6, '#ffd98f', 0.8 * glow);
    glowDot(ctx, cam, RUNWAY.x + 13, terrainHeight(RUNWAY.x + 13, z) + 3, z, 0.6, '#ffd98f', 0.8 * glow);
  }
  // PAPI: four lamps beside the aiming point; two red, two white is on slope.
  const guidance = approachGuidance(plane);
  for (let i = 0; i < 4; i++) {
    const x = RUNWAY.x - half - 17 - i * 7;
    const z = RUNWAY.zMax - 178;
    const red = i < guidance.redLamps;
    fillWorldPolygon(ctx, cam, [
      [x - 2.6, y, z], [x + 2.6, y, z], [x + 2.6, y + 1.8, z], [x - 2.6, y + 1.8, z],
    ], '#20262e');
    glowDot(ctx, cam, x, y + 2.3, z, 1.15, red ? '#ff5040' : '#ffffff', glow);
  }
}

// ---- harbour rings --------------------------------------------------------------

function drawGate(ctx, cam, gate, state, palette, time) {
  const centre = toCamera(cam, gate.x, gate.y, gate.z);
  if (centre[2] < -gate.radius * 2) return;
  const right = [Math.cos(gate.heading), 0, Math.sin(gate.heading)];
  const points = [];
  const segments = 36;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    points.push([
      gate.x + right[0] * Math.cos(a) * gate.radius,
      gate.y + Math.sin(a) * gate.radius,
      gate.z + right[2] * Math.cos(a) * gate.radius,
    ]);
  }
  const colours = {
    current: ['#ffd166', 'rgba(255,180,70,'],
    next: ['#5fe3d0', 'rgba(80,220,200,'],
    done: ['#7fe8a8', 'rgba(110,230,160,'],
    future: ['#9fb8cc', 'rgba(150,180,205,'],
  }[state];
  const pulse = state === 'current' ? 0.82 + 0.18 * Math.sin(time * 4.2) : 1;
  const widthScale = clamp((VIEW.focal * 2.6) / Math.max(centre[2], 60), 1.6, 17);
  const screen = points.map((p) => {
    const c = toCamera(cam, p[0], p[1], p[2]);
    return c[2] > VIEW.nearPlane ? project(c) : null;
  });
  // Faint membrane so the opening reads as a target, not just an outline.
  if (screen.every(Boolean) && state !== 'done') {
    ctx.beginPath();
    screen.forEach((s, i) => (i === 0 ? ctx.moveTo(s[0], s[1]) : ctx.lineTo(s[0], s[1])));
    ctx.closePath();
    ctx.fillStyle = `${colours[1]}${state === 'current' ? 0.1 : 0.045})`;
    ctx.fill();
  }
  for (const pass of [[3.4, 0.16], [1.7, 0.4], [1, 0.98]]) {
    ctx.beginPath();
    let pen = false;
    for (const s of screen) {
      if (!s) { pen = false; continue; }
      if (!pen) { ctx.moveTo(s[0], s[1]); pen = true; }
      else ctx.lineTo(s[0], s[1]);
    }
    ctx.strokeStyle = pass[0] === 1 ? colours[0] : `${colours[1]}${pass[1] * pulse})`;
    ctx.lineWidth = widthScale * pass[0];
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  // Lantern bulbs strung around the ring, and two hanging below it.
  for (let i = 0; i < 12; i++) {
    const p = points[Math.floor((i / 12) * segments)];
    glowDot(ctx, cam, p[0], p[1], p[2], 1.5, colours[0], (state === 'future' ? 0.4 : 0.95) * palette.lampGlow);
  }
  if (state === 'current') {
    // Chevron at the crown pointing the way through.
    const top = projectWorld(cam, gate.x, gate.y + gate.radius + 9, gate.z);
    if (top) {
      const s = clamp((VIEW.focal * 7) / Math.max(centre[2], 80), 7, 34);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.moveTo(top[0] - s, top[1] - s * 0.5);
      ctx.lineTo(top[0] + s, top[1] - s * 0.5);
      ctx.lineTo(top[0], top[1] + s * 0.75);
      ctx.closePath();
      ctx.fill();
    }
  }
}

// ---- buildings and scenery props -------------------------------------------------

function boxFaces(x, y, z, w, d, h, turn = 0) {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const corner = (lx, ly, lz) => [x + lx * c - lz * s, y + ly, z + lx * s + lz * c];
  const hw = w / 2;
  const hd = d / 2;
  return {
    corner,
    faces: [
      [corner(-hw, 0, hd), corner(hw, 0, hd), corner(hw, h, hd), corner(-hw, h, hd)], // south
      [corner(hw, 0, -hd), corner(-hw, 0, -hd), corner(-hw, h, -hd), corner(hw, h, -hd)], // north
      [corner(hw, 0, hd), corner(hw, 0, -hd), corner(hw, h, -hd), corner(hw, h, hd)], // east
      [corner(-hw, 0, -hd), corner(-hw, 0, hd), corner(-hw, h, hd), corner(-hw, h, -hd)], // west
    ],
  };
}

function drawHouse(ctx, cam, house, palette, depth) {
  const walls = [[238, 226, 205], [232, 205, 178], [214, 222, 228], [240, 214, 196]][Math.floor(house.wall * 4) % 4];
  const roofs = [[168, 74, 58], [96, 84, 92], [140, 62, 52], [74, 92, 104]][Math.floor(house.roof * 4) % 4];
  const { corner, faces } = boxFaces(house.x, house.y - 1, house.z, house.w, house.d, house.h, house.turn);
  faces.forEach((face, i) => fillWorldPolygon(ctx, cam, face, fogged(walls, depth, palette, i % 2 ? 0.78 : 1)));
  const ridge = house.h + house.w * 0.34;
  const roofFaces = [
    [corner(-house.w / 2 - 1, house.h, house.d / 2 + 1), corner(house.w / 2 + 1, house.h, house.d / 2 + 1),
      corner(house.w / 2 + 1, ridge, 0), corner(-house.w / 2 - 1, ridge, 0)],
    [corner(house.w / 2 + 1, house.h, -house.d / 2 - 1), corner(-house.w / 2 - 1, house.h, -house.d / 2 - 1),
      corner(-house.w / 2 - 1, ridge, 0), corner(house.w / 2 + 1, ridge, 0)],
  ];
  roofFaces.forEach((face) => fillWorldPolygon(ctx, cam, face, fogged(roofs, depth, palette)));
  // Lit windows: the village is awake and expecting the mail.
  if (depth < 1900) {
    for (let i = 0; i < 3; i++) {
      const wx = house.x + (i - 1) * house.w * 0.28;
      glowDot(ctx, cam, wx, house.y + house.h * 0.52, house.z + house.d / 2 + 0.4, 0.85, '#ffc46e', 0.9 * palette.lampGlow);
    }
  }
}

function drawTree(ctx, cam, tree, palette, depth) {
  const base = projectWorld(cam, tree.x, tree.y, tree.z);
  const top = projectWorld(cam, tree.x, tree.y + tree.size * 1.9, tree.z);
  if (!base || !top) return;
  const hPx = Math.max(2, base[1] - top[1]);
  if (hPx < 2.2) return;
  const wPx = hPx * (tree.pine ? 0.34 : 0.52);
  const green = tree.pine ? [34, 84, 52] : [58, 118, 58];
  const tinted = [green[0] + tree.tone * 26, green[1] + tree.tone * 30, green[2]];
  ctx.strokeStyle = fogged([84, 62, 44], depth, palette);
  ctx.lineWidth = Math.max(1, wPx * 0.09);
  ctx.beginPath();
  ctx.moveTo(base[0], base[1]);
  ctx.lineTo(base[0], base[1] - hPx * 0.32);
  ctx.stroke();
  ctx.fillStyle = fogged(tinted, depth, palette);
  if (tree.pine) {
    for (let tier = 0; tier < 3; tier++) {
      const ty = base[1] - hPx * (0.24 + tier * 0.26);
      const tw = wPx * (1 - tier * 0.26);
      ctx.beginPath();
      ctx.moveTo(base[0] - tw, ty);
      ctx.lineTo(base[0] + tw, ty);
      ctx.lineTo(base[0], ty - hPx * 0.42);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    for (const [ox, oy, r] of [[0, 0.68, 0.52], [-0.34, 0.5, 0.38], [0.34, 0.52, 0.4]]) {
      ctx.beginPath();
      ctx.arc(base[0] + ox * wPx, base[1] - hPx * oy, wPx * r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawLighthouse(ctx, cam, spot, palette, depth, time) {
  const bands = 6;
  const height = 46;
  for (let i = 0; i < bands; i++) {
    const y0 = spot.y + (i * height) / bands;
    const y1 = spot.y + ((i + 1) * height) / bands;
    const r0 = 7.5 - i * 0.55;
    const r1 = 7.5 - (i + 1) * 0.55;
    const sides = 8;
    for (let s = 0; s < sides; s++) {
      const a0 = (s / sides) * Math.PI * 2;
      const a1 = ((s + 1) / sides) * Math.PI * 2;
      const shade = 0.72 + 0.28 * Math.cos(a0 - palette.sunAzimuth);
      const colour = i % 2 === 0 ? [238, 232, 220] : [196, 64, 52];
      fillWorldPolygon(ctx, cam, [
        [spot.x + Math.sin(a0) * r0, y0, spot.z + Math.cos(a0) * r0],
        [spot.x + Math.sin(a1) * r0, y0, spot.z + Math.cos(a1) * r0],
        [spot.x + Math.sin(a1) * r1, y1, spot.z + Math.cos(a1) * r1],
        [spot.x + Math.sin(a0) * r1, y1, spot.z + Math.cos(a0) * r1],
      ], fogged(colour, depth, palette, shade));
    }
  }
  const lampY = spot.y + height + 4;
  fillWorldPolygon(ctx, cam, [
    [spot.x - 5, spot.y + height, spot.z - 5], [spot.x + 5, spot.y + height, spot.z - 5],
    [spot.x + 5, spot.y + height, spot.z + 5], [spot.x - 5, spot.y + height, spot.z + 5],
  ], fogged([40, 44, 52], depth, palette));
  glowDot(ctx, cam, spot.x, lampY, spot.z, 2.6, '#ffe9b0', 1.3 * palette.lampGlow);
  // The rotating beam, sweeping the water.
  const beamAngle = time * 0.42;
  for (const flip of [0, Math.PI]) {
    const a = beamAngle + flip;
    const reach = 950;
    const tipX = spot.x + Math.sin(a) * reach;
    const tipZ = spot.z - Math.cos(a) * reach;
    const tipY = Math.max(6, lampY - 60);
    fillWorldPolygon(ctx, cam, [
      [spot.x, lampY, spot.z],
      [tipX + Math.cos(a) * 60, tipY, tipZ + Math.sin(a) * 60],
      [tipX - Math.cos(a) * 60, tipY, tipZ - Math.sin(a) * 60],
    ], `rgba(255,232,170,${0.13 * palette.lampGlow})`);
  }
}

function drawBoat(ctx, cam, boat, palette, depth, time) {
  const bob = Math.sin(time * 1.1 + boat.x * 0.01) * 0.5;
  const c = Math.cos(boat.heading);
  const s = Math.sin(boat.heading);
  const at = (lx, ly, lz) => [boat.x + lx * c - lz * s, bob + ly, boat.z + lx * s + lz * c];
  const L = boat.size;
  fillWorldPolygon(ctx, cam, [at(-L, 1.6, -2.4), at(L * 0.7, 1.6, -2.4), at(L, 2.6, 0), at(L * 0.7, 1.6, 2.4), at(-L, 1.6, 2.4)],
    fogged([boat.tone > 0.5 ? 176 : 120, 84, 66], depth, palette));
  const mastTop = projectWorld(cam, ...at(0, 13, 0));
  const mastBase = projectWorld(cam, ...at(0, 2, 0));
  if (mastTop && mastBase) {
    ctx.strokeStyle = fogged([70, 56, 44], depth, palette);
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(mastBase[0], mastBase[1]); ctx.lineTo(mastTop[0], mastTop[1]); ctx.stroke();
  }
  fillWorldPolygon(ctx, cam, [at(0.4, 12.4, 0), at(0.4, 3, 0), at(-L * 0.82, 3.4, 0)],
    fogged([244, 238, 224], depth, palette, 0.96));
  glowDot(ctx, cam, boat.x, bob + 4.5, boat.z, 0.7, '#ffc46e', 0.8 * palette.lampGlow);
}

function drawTurbine(ctx, cam, turbine, palette, depth, time) {
  const hubY = turbine.y + 62;
  const base = projectWorld(cam, turbine.x, turbine.y, turbine.z);
  const hub = projectWorld(cam, turbine.x, hubY, turbine.z);
  if (!base || !hub) return;
  ctx.strokeStyle = fogged([228, 232, 236], depth, palette);
  ctx.lineWidth = clamp((VIEW.focal * 1.6) / depth, 1, 6);
  ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(hub[0], hub[1]); ctx.stroke();
  const bladePx = (VIEW.focal * 30) / depth;
  ctx.lineWidth = clamp((VIEW.focal * 1.1) / depth, 1, 4.5);
  for (let i = 0; i < 3; i++) {
    const a = time * 1.5 + turbine.phase + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(hub[0], hub[1]);
    ctx.lineTo(hub[0] + Math.cos(a) * bladePx, hub[1] + Math.sin(a) * bladePx);
    ctx.stroke();
  }
  glowDot(ctx, cam, turbine.x, hubY + 3, turbine.z, 0.8, '#ff6a5e', 0.7 + 0.3 * Math.sin(time * 2.4));
}

function drawHangar(ctx, cam, hangar, palette, depth) {
  const { corner, faces } = boxFaces(hangar.x, hangar.y - 0.5, hangar.z, hangar.w, hangar.d, hangar.h * 0.62);
  faces.forEach((face, i) => fillWorldPolygon(ctx, cam, face, fogged([122, 138, 146], depth, palette, i % 2 ? 0.8 : 1)));
  const roofY = hangar.y + hangar.h;
  fillWorldPolygon(ctx, cam, [
    corner(-hangar.w / 2, hangar.h * 0.62, hangar.d / 2), corner(hangar.w / 2, hangar.h * 0.62, hangar.d / 2),
    [hangar.x + hangar.w / 2, roofY, hangar.z], [hangar.x - hangar.w / 2, roofY, hangar.z],
  ], fogged([88, 104, 116], depth, palette));
  fillWorldPolygon(ctx, cam, [
    corner(hangar.w / 2, hangar.h * 0.62, -hangar.d / 2), corner(-hangar.w / 2, hangar.h * 0.62, -hangar.d / 2),
    [hangar.x - hangar.w / 2, roofY, hangar.z], [hangar.x + hangar.w / 2, roofY, hangar.z],
  ], fogged([76, 92, 104], depth, palette));
  // The big door, facing the strip.
  fillWorldPolygon(ctx, cam, [
    [hangar.x - hangar.w / 2 - 0.3, hangar.y, hangar.z - hangar.d * 0.36],
    [hangar.x - hangar.w / 2 - 0.3, hangar.y, hangar.z + hangar.d * 0.36],
    [hangar.x - hangar.w / 2 - 0.3, hangar.y + hangar.h * 0.58, hangar.z + hangar.d * 0.36],
    [hangar.x - hangar.w / 2 - 0.3, hangar.y + hangar.h * 0.58, hangar.z - hangar.d * 0.36],
  ], fogged([64, 78, 90], depth, palette));
}

function drawScenery(ctx, cam, scenery, palette, time) {
  const items = [];
  const consider = (kind, obj, x, y, z, range) => {
    const c = toCamera(cam, x, y, z);
    if (c[2] > -80 && c[2] < range) items.push({ kind, obj, depth: c[2] });
  };
  for (const tree of scenery.trees) consider('tree', tree, tree.x, tree.y, tree.z, 2900);
  for (const house of scenery.houses) consider('house', house, house.x, house.y, house.z, 3600);
  for (const boat of scenery.boats) consider('boat', boat, boat.x, 4, boat.z, 3800);
  for (const turbine of scenery.turbines) consider('turbine', turbine, turbine.x, turbine.y + 40, turbine.z, 5200);
  for (const hangar of scenery.hangars) consider('hangar', hangar, hangar.x, hangar.y, hangar.z, 3400);
  consider('lighthouse', scenery.lighthouse, scenery.lighthouse.x, scenery.lighthouse.y + 24, scenery.lighthouse.z, 5200);
  consider('chapel', scenery.chapel, scenery.chapel.x, scenery.chapel.y + 12, scenery.chapel.z, 3600);
  consider('tower', scenery.tower, scenery.tower.x, scenery.tower.y + 16, scenery.tower.z, 3400);
  items.sort((a, b) => b.depth - a.depth);
  for (const item of items) {
    if (item.kind === 'tree') drawTree(ctx, cam, item.obj, palette, item.depth);
    else if (item.kind === 'house') drawHouse(ctx, cam, item.obj, palette, item.depth);
    else if (item.kind === 'boat') drawBoat(ctx, cam, item.obj, palette, item.depth, time);
    else if (item.kind === 'turbine') drawTurbine(ctx, cam, item.obj, palette, item.depth, time);
    else if (item.kind === 'hangar') drawHangar(ctx, cam, item.obj, palette, item.depth);
    else if (item.kind === 'lighthouse') drawLighthouse(ctx, cam, item.obj, palette, item.depth, time);
    else if (item.kind === 'chapel') {
      const ch = item.obj;
      drawHouse(ctx, cam, { ...ch, w: 17, d: 26, h: 13, roof: 0.1, wall: 0.2, turn: 0 }, palette, item.depth);
      const spireBase = ch.y + 13;
      fillWorldPolygon(ctx, cam, [
        [ch.x - 5, spireBase, ch.z - 16], [ch.x + 5, spireBase, ch.z - 16], [ch.x, spireBase + 22, ch.z - 16],
      ], fogged([84, 96, 110], item.depth, palette));
      fillWorldPolygon(ctx, cam, [
        [ch.x - 5, spireBase, ch.z - 6], [ch.x, spireBase + 22, ch.z - 16], [ch.x + 5, spireBase, ch.z - 6],
      ], fogged([70, 82, 96], item.depth, palette));
      glowDot(ctx, cam, ch.x, ch.y + 8, ch.z + 13.4, 1.1, '#ffd98f', palette.lampGlow);
    } else if (item.kind === 'tower') {
      const tw = item.obj;
      const { faces } = boxFaces(tw.x, tw.y - 0.5, tw.z, 13, 13, 27);
      faces.forEach((face, i) => fillWorldPolygon(ctx, cam, face, fogged([206, 198, 186], item.depth, palette, i % 2 ? 0.82 : 1)));
      const cab = boxFaces(tw.x, tw.y + 26.5, tw.z, 17, 17, 7);
      cab.faces.forEach((face) => fillWorldPolygon(ctx, cam, face, fogged([70, 130, 150], item.depth, palette, 1.15)));
      glowDot(ctx, cam, tw.x, tw.y + 36, tw.z, 1, '#5eff9a', 0.8 + 0.4 * Math.sin(time * 3));
    }
  }
  // Village street lamps: a dotted necklace of light along the lanes.
  for (let i = 0; i < 12; i++) {
    const z = VILLAGE.z - 260 + i * 48;
    glowDot(ctx, cam, VILLAGE.x, terrainHeight(VILLAGE.x, z) + 7, z, 0.9, '#ffc46e', 0.85 * palette.lampGlow);
  }
  void shorelineX;
}

// ---- the whole world ---------------------------------------------------------------

// Renders sky, terrain, runway, rings and scenery. drawAircraft is invoked
// after the world but before a very close current ring, so flying through a
// ring wraps it around the aeroplane instead of painting over it.
export function renderWorld(ctx, view) {
  const { cam, palette, scenery, sortie, plane, time } = view;
  drawSky(ctx, cam, palette, time);
  drawClouds(ctx, cam, palette, time);
  drawTerrain(ctx, cam, palette, time);
  drawRunway(ctx, cam, palette, plane, time);
  const gates = sortie.mission.gates;
  gates.forEach((gate, i) => {
    if (i < sortie.gateIndex) {
      // Flown rings fade from the sky once they are well behind the aeroplane.
      if (Math.hypot(gate.x - plane.x, gate.z - plane.z) < 750) drawGate(ctx, cam, gate, 'done', palette, time);
    } else if (i > sortie.gateIndex + 1) drawGate(ctx, cam, gate, 'future', palette, time);
  });
  if (gates[sortie.gateIndex + 1]) drawGate(ctx, cam, gates[sortie.gateIndex + 1], 'next', palette, time);
  drawScenery(ctx, cam, scenery, palette, time);
  const current = gates[sortie.gateIndex];
  const currentDepth = current ? toCamera(cam, current.x, current.y, current.z)[2] : Infinity;
  if (current && currentDepth > 130) drawGate(ctx, cam, current, 'current', palette, time);
  if (view.drawAircraft) view.drawAircraft();
  if (current && currentDepth <= 130) drawGate(ctx, cam, current, 'current', palette, time);
}
