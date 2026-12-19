// Flight model for the little mail plane: arcade-honest physics. Throttle and
// pitch trade speed for height, bank makes the turn, flaps lower the stall,
// wind drifts the track, and the ground is unforgiving in proportion to how
// hard you meet it. Pure logic, no DOM — the Node harness flies this same code.

import { PLANE, RUNWAY, WORLD, clamp, angleDelta } from './config.js';
import { terrainHeight, surfaceHeight, isWater, onRunway, terrainSlope } from './terrain.js';

export function createPlane(start = {}) {
  return {
    x: start.x ?? RUNWAY.x,
    y: start.y ?? RUNWAY.elevation + PLANE.gearHeight,
    z: start.z ?? 380,
    heading: start.heading ?? 0,
    pitch: start.pitch ?? 0,
    roll: start.roll ?? 0,
    speed: start.speed ?? 0, // m/s through the air
    throttle: start.throttle ?? 0,
    fuel: start.fuel ?? PLANE.fuelCapacity,
    hull: start.hull ?? 100,
    flaps: false,
    brake: false,
    onGround: start.onGround ?? true,
    airborneOnce: false,
    stalled: false,
    engineOut: false,
    vy: 0, // vertical speed, m/s, positive climbing
    gForce: 1,
    propAngle: 0,
    lastTouchdown: null,
  };
}

export const stallSpeed = (plane) =>
  (plane.flaps ? PLANE.stallSpeedFlaps : PLANE.stallSpeed) *
  (1 + Math.abs(Math.sin(plane.roll)) * 0.35);

export const altitudeAboveGround = (plane) => plane.y - surfaceHeight(plane.x, plane.z);

// How a touchdown reads: sink rate, speed, alignment and where it happened
// combine into a grade the debrief can quote and a damage bill the hull pays.
export function assessTouchdown(plane, sinkRate) {
  const onStrip = onRunway(plane.x, plane.z);
  const water = isWater(plane.x, plane.z);
  const headingError = Math.abs(angleDelta(plane.heading, RUNWAY.heading));
  const reverseError = Math.abs(angleDelta(plane.heading, RUNWAY.heading + Math.PI));
  const aligned = Math.min(headingError, reverseError);
  const slope = terrainSlope(plane.x, plane.z);
  let quality = 100;
  quality -= Math.max(0, sinkRate - 1.2) * 16;
  quality -= Math.max(0, plane.speed - 38) * 1.6;
  quality -= aligned * 55;
  quality -= Math.abs(plane.roll) * 60;
  if (!onStrip) quality -= 34 + slope * 40;
  const grade = quality >= 88 ? 'S' : quality >= 72 ? 'A' : quality >= 52 ? 'B' : quality >= 30 ? 'C' : 'D';
  const wrecked =
    sinkRate > 7.5 ||
    (water && (sinkRate > 3.4 || plane.speed > 34)) ||
    (!onStrip && (sinkRate > 5.2 || plane.speed > 60 || slope > 0.72)) ||
    Math.abs(plane.roll) > 0.85;
  const damage = wrecked
    ? 100
    : clamp(Math.max(0, sinkRate - 2.4) * 11 + Math.max(0, plane.speed - 46) * 0.9 +
        (!onStrip ? 16 + slope * 22 : 0) + aligned * 14, 0, 85);
  return { onStrip, water, sinkRate, speed: plane.speed, aligned, slope, quality, grade, wrecked, damage };
}

// Advance the aeroplane one step. input: {pitch, roll, throttleDelta, brake}
// with pitch/roll in -1..1 (pitch + = nose up). env: {windX, windZ} in m/s.
// Returns a list of event objects the game shell turns into sound and banners.
export function stepFlight(plane, input, dt, env = {}) {
  const events = [];
  const windX = env.windX ?? 0;
  const windZ = env.windZ ?? 0;

  // --- engine and fuel -------------------------------------------------------
  if (plane.fuel > 0) {
    plane.throttle = clamp(plane.throttle + (input.throttleDelta ?? 0), 0, 1);
    plane.fuel = Math.max(0, plane.fuel - (0.09 + plane.throttle * 0.24) * dt * (env.fuelBurn ?? 1));
    if (plane.fuel === 0 && !plane.engineOut) {
      plane.engineOut = true;
      events.push({ type: 'engine-out' });
    }
  } else {
    plane.throttle = Math.max(0, plane.throttle - dt * 0.8);
  }
  plane.propAngle += dt * (4 + plane.throttle * 46 + plane.speed * 0.22);
  plane.brake = !!input.brake;

  const groundY = surfaceHeight(plane.x, plane.z) + PLANE.gearHeight;

  if (plane.onGround) {
    // --- ground roll: steering with the rudder, braking, rotation -----------
    const rough = !onRunway(plane.x, plane.z);
    const thrust = plane.throttle * 8.6 * (rough ? 0.55 : 1);
    const drag = 0.0016 * plane.speed * plane.speed + (rough ? 1.5 : 0.35);
    const braking = plane.brake ? 7.5 : 0;
    plane.speed = Math.max(0, plane.speed + (thrust - drag - braking) * dt);
    plane.heading += (input.roll ?? 0) * dt * clamp(plane.speed / 26, 0, 1) * 0.55;
    plane.roll += (0 - plane.roll) * Math.min(1, dt * 6);
    plane.y = groundY;
    plane.vy = 0;
    const wantsUp = (input.pitch ?? 0) > 0.25;
    plane.pitch += ((wantsUp && plane.speed > PLANE.rotateSpeed - 6 ? 0.16 : 0) - plane.pitch) * Math.min(1, dt * 3);
    if (wantsUp && plane.speed >= PLANE.rotateSpeed) {
      plane.onGround = false;
      plane.airborneOnce = true;
      plane.pitch = Math.max(plane.pitch, 0.13);
      plane.vy = 1.2;
      events.push({ type: 'liftoff' });
    }
  } else {
    // --- airborne: pitch and roll answer the stick, speed trades with height
    const authority = clamp(plane.speed / 34, 0.35, 1.15);
    plane.pitch = clamp(plane.pitch + (input.pitch ?? 0) * dt * 0.85 * authority, PLANE.minPitch, PLANE.maxPitch);
    const targetRoll = (input.roll ?? 0) * PLANE.maxRoll;
    plane.roll += clamp(targetRoll - plane.roll, -dt * 2.4, dt * 2.4);
    // A gentle spiral stability: hands off, the nose settles toward level.
    if (!input.pitch) plane.pitch += (0.02 - plane.pitch) * dt * 0.22;

    const stall = stallSpeed(plane);
    const wasStalled = plane.stalled;
    plane.stalled = plane.speed < stall;
    if (plane.stalled && !wasStalled) events.push({ type: 'stall-start' });
    if (plane.stalled) plane.pitch = clamp(plane.pitch - dt * 0.55, PLANE.minPitch, PLANE.maxPitch);

    const thrust = plane.throttle * 9.4;
    const drag = 0.00155 * plane.speed * plane.speed * (plane.flaps ? 1.55 : 1) + (plane.brake ? 1.1 : 0);
    const gravityAlongPath = WORLD.gravity * Math.sin(plane.pitch) * 0.88;
    plane.speed = clamp(plane.speed + (thrust - drag - gravityAlongPath) * dt, 0, 118);

    // Banked lift turns the aeroplane; steep bank also bleeds height.
    const turnRate = (WORLD.gravity * Math.tan(plane.roll)) / Math.max(plane.speed, 17);
    plane.heading += clamp(turnRate, -0.85, 0.85) * dt;
    plane.gForce = 1 / Math.max(0.42, Math.cos(plane.roll)) + Math.max(0, (input.pitch ?? 0)) * clamp(plane.speed / 60, 0, 1) * 0.7;

    const sinkFromStall = plane.stalled ? (stall - plane.speed) * 0.62 : 0;
    const sinkFromBank = (1 - Math.cos(plane.roll)) * plane.speed * 0.055;
    plane.vy = plane.speed * Math.sin(plane.pitch) - sinkFromStall - sinkFromBank;

    // Airframe limits: overspeed and high-G both cost hull.
    if (plane.speed > PLANE.maxSafeSpeed) {
      plane.hull -= (plane.speed - PLANE.maxSafeSpeed) * dt * 0.55;
      if (Math.random() < dt * 2) events.push({ type: 'overspeed' });
    }
    if (plane.gForce > 3.1) plane.hull -= (plane.gForce - 3.1) * dt * 9;
    if (plane.hull <= 0) {
      plane.hull = 0;
      events.push({ type: 'airframe-failure' });
    }
  }

  // --- integrate position (air velocity along heading, plus wind drift) -----
  const horizontal = plane.speed * Math.cos(plane.pitch);
  plane.x += (Math.sin(plane.heading) * horizontal + windX) * dt;
  plane.z += (-Math.cos(plane.heading) * horizontal + windZ) * dt;
  if (!plane.onGround) plane.y += plane.vy * dt;
  plane.y = Math.min(plane.y, 900);

  // --- meeting the ground -----------------------------------------------------
  if (!plane.onGround) {
    const surface = surfaceHeight(plane.x, plane.z) + PLANE.gearHeight;
    if (plane.y <= surface) {
      const sinkRate = Math.max(0, -plane.vy);
      const verdict = assessTouchdown(plane, sinkRate);
      plane.y = surface;
      plane.lastTouchdown = verdict;
      plane.hull = Math.max(0, plane.hull - verdict.damage);
      if (verdict.wrecked || plane.hull <= 0) {
        plane.speed = 0;
        plane.onGround = true;
        events.push({ type: verdict.water ? 'ditched' : 'crashed', verdict });
      } else {
        plane.onGround = true;
        plane.pitch = 0;
        plane.roll *= 0.3;
        plane.vy = 0;
        events.push({ type: verdict.onStrip ? 'touchdown-strip' : 'touchdown-rough', verdict });
      }
    }
  } else {
    // Rolling over a crest or off the graded plain: follow the ground, and if
    // it falls away fast at speed, the aeroplane is flying again whether it
    // meant to or not.
    const surface = surfaceHeight(plane.x, plane.z) + PLANE.gearHeight;
    if (plane.y - surface > 3.2 && plane.speed > PLANE.rotateSpeed) {
      plane.onGround = false;
      plane.vy = 0;
      events.push({ type: 'liftoff' });
    } else {
      plane.y = surface;
    }
    if (isWater(plane.x, plane.z) && plane.speed > 2) {
      plane.speed = Math.max(0, plane.speed - dt * 26);
      if (plane.speed < 2) events.push({ type: 'ditched', verdict: plane.lastTouchdown });
    }
  }

  // Terrain strike while still "airborne" inside a hillside counts as a crash
  // even if the sink rate looked gentle: the slope check in assessTouchdown
  // covers it, but a fast level flight into a ridge arrives here first.
  if (!plane.onGround && plane.y < terrainHeight(plane.x, plane.z) + 1.2 && plane.speed > 44) {
    plane.hull = 0;
    plane.speed = 0;
    plane.onGround = true;
    events.push({ type: 'crashed', verdict: plane.lastTouchdown });
  }

  return events;
}

// Compass point name for a heading, for the HUD and the debrief.
export function compassPoint(heading) {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round((((heading * 180) / Math.PI) % 360 + 360) % 360 / 45) % 8];
}
