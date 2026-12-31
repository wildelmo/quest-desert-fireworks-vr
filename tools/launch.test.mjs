import test from 'node:test';
import assert from 'node:assert/strict';
import { stepAscent, startReturn, stepReturn, SEPARATION, CATCH_Y } from '../src/launch-flight.js';
import { landingMark } from '../src/flight-panel.js';
import { mulberry32 } from '../src/utils.js';

test('the radar stays aligned with the stick through a view change and zooms in on approach', () => {
  assert.deepEqual(landingMark({ x: 0, z: 0 }, 0), { x: 0, y: 0, distance: 0 });
  const west = landingMark({ x: -7, z: 0 }, 0);
  assert.equal(west.x, -0.5);
  const turned = landingMark({ x: -7, z: 0 }, Math.PI / 2);
  assert.ok(Math.abs(turned.x) < 1e-9);
  assert.equal(turned.y, -0.5);
  const far = landingMark({ x: 60, z: -80 }, 0);
  assert.equal(far.distance, 100);
  assert.equal(Math.hypot(far.x, far.y), 1);
});

const fly = (hz, pilot, seed = 1) => {
  const s = startReturn(mulberry32(seed));
  let lean = 0, slowest = 0;
  for (let i = 0; i < 90 * hz && !s.result; i++) {
    stepReturn(s, 1 / hz, pilot?.(s) ?? null);
    lean = Math.max(lean, Math.hypot(s.tiltX, s.tiltZ));
    slowest = Math.max(slowest, s.vy);
  }
  return { ...s, lean, slowest };
};

test('the climb is slow off the pad and high by staging', () => {
  const s = { t: 0, v: 0, y: 18, z: 0, pitch: 0 };
  while (s.t < 5) stepAscent(s, 1 / 72);
  assert.ok(s.y > 40 && s.y < 90, 'about half its own height in five seconds: ' + s.y);
  while (s.t < SEPARATION) stepAscent(s, 1 / 72);
  assert.ok(s.y > 1800 && s.y < 5000, 'staging height ' + s.y);
});

test('the autopilot always reaches the arms, at any frame rate', () => {
  for (const hz of [20, 36, 72, 120]) for (let seed = 1; seed <= 40; seed++) {
    const s = fly(hz, null, seed);
    assert.equal(s.result, 'caught', `${hz} Hz seed ${seed}: ${s.result} at ${s.x.toFixed(1)}, ${s.y.toFixed(1)}, ${s.z.toFixed(1)}`);
    assert.ok(s.vy > -6 && Math.abs(s.y - CATCH_Y) < 1.5, 'soft catch');
    assert.ok(s.t > 12 && s.t < 45, 'time ' + s.t);
    assert.ok(s.lean < 0.26);
    assert.ok(s.slowest < 2, 'never climbs away');
  }
});

test('a steady hand can catch it, and letting it drift misses', () => {
  let caught = 0;
  for (let seed = 1; seed <= 20; seed++) {
    // A person: reacts to where it was a third of a second ago, in rough pushes.
    const seen = [];
    const hand = (s) => {
      seen.push([s.x + s.vx * 1.9, s.z + s.vz * 1.9]);
      const [x, z] = seen[Math.max(0, seen.length - 24)];
      const push = (e) => (Math.abs(e) < 1 ? 0 : Math.max(-1, Math.min(1, Math.round(-e / 6) / 2 || -Math.sign(e) * 0.25)));
      return { x: push(x), z: push(z) };
    };
    if (fly(72, hand, seed).result === 'caught') caught++;
    assert.notEqual(fly(72, () => ({ x: 0, z: 0 }), seed).result, 'caught');
  }
  assert.ok(caught >= 15, 'caught ' + caught + ' of 20');
});

test('flying into the tower counts', () => {
  assert.equal(fly(72, (s) => ({ x: 1, z: Math.max(-1, Math.min(1, -(s.z + s.vz * 2) / 8)) })).result, 'tower');
});
