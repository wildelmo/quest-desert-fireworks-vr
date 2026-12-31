import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, Vector3 } from 'three';
import { Conductor } from '../src/conductor.js';
import { launchEcho, starSkip } from '../src/echo.js';
import { ARCH, clearArch } from '../src/echo-shore.js';
import { onLake } from '../src/playa.js';
import { skipPath } from '../src/star-drop.js';

// Run the actual recipes with a deterministic clock and count all scheduled
// work, including stars that are still waiting to ignite at the first break.
function rig() {
  const calls = [],
    events = [];
  const count = { points: 0, ribbons: 0 };
  const fw = {
    time: 0,
    mortarShot(p, opts) {
      launchEcho(this, p, opts);
    },
    schedule(delay, fn) {
      events.push({ at: this.time + delay, fn });
    },
    flashes: { flash() {} },
    flashSprites: { burst() {} },
    ambientPulse: { color: new Color() },
    pool: {
      spawn(n, fill) {
        for (let i = 0; i < n; ++i) fill(i);
      },
      set(...args) {
        assert.ok(args.every(Number.isFinite));
        count.points++;
      },
      trails: {
        add() {
          count.ribbons++;
        },
      },
    },
    audio: {
      play(name, p, opts) {
        calls.push({ name, p: p.clone(), time: fw.time, opts });
        return name === 'boomBig' ? {} : null;
      },
      boom(p) {
        this.play('reply', p);
      },
    },
  };
  function drain() {
    while (events.length) {
      events.sort((a, b) => b.at - a.at);
      const { at, fn } = events.pop();
      fw.time = at;
      fn();
    }
  }
  return { fw, calls, count, drain };
}

for (const [index, name, tail, time, points, ribbons] of [
  [0, 'Crown', 'fall', 1.36, 5208, 210],
  [2, 'Orbit', 'chase', 1.04, 4159, 97],
]) {
  test(name + ' opens overhead and schedules its sound and delayed break within budget', () => {
    const { fw, calls, count, drain } = rig();
    const director = new Conductor(fw, { show: { running: false } });
    director.index = index;
    const eye = new Vector3(0, 1.65, 0);
    director.launch(eye, new Vector3(0, 1, 0), 'left');
    eye.set(30, 0, 10);
    drain();
    assert.deepEqual(
      calls.map((c) => c.name),
      ['lift', 'whoosh', 'boomBig', tail, 'reply']
    );
    assert.equal(calls[2].time, time);
    assert.ok(calls[2].p.distanceTo(new Vector3(0, 95.65, 0)) < 1e-6);
    assert.ok(calls[3].opts.decorative && calls[3].opts.delayBySound);
    assert.ok(calls[4].time > time + 1);
    assert.ok(count.points > 3000 && count.points <= points);
    assert.ok(count.ribbons > 80 && count.ribbons <= ribbons);
  });
}

test('a low toss crosses water three times, clears the arch and answers in reverse', () => {
  const start = new Vector3(0.2, 1.4, -1);
  assert.equal(skipPath(start, new Vector3(0.1, 0, -0.1)), null);
  assert.equal(skipPath(start, new Vector3(0, 0, 8)), null);
  assert.equal(skipPath(start, new Vector3(0, 8, 0)), null);
  const route = skipPath(start, new Vector3(-4, 1, -8));
  const { path } = route;
  start.set(40, 1, 80);
  assert.equal(path[0].x, 0.2);
  for (const p of path.slice(1, 4)) assert.ok(onLake(p.x, p.z));
  const segment = path[4].clone().sub(path[3]).setY(0);
  const toGate = new Vector3(ARCH.x - path[3].x, 0, ARCH.z - path[3].z);
  assert.ok(segment.length() > toGate.length() && segment.normalize().dot(toGate.normalize()) > 0.999);
  assert.ok(clearArch(ARCH.x, ARCH.z));
  for (const x of [-18.8, 21.8]) {
    assert.ok(!clearArch(ARCH.x + x * Math.cos(ARCH.yaw), ARCH.z - x * Math.sin(ARCH.yaw)));
  }
  const { fw, calls, count, drain } = rig();
  starSkip(fw, route, { a: 0x00eac7, b: 0x247dff });
  drain();
  const positions = (name) => calls.filter((c) => c.name === name).map((c) => c.p);
  assert.deepEqual(positions('shot'), path.slice(1, 4));
  assert.deepEqual(positions('lift'), path.slice(1, 4).reverse());
  assert.equal(positions('reply').length, 3);
  assert.ok(count.points <= 5145 && count.ribbons <= 227);
});

test('rapid two-hand volleys keep launching without exhausting the point pool', () => {
  const { fw, calls, count, drain } = rig();
  const director = new Conductor(fw, { show: { running: false } });
  const origin = new Vector3(0, 1.65, 0);
  const aim = new Vector3(0, 0.52, -1).normalize();
  for (let tick = 0; tick < 46; tick++) {
    fw.time = tick * 0.35;
    for (const hand of [0, 1]) {
      director.index = hand * 2;
      assert.ok(director.launch(origin, aim, hand));
    }
  }
  drain();
  assert.equal(calls.filter((c) => c.name === 'lift').length, 92);
  assert.equal(calls.filter((c) => c.name === 'boomBig').length, 2);
  assert.ok(count.points < 85000);
});
