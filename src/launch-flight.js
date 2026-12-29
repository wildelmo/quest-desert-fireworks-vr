// The numbers behind the launch and the landing. No rendering in here, so the
// trajectory, the tower catch and hand flying can be tested on their own.
// Coordinates are pad-local: +x toward the tower, +y up, +z toward camp.
import { clamp } from './utils.js';
import { TOWER_X } from './launch-models.js';

export const MOUNT_Y = 18;
export const CATCH_Y = 27; // height of the engines when the arms take the weight
export const COUNT_FROM = 12;
export const IGNITION = -3;
export const SEPARATION = 33;
export const RETURN_AT = 47; // seconds after liftoff the booster comes back into view

// Five thousand tonnes barely moves at first. Slow off the mount, then building as the tanks empty.
export function stepAscent(s, dt) {
  const a = 1.2 + Math.min(8.8, s.t * 0.55);
  s.v += a * dt;
  s.pitch = clamp((s.t - 9) / 60, 0, 0.4);
  s.y += s.v * Math.cos(s.pitch) * dt;
  s.z -= s.v * Math.sin(s.pitch) * dt;
  s.t += dt;
  return s;
}

export function startReturn(rnd = Math.random) {
  const a = rnd() * 0.9 + 0.2;
  return {
    x: -58 - 20 * a, y: 1500, z: 46 + 26 * rnd(), vx: 0, vy: -215, vz: 0,
    tiltX: 0, tiltZ: 0, thrust: 0, t: 0, result: null,
  };
}

const PUSH = 24; // sideways pull per radian of lean while braking hard
const HOVER_Y = 82; // stop falling here, well above the arms
// steer: null for the autopilot, or { x, z } from -1 to 1 for hand flying.
export function stepReturn(s, dt, steer = null) {
  if (s.result) return s;
  s.t += dt;
  // Descend on the speed a steady 21 m/s² burn can still remove.
  const above = s.y - HOVER_Y;
  let want = above > 0 ? -Math.sqrt(2 * 21 * above + 81) : -9;
  const miss = Math.hypot(s.x, s.z);
  if (above <= 0) want = s.y > CATCH_Y + 12 ? -5.2 : -3.2;
  // the autopilot waits above the arms until it is lined up
  if (!steer && above <= 0 && miss > 5 && s.y < CATCH_Y + 26) want = Math.min(0, -(s.y - CATCH_Y - 14) * 0.5);
  if (s.thrust === 0 && s.vy > want) s.vy -= 9.81 * dt * 0.35; // near terminal speed
  else {
    s.thrust = 1;
    s.vy += clamp((want - s.vy) * 3.2, -9, 30) * dt;
  }
  s.y += s.vy * dt;

  // Sideways only by leaning. The craft answers late, like the real one.
  let ax = 0, az = 0;
  if (s.thrust) {
    if (steer) {
      // The stick asks for a sideways speed, so centering it brakes.
      ax = (steer.x * 13 - s.vx) * 0.9;
      az = (steer.z * 13 - s.vz) * 0.9;
      if (miss < 9) { // the last few metres forgive a little
        ax -= s.x * 0.16;
        az -= s.z * 0.16;
      }
    } else if (s.y < 420) {
      ax = -s.x * 0.24 - s.vx * 0.95;
      az = -s.z * 0.24 - s.vz * 0.95;
    }
  }
  const lean = 0.17;
  s.tiltZ += (clamp(-ax / PUSH, -lean, lean) - s.tiltZ) * Math.min(1, dt * 2.6);
  s.tiltX += (clamp(az / PUSH, -lean, lean) - s.tiltX) * Math.min(1, dt * 2.6);
  s.vx += -s.tiltZ * PUSH * dt;
  s.vz += s.tiltX * PUSH * dt;
  s.x += s.vx * dt;
  s.z += s.vz * dt;

  if (s.y <= CATCH_Y + 0.6 && s.y > CATCH_Y - 5 && Math.hypot(s.x, s.z) < 3.6) s.result = 'caught';
  else if (s.x > TOWER_X - 11 && s.y < 146 && Math.abs(s.z) < 11) s.result = 'tower';
  else if (s.y < 19 && Math.hypot(s.x, s.z) < 15) s.result = 'ground';
  else if (s.y < 1) s.result = 'ground';
  return s;
}
