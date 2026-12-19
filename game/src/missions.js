// Sorties over the Lantern Coast: carry the evening mail through a chain of
// lit harbour rings and bring the aeroplane home to Lantern Field. Three
// missions trade ring count, wind, fuel and light against each other.
// Pure logic — gate geometry, scoring and win/lose judgement live here so the
// Node harness can fly a whole sortie without a browser.

import { RUNWAY, clamp, angleDelta } from './config.js';
import { onRunway } from './terrain.js';

// A gate: centre, radius, and the direction of travel through it (radians).
// The normal is derived from the course so rings always face the pilot.
function course(points, radius) {
  return points.map(([x, y, z], i) => {
    const prev = i === 0 ? [RUNWAY.x, y, 380] : points[i - 1];
    const dx = x - prev[0];
    const dz = z - prev[2];
    const len = Math.hypot(dx, dz) || 1;
    return { x, y, z, radius, nx: dx / len, nz: dz / len, heading: Math.atan2(dx, -dz) };
  });
}

export const MISSIONS = [
  {
    id: 'evening-mail',
    name: 'Evening Mail',
    brief: 'Six harbour rings in the last of the light. Learn the coast, mind the fuel, land her gently.',
    palette: 'dusk',
    fuel: 100,
    wind: { x: 2.5, z: 1.0, gust: 1.2 },
    parSeconds: 300,
    gates: course([
      [0, 165, -1250], // north over the plain, straight off the climb-out
      [-760, 185, -2050], // past the lighthouse
      [-1650, 215, -1300], // out over the open water
      [-1500, 195, 150], // down the sea lane
      [-520, 170, 1250], // turning for home along the shore
      [430, 205, 1080], // over the village rooftops, then final approach
    ], 52),
  },
  {
    id: 'storm-mail',
    name: 'Storm Mail',
    brief: 'Nine tighter rings, a crosswind off the sea and a short tank. Throttle discipline pays.',
    palette: 'stormdusk',
    fuel: 82,
    wind: { x: 9.5, z: -3.5, gust: 4.5 },
    parSeconds: 390,
    gates: course([
      [120, 150, -1150],
      [-620, 175, -1900],
      [-1500, 205, -2050],
      [-1900, 230, -900],
      [-1550, 200, 350],
      [-820, 165, 1150],
      [60, 190, 1500],
      [760, 225, 950],
      [620, 190, -150],
    ], 42),
  },
  {
    id: 'night-lanterns',
    name: 'Night Lanterns',
    brief: 'Eight rings by lantern light. The strip lights and the PAPI are your friends; the hills are not.',
    palette: 'night',
    fuel: 92,
    wind: { x: -4.0, z: 2.0, gust: 2.0 },
    parSeconds: 360,
    gates: course([
      [-80, 175, -1300],
      [-900, 200, -2150],
      [-1750, 235, -1100],
      [-1350, 210, 450],
      [-420, 180, 1400],
      [520, 215, 1250],
      [980, 240, 250],
      [520, 200, -650],
    ], 46),
  },
];

export function createSortie(mission) {
  return {
    mission,
    status: 'flying', // flying | won | lost
    reason: '',
    gateIndex: 0,
    gatesFlown: [], // {centreDistance, points} per ring
    nearMissArmed: true,
    score: 0,
    time: 0,
    banner: '',
    bannerUntil: 0,
    landingGrade: null,
    finalScore: null,
  };
}

export const currentGate = (sortie) => sortie.mission.gates[sortie.gateIndex] ?? null;
export const gatesRemaining = (sortie) => sortie.mission.gates.length - sortie.gateIndex;

export function distanceToGate(plane, gate) {
  return Math.hypot(plane.x - gate.x, plane.y - gate.y, plane.z - gate.z);
}
// Bearing error to the next ring, for the HUD guide arrow: 0 = dead ahead.
export function bearingErrorTo(plane, target) {
  const bearing = Math.atan2(target.x - plane.x, -(target.z - plane.z));
  return angleDelta(plane.heading, bearing);
}

// Did the segment prev->now pierce the ring? Returns centre distance or null.
export function gateCrossing(prev, now, gate) {
  const d0 = (prev.x - gate.x) * gate.nx + (prev.z - gate.z) * gate.nz;
  const d1 = (now.x - gate.x) * gate.nx + (now.z - gate.z) * gate.nz;
  if (!(d0 < 0 && d1 >= 0)) return null;
  const t = d0 / (d0 - d1);
  const px = prev.x + (now.x - prev.x) * t;
  const py = prev.y + (now.y - prev.y) * t;
  const pz = prev.z + (now.z - prev.z) * t;
  const radial = Math.hypot(px - gate.x, py - gate.y, pz - gate.z);
  return radial <= gate.radius ? radial : -radial; // negative: pierced the plane, missed the ring
}

function finish(sortie, plane, won, reason) {
  sortie.status = won ? 'won' : 'lost';
  sortie.reason = reason;
  if (won) {
    const gradeBonus = { S: 1500, A: 1000, B: 600, C: 300, D: 100 }[sortie.landingGrade ?? 'C'];
    const fuelBonus = Math.round(plane.fuel * 8);
    const hullBonus = Math.round(plane.hull * 5);
    const timeBonus = Math.max(0, Math.round((sortie.mission.parSeconds - sortie.time) * 4));
    sortie.finalScore = sortie.score + gradeBonus + fuelBonus + hullBonus + timeBonus;
    sortie.bonusBreakdown = { gradeBonus, fuelBonus, hullBonus, timeBonus };
  } else {
    sortie.finalScore = sortie.score;
    sortie.bonusBreakdown = { gradeBonus: 0, fuelBonus: 0, hullBonus: 0, timeBonus: 0 };
  }
}

// One tick of judgement. prev is the plane position before physics stepped;
// events are the physics events from that step. Returns banner-worthy happenings.
export function updateSortie(sortie, plane, prev, dt, events) {
  const happenings = [];
  if (sortie.status !== 'flying') return happenings;
  sortie.time += dt;

  const gate = currentGate(sortie);
  if (gate && !plane.onGround) {
    const crossing = gateCrossing(prev, plane, gate);
    if (crossing !== null && crossing >= 0) {
      const centreBonus = Math.round(300 * (1 - crossing / gate.radius));
      const points = 400 + centreBonus;
      sortie.score += points;
      sortie.gatesFlown.push({ centreDistance: crossing, points });
      sortie.gateIndex += 1;
      sortie.nearMissArmed = true;
      happenings.push({ type: 'gate', points, centre: crossing < gate.radius * 0.3,
        flown: sortie.gateIndex, total: sortie.mission.gates.length });
      if (sortie.gateIndex >= sortie.mission.gates.length) {
        happenings.push({ type: 'all-gates', message: 'Mail delivered — bring her home to Lantern Field 36' });
      }
    } else if (crossing !== null && crossing < 0 && -crossing < gate.radius * 1.9 && sortie.nearMissArmed) {
      sortie.nearMissArmed = false;
      happenings.push({ type: 'near-miss', message: 'So close — circle back through the ring' });
    }
  }

  for (const event of events) {
    if (event.type === 'crashed') finish(sortie, plane, false, 'The aeroplane came down hard and will not fly again.');
    else if (event.type === 'ditched') finish(sortie, plane, false, 'Ditched in the sea. The mail is wet; the pilot is luckier.');
    else if (event.type === 'airframe-failure') finish(sortie, plane, false, 'The airframe gave up under the strain.');
    else if (event.type === 'touchdown-strip' || event.type === 'touchdown-rough') {
      sortie.landingGrade = event.verdict.grade;
      happenings.push({ type: 'touchdown', verdict: event.verdict });
    } else if (event.type === 'engine-out') {
      happenings.push({ type: 'engine-out', message: 'Tank dry — glide her home' });
    }
  }
  if (sortie.status !== 'flying') return happenings;

  // Rolling to a stop ends the story, one way or the other.
  if (plane.onGround && plane.airborneOnce && plane.speed < 2.2) {
    if (onRunway(plane.x, plane.z)) {
      if (gatesRemaining(sortie) === 0) {
        finish(sortie, plane, true, 'Mail delivered and the aeroplane home in one piece.');
        happenings.push({ type: 'won' });
      } else if (plane.fuel <= 0) {
        finish(sortie, plane, false, 'Home safe, but the mail never went out — the tank ran dry.');
      }
      // Otherwise she is merely parked mid-sortie: throttle up and go again.
    } else {
      finish(sortie, plane, false, plane.fuel <= 0
        ? 'Down in a field with a dry tank. The walk home is long.'
        : 'Stranded off the strip. The mail waits for a tractor, not a pilot.');
    }
  }
  return happenings;
}

// Glide-path readout for final approach: how far above/below a 3.5 degree
// slope to the threshold the aeroplane sits, and the PAPI lamps that implies.
export function approachGuidance(plane) {
  const thresholdZ = RUNWAY.zMax - 60; // aiming point just inside the south threshold
  const distance = Math.max(0, plane.z - thresholdZ); // metres still to run, approaching from the south
  const idealHeight = RUNWAY.elevation + Math.tan(0.061) * distance;
  const deviation = plane.y - idealHeight; // + high, - low
  const lamps = deviation > 26 ? 0 : deviation > 9 ? 1 : deviation > -9 ? 2 : deviation > -26 ? 3 : 4;
  // lamps = number of red PAPI lights (2 red / 2 white = on slope)
  return { distance, idealHeight, deviation, redLamps: lamps, onFinal: Math.abs(plane.x) < 260 && distance > 0 && distance < 2600 };
}

export const clampScore = (v) => clamp(Math.round(v), 0, 999999);
