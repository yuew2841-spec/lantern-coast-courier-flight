// Instruments and screens: the lit panel the pilot actually flies by.
// Big ALT / SPD / HDG readouts, a compass tape, round gauges (airspeed,
// attitude, altimeter, vertical speed), throttle/fuel/hull bars, a chart
// of the coast, target guidance, warnings, and the title / debrief screens.

import { VIEW, COLOURS, RUNWAY, clamp, headingDegrees, formatClock } from './config.js';
import { shorelineX } from './terrain.js';
import { currentGate, gatesRemaining, distanceToGate, bearingErrorTo, approachGuidance } from './missions.js';
import { altitudeAboveGround, compassPoint } from './physics.js';
import { projectWorld } from './render3d.js';
import { COCKPIT_PANEL } from './aircraft.js';

const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
export const knots = (ms) => Math.round(ms * 1.944);
export const feet = (m) => Math.round(m * 3.281);

function panel(ctx, x, y, w, h, radius = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = COLOURS.panel;
  ctx.fill();
  ctx.strokeStyle = COLOURS.panelEdge;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}
function label(ctx, text, x, y, size, colour = COLOURS.dim, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

// ---- compass tape across the top ----------------------------------------------

function drawCompassTape(ctx, plane) {
  const cx = VIEW.width / 2;
  const w = 520;
  const y = 16;
  panel(ctx, cx - w / 2, y, w, 58, 12);
  const deg = headingDegrees(plane.heading);
  const pxPerDeg = 4.4;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cx - w / 2 + 4, y + 4, w - 8, 50, 9);
  ctx.clip();
  for (let d = deg - 62; d <= deg + 62; d++) {
    const shown = ((d % 360) + 360) % 360;
    const x = cx + (d - deg) * pxPerDeg;
    if (shown % 30 === 0) {
      const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      label(ctx, names[shown] ?? String(shown / 10).padStart(2, '0'), x, y + 20, 19,
        names[shown] ? COLOURS.amberBright : COLOURS.cream, 'center', 700);
      ctx.fillStyle = COLOURS.amber;
      ctx.fillRect(x - 1, y + 36, 2, 12);
    } else if (shown % 10 === 0) {
      ctx.fillStyle = 'rgba(255,243,221,0.65)';
      ctx.fillRect(x - 1, y + 40, 2, 9);
    }
  }
  ctx.restore();
  // Centre caret and the big digital heading.
  ctx.fillStyle = COLOURS.amber;
  ctx.beginPath();
  ctx.moveTo(cx - 9, y + 58); ctx.lineTo(cx + 9, y + 58); ctx.lineTo(cx, y + 70);
  ctx.closePath(); ctx.fill();
  panel(ctx, cx - 104, y + 68, 208, 46, 10);
  label(ctx, 'HDG', cx - 86, y + 91, 17, COLOURS.dim, 'left', 700);
  label(ctx, `${String(deg).padStart(3, '0')}° ${compassPoint(plane.heading)}`, cx + 86, y + 92, 30,
    COLOURS.amberBright, 'right', 800);
}

// ---- big speed and altitude panels ----------------------------------------------

function drawSpeedAltitude(ctx, plane, sortie) {
  // Speed, top left.
  panel(ctx, 18, 16, 216, 104);
  label(ctx, 'SPD', 38, 42, 19, COLOURS.dim, 'left', 700);
  label(ctx, String(knots(plane.speed)), 158, 62, 52, COLOURS.cyan, 'right', 800);
  label(ctx, 'KT', 196, 74, 19, COLOURS.dim, 'left', 700);
  const agl = Math.max(0, altitudeAboveGround(plane));
  label(ctx, plane.onGround ? 'ON GROUND' : `AGL ${feet(agl)} FT`, 38, 98, 16,
    plane.onGround ? COLOURS.green : COLOURS.dim, 'left', 700);
  // Altitude, top right.
  panel(ctx, VIEW.width - 234, 16, 216, 104);
  label(ctx, 'ALT', VIEW.width - 214, 42, 19, COLOURS.dim, 'left', 700);
  label(ctx, feet(plane.y).toLocaleString('en-US'), VIEW.width - 74, 62, 46, COLOURS.cyan, 'right', 800);
  label(ctx, 'FT', VIEW.width - 56, 74, 19, COLOURS.dim, 'left', 700);
  const vsi = Math.round(plane.vy * 196.85);
  label(ctx, `${vsi >= 0 ? '▲' : '▼'} ${Math.abs(vsi).toLocaleString('en-US')} FT/MIN`,
    VIEW.width - 214, 98, 16, Math.abs(vsi) > 900 ? COLOURS.red : COLOURS.dim, 'left', 700);
  void sortie;
}

// ---- round gauges -----------------------------------------------------------------

function gaugeFace(ctx, x, y, r, title) {
  const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.15, x, y, r);
  grad.addColorStop(0, '#2c3e52');
  grad.addColorStop(1, '#101a26');
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.75)';
  ctx.lineWidth = 2.4; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r - 4, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,243,221,0.18)';
  ctx.lineWidth = 1; ctx.stroke();
  label(ctx, title, x, y + r * 0.58, Math.max(9.5, r * 0.2), COLOURS.amber, 'center', 700);
}
function needle(ctx, x, y, r, fraction, colour = COLOURS.amberBright) {
  const a = Math.PI * 0.75 + clamp(fraction, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(2.4, r * 0.07);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(a) * r * 0.16, y - Math.sin(a) * r * 0.16);
  ctx.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = '#e8eef4'; ctx.fill();
}
function gaugeTicks(ctx, x, y, r, count, labels) {
  for (let i = 0; i <= count; i++) {
    const a = Math.PI * 0.75 + (i / count) * Math.PI * 1.5;
    const inner = i % 2 === 0 ? 0.8 : 0.87;
    ctx.strokeStyle = 'rgba(255,243,221,0.8)';
    ctx.lineWidth = i % 2 === 0 ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * inner, y + Math.sin(a) * r * inner);
    ctx.lineTo(x + Math.cos(a) * r * 0.94, y + Math.sin(a) * r * 0.94);
    ctx.stroke();
    if (labels && labels[i] !== undefined) {
      label(ctx, labels[i], x + Math.cos(a) * r * 0.64, y + Math.sin(a) * r * 0.64,
        Math.max(10, r * 0.26), COLOURS.cream, 'center', 700);
    }
  }
}

function drawAttitude(ctx, x, y, r, plane) {
  gaugeFace(ctx, x, y, r, 'ATTITUDE');
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r - 3, 0, Math.PI * 2); ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-plane.roll);
  const pitchPx = clamp(plane.pitch, -0.7, 0.7) * r * 1.15;
  ctx.fillStyle = '#4a86c4';
  ctx.fillRect(-r * 1.5, -r * 1.5 + pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#8a6a44';
  ctx.fillRect(-r * 1.5, pitchPx, r * 3, r * 1.5);
  ctx.fillStyle = '#fff3dd';
  ctx.fillRect(-r * 1.5, pitchPx - 1.4, r * 3, 2.8);
  ctx.fillStyle = 'rgba(255,243,221,0.75)';
  for (const step of [-2, -1, 1, 2]) {
    const w = step % 2 === 0 ? r * 0.34 : r * 0.2;
    ctx.fillRect(-w / 2, pitchPx + step * r * 0.24 - 1, w, 2);
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,196,110,0.75)'; ctx.lineWidth = 2.4; ctx.stroke();
  label(ctx, 'ATTITUDE', x, y + r * 0.62, Math.max(10, r * 0.24), COLOURS.amber, 'center', 700);
  // Fixed aeroplane symbol.
  ctx.strokeStyle = COLOURS.amberBright;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.62, y); ctx.lineTo(x - r * 0.2, y); ctx.lineTo(x - r * 0.2, y + r * 0.13);
  ctx.moveTo(x + r * 0.62, y); ctx.lineTo(x + r * 0.2, y); ctx.lineTo(x + r * 0.2, y + r * 0.13);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = COLOURS.amberBright; ctx.fill();
  // Bank pointer at the top.
  const bankA = -Math.PI / 2 - plane.roll;
  ctx.fillStyle = COLOURS.amberBright;
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(bankA) * r * 0.94, y + Math.sin(bankA) * r * 0.94);
  ctx.lineTo(x + Math.cos(bankA + 0.12) * r * 0.8, y + Math.sin(bankA + 0.12) * r * 0.8);
  ctx.lineTo(x + Math.cos(bankA - 0.12) * r * 0.8, y + Math.sin(bankA - 0.12) * r * 0.8);
  ctx.closePath(); ctx.fill();
}

// The four-gauge cluster, shared by the chase overlay and the cockpit panel.
export function drawGaugeCluster(ctx, cx, cy, r, plane) {
  const gap = r * 2.22;
  // Airspeed with green / yellow / red arcs.
  let x = cx - gap * 1.5;
  gaugeFace(ctx, x, cy, r, 'AIRSPEED KT');
  for (const [from, to, colour] of [[0.24, 0.62, '#4ade80'], [0.62, 0.8, '#facc15'], [0.8, 1, '#f87171']]) {
    ctx.beginPath();
    ctx.arc(x, cy, r * 0.9, Math.PI * 0.75 + from * Math.PI * 1.5, Math.PI * 0.75 + to * Math.PI * 1.5);
    ctx.strokeStyle = colour; ctx.lineWidth = r * 0.09; ctx.stroke();
  }
  gaugeTicks(ctx, x, cy, r, 9, ['0', '', '40', '', '80', '', '120', '', '160', '']);
  needle(ctx, x, cy, r, knots(plane.speed) / 180);
  // Attitude.
  drawAttitude(ctx, cx - gap * 0.5, cy, r, plane);
  // Altimeter: long needle hundreds of feet, window for thousands.
  x = cx + gap * 0.5;
  gaugeFace(ctx, x, cy, r, 'ALTIMETER FT');
  gaugeTicks(ctx, x, cy, r, 10, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '']);
  needle(ctx, x, cy, r, ((feet(plane.y) % 1000) / 1000 + 0.25) % 1 === 0 ? 0.25 : ((feet(plane.y) % 1000) / 1000) * 0.666 + 0.167);
  panel(ctx, x - r * 0.34, cy + r * 0.24, r * 0.68, r * 0.3, 4);
  label(ctx, feet(plane.y).toLocaleString('en-US'), x, cy + r * 0.4, r * 0.27, COLOURS.cyan, 'center', 800);
  // Vertical speed.
  x = cx + gap * 1.5;
  gaugeFace(ctx, x, cy, r, 'VERT SPEED');
  gaugeTicks(ctx, x, cy, r, 8, ['-2', '', '-1', '', '0', '', '1', '', '2']);
  const vsiFrac = 0.5 + clamp(plane.vy * 196.85, -2000, 2000) / 4000;
  needle(ctx, x, cy, r, vsiFrac, COLOURS.cyan);
}

// ---- bars, score, chart ------------------------------------------------------------

function bar(ctx, x, y, w, fraction, colour, title, valueText) {
  label(ctx, title, x, y, 15, COLOURS.dim, 'left', 700);
  label(ctx, valueText, x + w, y, 15, COLOURS.cream, 'right', 700);
  ctx.beginPath(); ctx.roundRect(x, y + 11, w, 13, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.14)'; ctx.fill();
  ctx.beginPath(); ctx.roundRect(x, y + 11, Math.max(8, w * clamp(fraction, 0, 1)), 13, 6);
  ctx.fillStyle = colour; ctx.fill();
}

function drawBars(ctx, plane) {
  const x = 18;
  const y = VIEW.height - 148;
  panel(ctx, x, y, 252, 132);
  bar(ctx, x + 16, y + 22, 220, plane.throttle, COLOURS.amber, 'THROTTLE', `${Math.round(plane.throttle * 100)}%`);
  bar(ctx, x + 16, y + 62, 220, plane.fuel / 100,
    plane.fuel < 18 ? COLOURS.red : plane.fuel < 35 ? '#facc15' : COLOURS.green,
    'FUEL', `${Math.round(plane.fuel)}`);
  bar(ctx, x + 16, y + 102, 220, plane.hull / 100,
    plane.hull < 35 ? COLOURS.red : COLOURS.cyan, 'HULL', `${Math.round(plane.hull)}%`);
}

function drawScoreCard(ctx, sortie, plane) {
  const w = 252;
  const x = VIEW.width - w - 18;
  const y = VIEW.height - 148;
  panel(ctx, x, y, w, 132);
  label(ctx, sortie.mission.name.toUpperCase(), x + 16, y + 24, 16, COLOURS.amber, 'left', 800);
  label(ctx, formatClock(sortie.time), x + w - 16, y + 24, 20, COLOURS.cream, 'right', 800);
  label(ctx, 'RINGS', x + 16, y + 56, 15, COLOURS.dim, 'left', 700);
  // Ring pips: flown gold, current pulsing, ahead dim.
  sortie.mission.gates.forEach((gate, i) => {
    const px = x + 82 + i * 19;
    ctx.beginPath(); ctx.arc(px, y + 56, 7, 0, Math.PI * 2);
    if (i < sortie.gateIndex) { ctx.fillStyle = COLOURS.green; ctx.fill(); }
    else if (i === sortie.gateIndex) {
      ctx.strokeStyle = COLOURS.amberBright; ctx.lineWidth = 3; ctx.stroke();
    } else { ctx.strokeStyle = 'rgba(184,199,212,0.55)'; ctx.lineWidth = 2; ctx.stroke(); }
  });
  label(ctx, `${sortie.gateIndex}/${sortie.mission.gates.length}`, x + w - 16, y + 56, 17, COLOURS.cream, 'right', 800);
  label(ctx, 'SCORE', x + 16, y + 92, 15, COLOURS.dim, 'left', 700);
  label(ctx, sortie.score.toLocaleString('en-US'), x + w - 16, y + 94, 28, COLOURS.amberBright, 'right', 800);
  const flags = [
    plane.flaps ? 'FLAPS ▼' : null,
    plane.brake ? 'BRAKE' : null,
    plane.engineOut ? 'ENGINE OUT' : null,
  ].filter(Boolean).join('   ');
  label(ctx, flags || (gatesRemaining(sortie) === 0 ? 'RETURN TO LANTERN FIELD 36' : 'FOLLOW THE GOLD RING'),
    x + 16, y + 120, 14, plane.engineOut ? COLOURS.red : COLOURS.dim, 'left', 700);
}

// A little chart of the coast: sea, shore, strip, rings and the aeroplane.
function drawChart(ctx, plane, sortie) {
  const w = 252;
  const h = 196;
  const x = VIEW.width - w - 18;
  const y = VIEW.height - 148 - h - 12;
  panel(ctx, x, y, w, h);
  const mapX = (wx) => x + ((wx + 2400) / 5200) * w;
  const mapZ = (wz) => y + ((wz + 3000) / 6000) * h;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 10); ctx.clip();
  ctx.fillStyle = '#7a9a58';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#2e6b94';
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let wz = -3000; wz <= 3000; wz += 200) ctx.lineTo(mapX(shorelineX(wz)), mapZ(wz));
  ctx.lineTo(x, y + h);
  ctx.closePath(); ctx.fill();
  // Ridge shading to the east.
  ctx.fillStyle = 'rgba(96,110,66,0.8)';
  ctx.fillRect(mapX(1300), y, w, h);
  // Village and lighthouse dots.
  ctx.fillStyle = '#ffd98f';
  ctx.beginPath(); ctx.arc(mapX(560), mapZ(720), 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff7a6e';
  ctx.beginPath(); ctx.arc(mapX(-560), mapZ(-1500), 3.4, 0, Math.PI * 2); ctx.fill();
  // Runway.
  ctx.strokeStyle = '#f3f4f6';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(mapX(RUNWAY.x), mapZ(RUNWAY.zMin));
  ctx.lineTo(mapX(RUNWAY.x), mapZ(RUNWAY.zMax));
  ctx.stroke();
  label(ctx, '36', mapX(RUNWAY.x) + 9, mapZ(RUNWAY.zMax) + 2, 12, COLOURS.cream, 'left', 800);
  // Rings.
  sortie.mission.gates.forEach((gate, i) => {
    ctx.beginPath(); ctx.arc(mapX(gate.x), mapZ(gate.z), i === sortie.gateIndex ? 6 : 4.4, 0, Math.PI * 2);
    if (i < sortie.gateIndex) { ctx.fillStyle = COLOURS.green; ctx.fill(); }
    else if (i === sortie.gateIndex) { ctx.strokeStyle = COLOURS.amberBright; ctx.lineWidth = 2.6; ctx.stroke(); }
    else { ctx.strokeStyle = 'rgba(255,243,221,0.7)'; ctx.lineWidth = 1.6; ctx.stroke(); }
  });
  // The aeroplane, pointing her heading.
  const px = mapX(plane.x);
  const py = mapZ(plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(plane.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(5, 8); ctx.lineTo(0, 4); ctx.lineTo(-5, 8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  label(ctx, 'N ↑', x + w - 16, y + 16, 13, COLOURS.cream, 'right', 800);
  label(ctx, 'LANTERN COAST', x + 14, y + 16, 12, 'rgba(255,243,221,0.85)', 'left', 800);
}

// ---- target guidance, warnings, banners ----------------------------------------------

function drawTargetGuide(ctx, cam, plane, sortie, time) {
  const gate = currentGate(sortie);
  const target = gate ?? { x: RUNWAY.x, y: RUNWAY.elevation + 30, z: RUNWAY.zMax - 178 };
  const dist = gate ? distanceToGate(plane, gate) : Math.hypot(plane.x - target.x, plane.z - target.z);
  const distText = dist > 950 ? `${(dist / 1000).toFixed(1)} KM` : `${Math.round(dist)} M`;
  const screen = projectWorld(cam, target.x, target.y, target.z);
  const onScreen = screen && screen[0] > 60 && screen[0] < VIEW.width - 60 && screen[1] > 60 && screen[1] < VIEW.height - 90;
  if (onScreen) {
    const pulse = 15 + Math.sin(time * 4.2) * 2.4;
    ctx.strokeStyle = gate ? COLOURS.amberBright : COLOURS.green;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(screen[0], screen[1] - pulse);
    ctx.lineTo(screen[0] + pulse, screen[1]);
    ctx.lineTo(screen[0], screen[1] + pulse);
    ctx.lineTo(screen[0] - pulse, screen[1]);
    ctx.closePath(); ctx.stroke();
    label(ctx, gate ? `RING ${sortie.gateIndex + 1} · ${distText}` : `LANTERN FIELD · ${distText}`,
      screen[0], screen[1] - pulse - 48, 17, gate ? COLOURS.amberBright : COLOURS.green, 'center', 800);
  } else {
    // Edge arrow swung by the bearing error (and a nudge up/down for height).
    const err = bearingErrorTo(plane, target);
    const cx = VIEW.width / 2;
    const cy = VIEW.height / 2 - 30;
    const rx = 430;
    const ry = 215;
    const ax = cx + Math.sin(clamp(err, -1.5, 1.5)) * rx;
    const ay = cy - clamp((target.y - plane.y) / 260, -1, 1) * ry * 0.55 + (Math.abs(err) > 1.5 ? 120 : 0);
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(clamp(err, -1.65, 1.65));
    ctx.fillStyle = gate ? COLOURS.amberBright : COLOURS.green;
    ctx.beginPath();
    ctx.moveTo(0, -21); ctx.lineTo(14, 13); ctx.lineTo(0, 5); ctx.lineTo(-14, 13);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    label(ctx, gate ? `RING ${sortie.gateIndex + 1} · ${distText}` : `FIELD · ${distText}`,
      ax, ay + 38, 16, gate ? COLOURS.amberBright : COLOURS.green, 'center', 800);
  }
  // Flight-path marker at the centre of the view.
  ctx.strokeStyle = 'rgba(143,232,255,0.85)';
  ctx.lineWidth = 2.2;
  const cx = VIEW.width / 2;
  const cy = VIEW.height / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - 13, cy);
  ctx.moveTo(cx + 13, cy); ctx.lineTo(cx + 26, cy);
  ctx.moveTo(cx, cy - 20); ctx.lineTo(cx, cy - 13);
  ctx.stroke();
}

function drawWarnings(ctx, plane, sortie, time) {
  const warnings = [];
  if (plane.stalled && !plane.onGround) warnings.push(['STALL', COLOURS.red]);
  if (plane.speed > 88 && !plane.onGround) warnings.push(['OVERSPEED', COLOURS.red]);
  if (plane.fuel < 16 && plane.fuel > 0) warnings.push(['LOW FUEL', '#facc15']);
  if (plane.engineOut) warnings.push(['ENGINE OUT — GLIDE', COLOURS.red]);
  if (!plane.onGround && altitudeAboveGround(plane) < 26 && plane.vy < -4.5) warnings.push(['SINK RATE', COLOURS.red]);
  if (Math.abs(plane.x) > 3900 || Math.abs(plane.z) > 3900) warnings.push(['EDGE OF CHART — TURN BACK', '#facc15']);
  const guidance = approachGuidance(plane);
  if (gatesRemaining(sortie) === 0 && guidance.onFinal && !plane.onGround) {
    const slopeText = guidance.redLamps === 2 ? 'PAPI 2R 2W · ON SLOPE'
      : guidance.redLamps < 2 ? 'PAPI · TOO HIGH' : 'PAPI · TOO LOW';
    warnings.push([slopeText, guidance.redLamps === 2 ? COLOURS.green : '#facc15']);
  }
  warnings.slice(0, 3).forEach(([text, colour], i) => {
    const flash = Math.sin(time * 7) > -0.25;
    if (!flash && colour === COLOURS.red) return;
    const w = 300;
    const x = VIEW.width / 2 - w / 2;
    const y = 196 + i * 42;
    ctx.beginPath(); ctx.roundRect(x, y, w, 36, 9);
    ctx.fillStyle = 'rgba(40,10,8,0.72)'; ctx.fill();
    ctx.strokeStyle = colour; ctx.lineWidth = 1.6; ctx.stroke();
    label(ctx, text, VIEW.width / 2, y + 19, 18, colour, 'center', 800);
  });
}

export function drawHud(ctx, view) {
  const { cam, plane, sortie, time, cockpit, banner, bannerUntil, popup } = view;
  drawCompassTape(ctx, plane);
  drawSpeedAltitude(ctx, plane, sortie);
  drawTargetGuide(ctx, cam, plane, sortie, time);
  drawWarnings(ctx, plane, sortie, time);
  if (cockpit) {
    drawGaugeCluster(ctx, VIEW.width / 2, COCKPIT_PANEL.y + 104, 54, plane);
    // Throttle / fuel / hull as slim strips flanking the panel gauges.
    bar(ctx, COCKPIT_PANEL.x + 26, COCKPIT_PANEL.y + 34, 148, plane.throttle, COLOURS.amber, 'THROTTLE', `${Math.round(plane.throttle * 100)}%`);
    bar(ctx, COCKPIT_PANEL.x + 26, COCKPIT_PANEL.y + 92, 148, plane.fuel / 100,
      plane.fuel < 18 ? COLOURS.red : COLOURS.green, 'FUEL', `${Math.round(plane.fuel)}`);
    bar(ctx, COCKPIT_PANEL.x + 26, COCKPIT_PANEL.y + 150, 148, plane.hull / 100, COLOURS.cyan, 'HULL', `${Math.round(plane.hull)}%`);
    const sx = COCKPIT_PANEL.x + COCKPIT_PANEL.w - 178;
    label(ctx, sortie.mission.name.toUpperCase(), sx, COCKPIT_PANEL.y + 40, 15, COLOURS.amber, 'left', 800);
    label(ctx, `RINGS ${sortie.gateIndex}/${sortie.mission.gates.length}`, sx, COCKPIT_PANEL.y + 74, 19, COLOURS.cream, 'left', 800);
    label(ctx, `SCORE ${sortie.score.toLocaleString('en-US')}`, sx, COCKPIT_PANEL.y + 108, 19, COLOURS.amberBright, 'left', 800);
    label(ctx, formatClock(sortie.time), sx, COCKPIT_PANEL.y + 142, 19, COLOURS.cream, 'left', 800);
  } else {
    drawBars(ctx, plane);
    drawScoreCard(ctx, sortie, plane);
    drawChart(ctx, plane, sortie);
    // Lit instrument cluster riding under the aeroplane.
    panel(ctx, VIEW.width / 2 - 252, VIEW.height - 138, 504, 122, 16);
    drawGaugeCluster(ctx, VIEW.width / 2, VIEW.height - 77, 47, plane);
  }
  if (banner && time < bannerUntil) {
    ctx.save();
    ctx.globalAlpha = clamp(bannerUntil - time, 0, 1);
    const w = Math.max(420, banner.length * 15.5);
    panel(ctx, VIEW.width / 2 - w / 2, 150, w, 44, 12);
    label(ctx, banner, VIEW.width / 2, 173, 23, COLOURS.amberBright, 'center', 800);
    ctx.restore();
  }
  if (popup && time < popup.until) {
    const age = clamp(time - (popup.started ?? time), 0, 1.7);
    ctx.save();
    ctx.globalAlpha = clamp((popup.until - time) / 0.6, 0, 1);
    label(ctx, popup.text, VIEW.width / 2, VIEW.height / 2 - 118 - age * 30, 34, COLOURS.green, 'center', 800);
    ctx.restore();
  }
}

// ---- title, pause and debrief screens ---------------------------------------------

export function titleButtons() {
  return [0, 1, 2].map((i) => ({ x: VIEW.width / 2 - 330 + i * 228, y: 452, w: 212, h: 118, mission: i }));
}
export function debriefButtons() {
  return [
    { x: VIEW.width / 2 - 238, y: 548, w: 220, h: 56, action: 'again' },
    { x: VIEW.width / 2 + 18, y: 548, w: 220, h: 56, action: 'menu' },
  ];
}
function button(ctx, rect, text, sub, active, hover) {
  ctx.beginPath(); ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 14);
  ctx.fillStyle = active ? 'rgba(255,180,84,0.92)' : hover ? 'rgba(24,40,58,0.92)' : 'rgba(13,24,38,0.85)';
  ctx.fill();
  ctx.strokeStyle = active ? '#ffe2ae' : COLOURS.panelEdge;
  ctx.lineWidth = active ? 2.6 : 1.6;
  ctx.stroke();
  label(ctx, text, rect.x + rect.w / 2, rect.y + rect.h / 2 - (sub ? 13 : 0), 21,
    active ? '#2a1a08' : COLOURS.cream, 'center', 800);
  if (sub) label(ctx, sub, rect.x + rect.w / 2, rect.y + rect.h / 2 + 17, 14,
    active ? '#5a3c14' : COLOURS.dim, 'center', 600);
}

export function drawTitle(ctx, missions, selected, hover, time) {
  const grad = ctx.createLinearGradient(0, 0, VIEW.width, 0);
  grad.addColorStop(0, 'rgba(8,14,24,0.46)');
  grad.addColorStop(0.5, 'rgba(8,14,24,0.13)');
  grad.addColorStop(1, 'rgba(8,14,24,0.46)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  label(ctx, 'LANTERN COAST', VIEW.width / 2, 108, 84, COLOURS.cream, 'center', 800);
  label(ctx, 'C O U R I E R', VIEW.width / 2, 168, 44, COLOURS.amberBright, 'center', 800);
  label(ctx, 'Fly the evening mail through the harbour rings — and bring her home to Lantern Field 36.',
    VIEW.width / 2, 214, 21, COLOURS.cream, 'center', 600);
  const mission = missions[selected];
  panel(ctx, VIEW.width / 2 - 430, 248, 860, 86, 14);
  label(ctx, mission.brief, VIEW.width / 2, 278, 19, COLOURS.cream, 'center', 600);
  const windKt = Math.round(Math.hypot(mission.wind.x, mission.wind.z) * 1.944);
  label(ctx, `${mission.gates.length} rings  ·  fuel ${mission.fuel}  ·  wind ${windKt} kt  ·  par ${formatClock(mission.parSeconds)}`,
    VIEW.width / 2, 310, 17, COLOURS.amber, 'center', 700);
  titleButtons().forEach((rect, i) => {
    button(ctx, rect, missions[i].name, `${missions[i].gates.length} rings · key ${i + 1}`,
      i === selected, hover === i);
  });
  const pulse = 0.75 + 0.25 * Math.sin(time * 3);
  ctx.save();
  ctx.globalAlpha = pulse;
  label(ctx, 'ENTER / CLICK A SORTIE TO FLY', VIEW.width / 2, 606, 22, COLOURS.amberBright, 'center', 800);
  ctx.restore();
  label(ctx, 'W/S pitch · A/D bank · Shift/Ctrl throttle · Space flaps · B brake · C cockpit · mouse drag steers · wheel throttle',
    VIEW.width / 2, 648, 16.5, COLOURS.dim, 'center', 600);
  label(ctx, 'P pause · M sound · R restart · H help', VIEW.width / 2, 676, 15, COLOURS.dim, 'center', 600);
}

export function drawDebrief(ctx, sortie, plane, hover) {
  ctx.fillStyle = 'rgba(6,12,20,0.58)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  const won = sortie.status === 'won';
  panel(ctx, VIEW.width / 2 - 360, 92, 720, 436, 18);
  label(ctx, won ? 'MAIL DELIVERED' : 'SORTIE OVER', VIEW.width / 2, 152, 52,
    won ? COLOURS.green : COLOURS.red, 'center', 800);
  label(ctx, sortie.reason, VIEW.width / 2, 196, 19, COLOURS.cream, 'center', 600);
  const rows = [
    ['Rings flown', `${sortie.gateIndex} / ${sortie.mission.gates.length}`],
    ['Ring points', sortie.score.toLocaleString('en-US')],
    ['Landing grade', sortie.landingGrade ? `${sortie.landingGrade}  (+${sortie.bonusBreakdown.gradeBonus})` : '—'],
    ['Fuel remaining', `${Math.round(plane.fuel)}  (+${sortie.bonusBreakdown.fuelBonus})`],
    ['Hull remaining', `${Math.round(plane.hull)}%  (+${sortie.bonusBreakdown.hullBonus})`],
    ['Time', `${formatClock(sortie.time)}  (par ${formatClock(sortie.mission.parSeconds)}, +${sortie.bonusBreakdown.timeBonus})`],
  ];
  rows.forEach(([name, value], i) => {
    const y = 244 + i * 38;
    label(ctx, name, VIEW.width / 2 - 300, y, 19, COLOURS.dim, 'left', 600);
    label(ctx, value, VIEW.width / 2 + 300, y, 19, COLOURS.cream, 'right', 700);
  });
  label(ctx, 'FINAL SCORE', VIEW.width / 2 - 300, 486, 20, COLOURS.amber, 'left', 800);
  label(ctx, sortie.finalScore.toLocaleString('en-US'), VIEW.width / 2 + 300, 488, 38, COLOURS.amberBright, 'right', 800);
  debriefButtons().forEach((rect) => {
    button(ctx, rect, rect.action === 'again' ? 'FLY AGAIN' : 'SORTIE BOARD', null, false, hover === rect.action);
  });
}

export function drawPause(ctx) {
  ctx.fillStyle = 'rgba(6,12,20,0.55)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  panel(ctx, VIEW.width / 2 - 300, 190, 600, 330, 18);
  label(ctx, 'PAUSED', VIEW.width / 2, 248, 44, COLOURS.cream, 'center', 800);
  const lines = [
    'W / S or ↑ / ↓ — pitch        A / D or ← / → — bank',
    'Shift / Ctrl or + / − — throttle     wheel — throttle',
    'Space — flaps      B — brake      C — cockpit view',
    'Drag mouse — steer      M — sound      R — restart',
    '',
    'Thread every gold ring, then land on runway 36',
    'and roll to a stop. Watch fuel, hull and the stall.',
  ];
  lines.forEach((line, i) => label(ctx, line, VIEW.width / 2, 306 + i * 30, 17.5, COLOURS.dim, 'center', 600));
  label(ctx, 'P or ESC to resume', VIEW.width / 2, 500, 18, COLOURS.amberBright, 'center', 800);
}
