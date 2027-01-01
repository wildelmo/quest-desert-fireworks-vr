import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, Vector3 } from 'three';
import { Conductor } from '../src/conductor.js';
import { starSkip } from '../src/echo.js';
import { FireworksSystem } from '../src/fireworks.js';
import { terrainHeight } from '../src/terrain.js';
import { ARCH, clearArch, sparkLife, traceArch } from '../src/echo-shore.js';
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
    groundHeight: terrainHeight,
    utilFlashes: { flash() {} },
    burst(p) {
      calls.push({ name: 'burst', p: p.clone(), time: this.time });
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
        assert.ok(args.every((v, i) => Number.isFinite(v) || (i === 16 && v === undefined)));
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
  Object.setPrototypeOf(fw, FireworksSystem.prototype);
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

test('each skip keeps the throw bearing with small, unbiased deflection', () => {
  const origin = new Vector3(.2, 1.4, -1);
  for (const angle of [-45, -20, 0, 20, 45]) {
    const a = angle * Math.PI / 180;
    const dir = new Vector3(Math.sin(a), 0, -Math.cos(a));
    for (const speed of [4, 10, 14]) {
      for (const spin of [0, .5, 1]) {
        const route = skipPath(origin, dir.clone().multiplyScalar(speed), () => spin);
        assert.ok(route, `no skip at ${angle} degrees, speed ${speed}, spin ${spin}`);
        for (const [i, arc] of route.arcs.entries()) {
          const bearing = arc.vel.clone().setY(0).normalize();
          assert.ok(bearing.dot(dir) > .999);
          const side = bearing.x * -dir.z + bearing.z * dir.x;
          if (i === 0 || spin === .5) assert.ok(Math.abs(side) < 1e-6);
          else assert.ok(side * (spin - .5) > 0);
          if (i < 3) assert.ok(onLake(arc.end.x, arc.end.z));
        }
        for (const { start, vel, duration, gravity } of [...route.arcs, ...route.replies]) {
          assert.equal(sparkLife(...start, ...vel, duration, gravity, .105), duration);
        }
      }
    }
  }
});

test('a low toss crosses water three times and answers in reverse', () => {
  const start = new Vector3(0.2, 1.4, -1);
  assert.equal(skipPath(start, new Vector3(0.1, 0, -0.1)), null);
  assert.equal(skipPath(start, new Vector3(0, 0, 8)), null);
  assert.equal(skipPath(start, new Vector3(0, 8, 0)), null);
  const route = skipPath(start, new Vector3(-4, 1, -8));
  const path = [route.arcs[0].start, ...route.arcs.map(arc => arc.end)];
  start.set(40, 1, 80);
  assert.equal(path[0].x, 0.2);
  for (const p of path.slice(1, 4)) assert.ok(onLake(p.x, p.z));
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

function local(u, y, depth) {
  const c = Math.cos(ARCH.yaw), s = Math.sin(ARCH.yaw);
  return new Vector3(ARCH.x + c*u + s*depth, y, ARCH.z - s*u + c*depth);
}

test('falling sparks and trails stop at sandstone but cross the open arch', () => {
  const top = local(0, 65, 0);
  const t = sparkLife(...top, 0, -10, 0, 5, 1, .2);
  const hit = traceArch(top, local(0, 0, 0));
  const k = -Math.expm1(-.2 * t) / .2;
  const last = top.y - 10 * k - 9.81 * (t - k) / .2;
  assert.ok(t < 5 && last > hit.point.y && last - hit.point.y < 1.5);
  const from = local(0, 4, 45), vel = local(0, 4, -45).sub(from);
  assert.equal(sparkLife(...from, ...vel, 1.5, 0, .2), 1.5);
});

test('continuous rock sweeps resolve both faces, the western shelves and the roof but leave the opening clear', () => {
  for (const [x, h] of [[-52, 1], [-37, 10], [-18, 18], [0, 31], [20, 11]]) {
    const front = local(x, h, 50), rear = local(x, h, -50);
    const entry = traceArch(front, rear), exit = traceArch(rear, front);
    assert.ok(entry && exit);
    assert.ok(entry.fraction < 0.5 && exit.fraction < 0.5);
    assert.ok(entry.normal.dot(front.clone().sub(rear)) > 0);
    assert.ok(exit.normal.dot(rear.clone().sub(front)) > 0);
    assert.ok(entry.point.distanceTo(front.clone().lerp(rear, entry.fraction)) < 1e-6);
  }
  const top = local(0, 65, 0), bottom = local(0, 1, 0);
  assert.ok(traceArch(bottom, top).normal.y < 0);
  assert.ok(traceArch(top, bottom).normal.y > 0);
  assert.equal(traceArch(local(0, 4, 45), local(0, 4, -45)), null);
  assert.equal(traceArch(bottom, bottom), null);
  assert.equal(traceArch(local(0, 51, 50), local(0, 51, -50)), null);
  const player = { position: local(-49, 1.6, 1) };
  assert.equal(clearArch(player.position.x, player.position.z, player), false);
  assert.ok(clearArch(player.position.x, player.position.z));
});

test('shallow and square impacts shed energy and redirect the shell away from the rock', () => {
  const { fw } = rig();
  for (const direction of [new Vector3(0, -18, 0), new Vector3(30, -3, 1)]) {
    const impact = { point: new Vector3(), normal: new Vector3(0, 1, 0) };
    const speed = direction.length();
    fw._rockBounce(impact, direction, new Color(0xffffff));
    assert.ok(impact.point.y > 0 && direction.y > 0 && direction.length() < speed);
  }
});

test('all six aimed shells bounce at the picked face and keep their fuse, including a loop replay', () => {
  for (let i = 0; i < 6; i++) {
    for (const target of [local(-24, 15, 0), local(0, 32, 0), local(21, 12, 0)]) {
      const { fw, calls, drain } = rig();
      const director = new Conductor(fw, { show: { running: false }, detonator: {} });
      director.index = i;
      const eye = new Vector3(0, 1.65, 0);
      const hit = traceArch(eye, target);
      director.toggleLoop();
      director.launch(eye, target.clone().sub(eye).normalize(), 'left');
      const cue = director.cues[0];
      const original = cue.velocity.clone();
      assert.ok(clearArch(cue.pad.x, cue.pad.z));
      for (let play = 0; play < 2; play++) {
        const start = fw.time;
        if (play) director.fire(cue);
        drain();
        const thud = calls.find(c => c.name === 'thud');
        const burst = calls.find(c => c.name === 'boomBig' || c.name === 'burst');
        assert.ok(thud && thud.p.distanceTo(hit.point) < 0.15);
        assert.ok(burst && burst.p.distanceTo(hit.point) > 1);
        assert.ok(Math.abs(burst.time - start - cue.flightT) < 1e-6);
        assert.deepEqual(cue.velocity, original);
        calls.length = 0;
      }
    }
  }
});

test('a low shot aimed through the opening clears the far side', () => {
  const { fw, calls, drain } = rig();
  const director = new Conductor(fw, { show: { running: false } });
  const eye = new Vector3(0, 1.65, 0);
  director.launch(eye, local(0, 8, 0).sub(eye).normalize(), 'right');
  drain();
  assert.ok(!calls.some(c => c.name === 'thud'));
  assert.ok(calls.find(c => c.name === 'boomBig').p.z < ARCH.z);
});
