// The mail plane herself: a high-wing taildragger built from shaded polygons —
// tapered fuselage, glass canopy, strut-braced wing, spatted wheels and a
// spinning propeller. Drawn in chase view as a whole aeroplane, and from the
// pilot's seat as cowling, prop arc and window frames around the instruments.

import { VIEW, clamp } from './config.js';
import { toCamera, project, fillCameraPolygon } from './render3d.js';

// Orthonormal basis of the aeroplane: right, up, forward (nose direction).
export function planeBasis(plane) {
  const cp = Math.cos(plane.pitch);
  const forward = [Math.sin(plane.heading) * cp, Math.sin(plane.pitch), -Math.cos(plane.heading) * cp];
  const right0 = [Math.cos(plane.heading), 0, Math.sin(plane.heading)];
  const up0 = [
    right0[1] * forward[2] - right0[2] * forward[1],
    right0[2] * forward[0] - right0[0] * forward[2],
    right0[0] * forward[1] - right0[1] * forward[0],
  ];
  const cr = Math.cos(plane.roll);
  const sr = Math.sin(plane.roll);
  return {
    right: right0.map((v, i) => v * cr - up0[i] * sr),
    up: right0.map((v, i) => v * sr + up0[i] * cr),
    forward,
  };
}

// Local point (x right, y up, z toward the nose) -> world point.
function localToWorld(plane, basis, [lx, ly, lz]) {
  return [
    plane.x + basis.right[0] * lx + basis.up[0] * ly + basis.forward[0] * lz,
    plane.y + basis.right[1] * lx + basis.up[1] * ly + basis.forward[1] * lz,
    plane.z + basis.right[2] * lx + basis.up[2] * ly + basis.forward[2] * lz,
  ];
}

const CREAM = [246, 234, 210];
const RED = [196, 62, 48];
const TEAL = [34, 116, 122];
const DARK = [38, 42, 50];
const GLASS = [120, 196, 220];
const TYRE = [30, 30, 34];

// Fuselage cross-sections from tail to nose: [z, halfWidth, topY, bottomY].
const SECTIONS = [
  [-4.3, 0.12, 0.42, 0.1],
  [-3.4, 0.34, 0.62, -0.18],
  [-2.2, 0.52, 0.78, -0.42],
  [-0.9, 0.66, 0.88, -0.58],
  [0.5, 0.72, 0.92, -0.62],
  [1.7, 0.7, 0.86, -0.6],
  [2.7, 0.62, 0.74, -0.52],
  [3.5, 0.5, 0.6, -0.42],
  [3.85, 0.3, 0.42, -0.28],
];

function sectionRing([z, hw, top, bottom]) {
  // Eight points around the section, starting at the crown, going clockwise.
  const mid = (top + bottom) / 2;
  return [
    [0, top, z], [hw * 0.78, top * 0.72 + mid * 0.28, z], [hw, mid, z],
    [hw * 0.72, bottom * 0.75 + mid * 0.25, z], [0, bottom, z],
    [-hw * 0.72, bottom * 0.75 + mid * 0.25, z], [-hw, mid, z],
    [-hw * 0.78, top * 0.72 + mid * 0.28, z],
  ];
}

function buildAirframe(plane) {
  const polys = []; // {points: local[], colour, flat?}
  const add = (points, colour) => polys.push({ points, colour });

  // Fuselage skin, with a teal cheatline along the flanks and a red cowling.
  const rings = SECTIONS.map(sectionRing);
  for (let s = 0; s < rings.length - 1; s++) {
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      let colour = CREAM;
      if (s >= 6) colour = RED; // engine cowling
      else if (i === 1 || i === 6) colour = TEAL; // cheatline
      else if (s === 0) colour = TEAL; // tail cone
      add([rings[s][i], rings[s][j], rings[s + 1][j], rings[s + 1][i]], colour);
    }
  }
  // Nose plate behind the propeller hub.
  add(rings[rings.length - 1], DARK);

  // Glass canopy over the cabin.
  const canopy = [
    [0, 1.28, -0.55], [0.44, 1.18, -0.2], [0.5, 0.92, 0.45], [0.34, 0.9, 1.25],
    [0, 1.02, 1.62], [-0.34, 0.9, 1.25], [-0.5, 0.92, 0.45], [-0.44, 1.18, -0.2],
  ];
  add([canopy[7], canopy[0], canopy[1], canopy[2], canopy[6]], GLASS);
  add([canopy[6], canopy[2], canopy[3], canopy[5]], GLASS);
  add([canopy[5], canopy[3], canopy[4]], GLASS);

  // High wing with dihedral, red tips, and aileron hinge shading.
  const wingY = 1.02;
  const wingPanels = [
    [-5.6, wingY + 0.42, -5.0, wingY + 0.36, RED],
    [-5.0, wingY + 0.36, -2.6, wingY + 0.2, CREAM],
    [-2.6, wingY + 0.2, -0.7, wingY + 0.05, TEAL],
    [-0.7, wingY + 0.05, 0.7, wingY + 0.05, CREAM],
    [0.7, wingY + 0.05, 2.6, wingY + 0.2, TEAL],
    [2.6, wingY + 0.2, 5.0, wingY + 0.36, CREAM],
    [5.0, wingY + 0.36, 5.6, wingY + 0.42, RED],
  ];
  for (const [x0, y0, x1, y1, colour] of wingPanels) {
    const lead = 1.35;
    const trail = -0.45;
    const thick = 0.09;
    add([[x0, y0, lead], [x1, y1, lead], [x1, y1, trail], [x0, y0, trail]], colour); // top
    add([[x0, y0 - thick * 2, trail], [x1, y1 - thick * 2, trail], [x1, y1 - thick * 2, lead], [x0, y0 - thick * 2, lead]],
      [colour[0] * 0.72, colour[1] * 0.72, colour[2] * 0.72]); // underside
    add([[x0, y0, lead], [x0, y0 - thick * 2, lead], [x1, y1 - thick * 2, lead], [x1, y1, lead]], colour); // leading edge
  }
  // Flaps drop with the flap lever: a visible trailing-edge panel each side.
  if (plane.flaps) {
    for (const side of [-1, 1]) {
      add([[side * 0.8, wingY - 0.1, -0.45], [side * 3.1, wingY + 0.08, -0.45],
        [side * 3.1, wingY - 0.42, -0.95], [side * 0.8, wingY - 0.58, -0.95]], TEAL);
    }
  }
  // Wing struts down to the lower longerons.
  for (const side of [-1, 1]) {
    add([[side * 0.55, -0.45, 0.9], [side * 0.62, -0.45, 0.72], [side * 2.7, wingY + 0.12, 0.95], [side * 2.62, wingY + 0.12, 1.12]], DARK);
    add([[side * 0.55, -0.45, -0.15], [side * 0.62, -0.45, -0.32], [side * 2.7, wingY + 0.12, -0.2], [side * 2.62, wingY + 0.12, -0.03]], DARK);
  }

  // Tailplane and fin, both red-tipped.
  add([[-1.9, 0.52, -3.55], [1.9, 0.52, -3.55], [1.72, 0.52, -4.45], [-1.72, 0.52, -4.45]], CREAM);
  add([[-1.9, 0.44, -4.45], [1.72, 0.44, -4.45], [1.9, 0.44, -3.55], [-1.9, 0.44, -3.55]],
    [CREAM[0] * 0.7, CREAM[1] * 0.7, CREAM[2] * 0.7]);
  add([[0, 0.5, -3.2], [0, 1.85, -3.85], [0, 1.92, -4.42], [0, 0.48, -4.5]], RED);
  add([[0.05, 0.5, -4.5], [0.05, 1.92, -4.42], [0.05, 1.85, -3.85], [0.05, 0.5, -3.2]],
    [RED[0] * 0.8, RED[1] * 0.8, RED[2] * 0.8]);

  // Fixed gear: legs, spatted wheels, tailwheel.
  for (const side of [-1, 1]) {
    add([[side * 0.5, -0.5, 1.15], [side * 0.58, -0.5, 0.95], [side * 1.18, -1.95, 1.02], [side * 1.1, -1.95, 1.22]], DARK);
    add([[side * 0.5, -0.5, 0.35], [side * 0.58, -0.5, 0.55], [side * 1.18, -1.95, 0.82], [side * 1.1, -1.95, 0.62]], DARK);
    const wheel = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      wheel.push([side * 1.22, -2.05 + Math.sin(a) * 0.42, 0.92 + Math.cos(a) * 0.42]);
    }
    add(wheel, TYRE);
    const spat = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      spat.push([side * 1.3, -1.95 + Math.sin(a) * 0.34, 0.92 + Math.cos(a) * 0.58]);
    }
    add(spat, TEAL);
  }
  add([[0, 0.05, -4.25], [0.09, -0.62, -4.42], [-0.09, -0.62, -4.42]], DARK);

  // Mail pod slung under the belly — the whole point of the flight.
  add([[-0.42, -0.62, 0.9], [0.42, -0.62, 0.9], [0.36, -1.05, 0.55], [-0.36, -1.05, 0.55]], [150, 108, 66]);
  add([[-0.36, -1.05, 0.55], [0.36, -1.05, 0.55], [0.36, -1.05, -0.75], [-0.36, -1.05, -0.75]], [132, 94, 56]);
  add([[-0.42, -0.62, -0.95], [-0.36, -1.05, -0.75], [0.36, -1.05, -0.75], [0.42, -0.62, -0.95]], [150, 108, 66]);

  return polys;
}

function shade(colour, normal, sunDir, palette) {
  const nDotL = clamp(normal[0] * sunDir[0] + normal[1] * sunDir[1] + normal[2] * sunDir[2], 0, 1);
  const lit = 0.58 + palette.light * nDotL * 0.72;
  return `rgb(${(colour[0] * palette.ambient[0] * lit) | 0},${(colour[1] * palette.ambient[1] * lit) | 0},${(colour[2] * palette.ambient[2] * lit) | 0})`;
}

export function drawAircraft(ctx, cam, plane, palette) {
  const basis = planeBasis(plane);
  const sunDir = (() => {
    const ce = Math.cos(palette.sunElevation);
    return [Math.sin(palette.sunAzimuth) * ce, Math.sin(palette.sunElevation), -Math.cos(palette.sunAzimuth) * ce];
  })();
  const polys = buildAirframe(plane).map((poly) => {
    const world = poly.points.map((p) => localToWorld(plane, basis, p));
    const camPts = world.map((p) => toCamera(cam, p[0], p[1], p[2]));
    const depth = camPts.reduce((sum, p) => sum + p[2], 0) / camPts.length;
    // Face normal from the first three world points.
    const [a, b, c] = world;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...normal) || 1;
    normal = normal.map((n) => n / len);
    // Two-sided shading: a wing seen from below should not go black.
    const toCam = [cam.x - a[0], cam.y - a[1], cam.z - a[2]];
    if (normal[0] * toCam[0] + normal[1] * toCam[1] + normal[2] * toCam[2] < 0) {
      normal = normal.map((n) => -n);
    }
    return { camPts, depth, fill: shade(poly.colour, normal, sunDir, palette) };
  });
  polys.sort((a, b) => b.depth - a.depth);
  for (const poly of polys) fillCameraPolygon(ctx, poly.camPts, poly.fill);

  // Propeller: blurred disc plus two blades at the current angle.
  const noseWorld = localToWorld(plane, basis, [0, 0.07, 4.05]);
  const noseCam = toCamera(cam, noseWorld[0], noseWorld[1], noseWorld[2]);
  if (noseCam[2] > 1) {
    const centre = project(noseCam);
    const radius = (VIEW.focal * 1.5) / noseCam[2];
    const disc = ctx.createRadialGradient(centre[0], centre[1], radius * 0.08, centre[0], centre[1], radius);
    disc.addColorStop(0, 'rgba(40,36,34,0.05)');
    disc.addColorStop(0.82, 'rgba(40,36,34,0.09)');
    disc.addColorStop(0.97, 'rgba(30,28,28,0.26)');
    disc.addColorStop(1, 'rgba(30,28,28,0)');
    ctx.beginPath();
    ctx.arc(centre[0], centre[1], radius, 0, Math.PI * 2);
    ctx.fillStyle = disc;
    ctx.fill();
    for (const flip of [0, Math.PI]) {
      const a = plane.propAngle + flip;
      const tipLocal = [Math.cos(a) * 1.58, 0.07 + Math.sin(a) * 1.58, 4.08];
      const tipWorld = localToWorld(plane, basis, tipLocal);
      const tipCam = toCamera(cam, tipWorld[0], tipWorld[1], tipWorld[2]);
      if (tipCam[2] <= 1) continue;
      const tip = project(tipCam);
      ctx.strokeStyle = 'rgba(52,40,34,0.92)';
      ctx.lineWidth = clamp(radius * 0.085, 2, 11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(centre[0], centre[1]);
      ctx.lineTo(tip[0], tip[1]);
      ctx.stroke();
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = clamp(radius * 0.09, 2, 11);
      ctx.beginPath();
      ctx.moveTo(centre[0] + (tip[0] - centre[0]) * 0.86, centre[1] + (tip[1] - centre[1]) * 0.86);
      ctx.lineTo(tip[0], tip[1]);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(centre[0], centre[1], clamp(radius * 0.13, 2.5, 13), 0, Math.PI * 2);
    ctx.fillStyle = '#c43e30';
    ctx.fill();
  }

  // Navigation lights and the landing lamp glow.
  const lamps = [
    [[-5.6, 1.44, 0.45], '#ff5040'],
    [[5.6, 1.44, 0.45], '#4dff88'],
    [[0, 0.55, -4.55], '#ffffff'],
  ];
  for (const [local, colour] of lamps) {
    const world = localToWorld(plane, basis, local);
    const c = toCamera(cam, world[0], world[1], world[2]);
    if (c[2] <= 1) continue;
    const s = project(c);
    const r = clamp((VIEW.focal * 0.34) / c[2], 1.6, 5);
    ctx.beginPath(); ctx.arc(s[0], s[1], r * 2.8, 0, Math.PI * 2);
    ctx.fillStyle = colour; ctx.globalAlpha = 0.2; ctx.fill();
    ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, Math.PI * 2);
    ctx.globalAlpha = 0.95; ctx.fill();
    ctx.globalAlpha = 1;
  }
}

// From the pilot's seat: window pillars, glareshield, cowling and prop arc.
// The instrument panel itself is drawn by hud.js into COCKPIT_PANEL.
export const COCKPIT_PANEL = { x: 190, y: 512, w: 900, h: 208 };

export function drawCockpitFrame(ctx, plane, palette, time) {
  const W = VIEW.width;
  const H = VIEW.height;
  const frame = '#1d2733';
  const frameLit = '#2c3a48';
  // Side pillars and roof rail.
  ctx.fillStyle = frame;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(92, 0); ctx.lineTo(152, H * 0.72); ctx.lineTo(0, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, 0); ctx.lineTo(W - 92, 0); ctx.lineTo(W - 152, H * 0.72); ctx.lineTo(W, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W - 92, 40); ctx.lineTo(92, 40);
  ctx.closePath(); ctx.fill();
  // Centre pillar splits the windscreen, as on the real aeroplane.
  ctx.fillRect(W / 2 - 5, 34, 10, 168);
  // Warm rim light on the pillar edges from the setting sun.
  ctx.fillStyle = 'rgba(255,180,110,0.5)';
  ctx.fillRect(92, 0, 3, 260);
  ctx.fillRect(W - 95, 0, 3, 260);

  // Cowling hump and the prop arc ahead of the windscreen.
  const cowl = ctx.createLinearGradient(0, 400, 0, 560);
  cowl.addColorStop(0, '#d8503c');
  cowl.addColorStop(1, '#8e2f24');
  ctx.fillStyle = cowl;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 205, 545);
  ctx.quadraticCurveTo(W / 2 - 165, 462, W / 2 - 52, 450);
  ctx.lineTo(W / 2 + 52, 450);
  ctx.quadraticCurveTo(W / 2 + 165, 462, W / 2 + 205, 545);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,180,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 52, 450); ctx.lineTo(W / 2 + 52, 450);
  ctx.stroke();
  const propR = 168;
  const propGrad = ctx.createRadialGradient(W / 2, 478, 16, W / 2, 478, propR);
  propGrad.addColorStop(0, 'rgba(30,28,28,0.03)');
  propGrad.addColorStop(0.9, 'rgba(30,28,28,0.08)');
  propGrad.addColorStop(0.98, 'rgba(30,28,28,0.24)');
  propGrad.addColorStop(1, 'rgba(30,28,28,0)');
  ctx.beginPath();
  ctx.arc(W / 2, 478, propR, 0, Math.PI * 2);
  ctx.fillStyle = propGrad;
  ctx.fill();
  for (const flip of [0, Math.PI]) {
    const a = plane.propAngle + flip;
    ctx.strokeStyle = 'rgba(46,36,32,0.72)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(W / 2, 478);
    ctx.lineTo(W / 2 + Math.cos(a) * propR * 0.97, 478 + Math.sin(a) * propR * 0.97);
    ctx.stroke();
  }
  // Glareshield over the panel, with a stitched leather lip.
  ctx.fillStyle = frameLit;
  ctx.beginPath();
  ctx.moveTo(120, H);
  ctx.lineTo(185, 512);
  ctx.quadraticCurveTo(W / 2, 478, W - 185, 512);
  ctx.lineTo(W - 120, H);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(185, 512);
  ctx.quadraticCurveTo(W / 2, 478, W - 185, 512);
  ctx.stroke();
  // Panel face.
  const panelGrad = ctx.createLinearGradient(0, COCKPIT_PANEL.y, 0, H);
  panelGrad.addColorStop(0, '#232f3c');
  panelGrad.addColorStop(1, '#141c26');
  ctx.fillStyle = panelGrad;
  ctx.beginPath();
  ctx.roundRect(COCKPIT_PANEL.x, COCKPIT_PANEL.y, COCKPIT_PANEL.w, COCKPIT_PANEL.h, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.35)';
  ctx.stroke();
  void palette;
  void time;
}
