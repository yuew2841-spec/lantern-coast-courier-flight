// Lantern Coast Courier — shared constants for the world, the aeroplane and the HUD.
// Pure data only: every module (and the Node test harness) may import this file.

export const WORLD = {
  seaLevel: 0,
  bounds: 4200, // soft edge of the charted coast; a gentle turn-back warning lives beyond it
  gravity: 9.81,
};

export const RUNWAY = {
  x: 0, // centreline easting
  zMin: -450, // far (north) threshold
  zMax: 450, // near (south) threshold, where every sortie starts
  width: 60,
  elevation: 12,
  heading: 0, // radians; 0 = north, the direction of take-off and of a good landing
  name: 'Lantern Field 36',
};

export const PLANE = {
  stallSpeed: 24, // m/s, clean wing
  stallSpeedFlaps: 19, // m/s with flaps down
  rotateSpeed: 31, // m/s at which the nose will lift on the roll
  maxSafeSpeed: 92, // m/s; beyond this the airframe complains, then breaks
  maxPitch: 0.78,
  minPitch: -0.95,
  maxRoll: 1.08, // about 62 degrees of bank
  gearHeight: 2.3, // fuselage centre above the wheels
  fuelCapacity: 100,
};

export const VIEW = {
  width: 1280,
  height: 720,
  focal: 640, // projection focal length in pixels; about a 59 degree vertical field
  nearPlane: 2.2,
  farPlane: 6500,
};

export const COLOURS = {
  ink: '#101820',
  panel: 'rgba(10,18,28,0.72)',
  panelEdge: 'rgba(255,196,110,0.55)',
  amber: '#ffc46e',
  amberBright: '#ffd98f',
  cyan: '#8fe8ff',
  green: '#7fe8a8',
  red: '#ff7a6e',
  cream: '#fff3dd',
  dim: '#b8c7d4',
};

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// Shortest signed angle from a to b, in radians.
export const angleDelta = (a, b) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
export const headingDegrees = (heading) => {
  const deg = Math.round(((heading * 180) / Math.PI) % 360);
  return (deg + 360) % 360;
};
export const formatClock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
// Deterministic 0..1 hash, so scenery is identical on every load and in every screenshot.
export const hash01 = (n) => {
  let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
// Small seeded generator for placing trees, houses and boats once at start-up.
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
