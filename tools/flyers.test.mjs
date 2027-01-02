import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Group, Vector3 } from 'three';
import { XRHand } from '../src/input.js';
import { alignPalm, buildGlove, flexGlove } from '../src/grips.js';
import { Flyer } from '../src/jet.js';

function setup(boom = true, rate = 72) {
  const camp = { hitsStand: () => false };
  const sounds = [];
  const audio = {
    play(name) {
      sounds.push(name);
    },
  };
  const trails = [];
  const pool = {
    trails: {
      add(origin, vx, vy, vz, birth, life) {
        trails.push({ origin: origin.clone(), vx, vy, vz, birth, life });
      },
    },
    spawn(n, fill) {
      for (let i = 0; i < n; i++) fill(i);
    },
    set() {},
  };
  const scene = new Scene();
  const toy = new Flyer(scene, pool, audio, camp, boom);
  const grip = new Group();
  const palm = new Vector3(0.4, 1.76, -0.43);
  const hand = { handedness: 'right', up: false };
  const ix = {
    catchTarget(owner, out) {
      if (!hand.up) {
        out.set(0, 1.39, -1.2);
        return null;
      }
      out.copy(palm);
      return hand;
    },
    catchFlyer(item, receiver) {
      assert.ok(item.root.position.distanceTo(palm) < 0.23);
      assert.equal(receiver, hand);
      item.grab(grip);
    },
  };
  let time = 0;
  function step(seconds) {
    for (let i = 0; i < Math.round(seconds * rate); i++) {
      time += 1 / rate;
      toy.update(1 / rate, time, ix);
      assert.ok(Number.isFinite(toy.root.position.lengthSq()));
    }
  }
  function throwToy(x, y, z) {
    scene.add(toy.root);
    toy.root.position.set(0, 1.45, 0);
    toy.release(hand, new Vector3(x, y, z));
  }
  return { toy, hand, palm, step, throwToy, sounds, camp, trails };
}

test('releasing through a snap turn uses only the tracked swing, transformed once', () => {
  for (const speed of [0, 5]) {
    const player = new Group();
    const xr = { getController: () => new Group(), getControllerGrip: () => new Group() };
    const hand = new XRHand(0, { renderer: { xr }, player });
    const dt = 1 / 90;
    for (let i = 0; i < 8; i++) {
      if (i === 5) {
        player.position.set(3, 0, -7);
        player.rotation.y = Math.PI / 2;
      }
      hand.grip.position.set(0.3, 1.4, -0.2 - speed * dt * i);
      hand.update(dt);
      // Model deterministic frame timestamps even on a fast test runner.
      hand._ring[i].t = 10 + i * dt;
    }
    hand._snapshotThrow();
    assert.ok(hand._throwValid);
    assert.ok(hand._throwVel.distanceTo(new Vector3(-speed * 1.15, 0, 0)) < 1e-5);
    assert.ok(hand._throwAng.length() < 0.001);
  }
});

test('a level pointer carries a level jet and each mirrored wing stays between the fingers', () => {
  for (const handedness of ['left', 'right']) {
    const s = handedness === 'left' ? -1 : 1;
    const player = new Group(),
      grip = new Group(),
      pointer = new Group(),
      palm = new Group();
    player.add(grip, pointer);
    player.rotation.y = 0.87;
    grip.position.set(s * 0.31, 1.4, -0.4);
    grip.rotation.set(Math.PI / 4, -0.11 * s, 0);
    grip.add(palm);
    const glove = buildGlove();
    palm.add(glove);
    const jet = setup(false).toy,
      boom = setup().toy;
    jet.grab(palm, handedness);
    boom.grab(palm, handedness);
    for (const roll of [0, 0.5, -0.6]) {
      pointer.rotation.set(roll * 0.6, 0.3, roll);
      alignPalm(palm, grip, pointer);
      const nose = jet.root.getWorldDirection(new Vector3());
      assert.ok(nose.dot(pointer.getWorldDirection(new Vector3())) > 0.999);
      const band = boom.root.localToWorld(new Vector3(-s * 0.245, 0, 0.11));
      const pinch = palm.localToWorld(new Vector3(0, 0.038, -0.053));
      assert.ok(band.distanceTo(pinch) < 0.0001);
    }
    const weights = glove.children[0].morphTargetInfluences;
    flexGlove(glove, boom, null, {}, 0.24);
    assert.ok(weights[1] > 0.99);
    flexGlove(glove, jet, null, {}, 0.24);
    assert.ok(weights[1] < 0.01 && weights[2] > 0.99);
    flexGlove(glove, null, null, { buttons: [{ value: 0.5 }] }, 0.24);
    assert.ok(Math.abs(weights[4] - 0.5) < 0.001);
  }
});

test('the jet fires three pairs on the climb and five at the crest, once per flight', () => {
  for (const rate of [30, 72, 90, 120]) {
    const { throwToy, step, trails, camp } = setup(false, rate);
    camp.hitsStand = () => true;
    throwToy(0, 0, -7);
    step(1.5);
    assert.equal(trails.length, 0);
    camp.hitsStand = () => false;
    for (let flight = 0; flight < 2; flight++) {
      throwToy(0, 0, -7);
      step(2);
      assert.equal(trails.length, 6);
      step(6);
      assert.equal(trails.length, 16);
      for (let i = 0; i < trails.length; i += 2) {
        const a = trails[i],
          b = trails[i + 1];
        assert.ok(a.life > 1 && a.birth === b.birth && a.vx < b.vx);
        assert.ok(a.origin.distanceTo(b.origin) > 0.35);
        assert.ok(i < 6 ? a.origin.y < 9 : a.origin.y > 11);
      }
      trails.length = 0;
    }
  }
});

test('a real toss coasts, fires its motor, banks and reacquires a moving palm', () => {
  for (const rate of [30, 72, 90, 120]) {
    const { toy, hand, palm, step, throwToy, sounds, trails } = setup(true, rate);
    throwToy(1, 1, -7);
    step(0.56);
    assert.ok(!sounds.includes('microjet'));
    assert.ok(toy.root.position.x > 0.45 && toy.root.position.z < -3);
    step(0.32);
    assert.equal(sounds.filter((n) => n === 'microjet').length, 1);
    step(1.84);
    assert.ok(toy.root.position.z < -42 && toy.returning);
    step(2.4);
    hand.up = true;
    palm.set(-2.1, 1.3, 0.42);
    step(1.8);
    assert.equal(toy.state, 'held');
    assert.equal(toy.catches, 1);
    throwToy(-2, 0, -4);
    step(8);
    assert.equal(toy.catches, 2);
    assert.equal(trails.length, 0);
  }
});

test('no hand, a late hand, a low throw and a quiet drop all resolve', () => {
  const { toy, step, throwToy, hand, sounds } = setup();
  throwToy(0, 0, 0.18);
  step(2);
  assert.equal(toy.state, 'idle');
  assert.ok(!sounds.includes('microjet'));
  throwToy(2, -5, -12);
  step(2.8);
  assert.ok(toy.root.position.z < -50);
  step(8);
  assert.equal(toy.state, 'idle');
  assert.equal(toy.root.position.distanceTo(toy.home), 0);
  throwToy(-1, 1, -5);
  step(6);
  assert.equal(toy.catches, 0);
  assert.ok(toy.hover > 0);
  hand.up = true;
  step(1.5);
  assert.equal(toy.catches, 1);
});

test('the jet loops and returns to the launcher, and a blocked launch stops', () => {
  const { toy, step, throwToy, camp } = setup(false);
  throwToy(0, 1, -6);
  step(3.25);
  assert.ok(toy.root.position.y > 13);
  step(1.25);
  assert.ok(toy.root.position.y < 9);
  step(4);
  assert.equal(toy.state, 'idle');
  assert.equal(toy.root.position.distanceTo(toy.home), 0);
  camp.hitsStand = (p) => p.z < -1;
  throwToy(0, 1, -6);
  step(0.3);
  assert.equal(toy.state, 'refill');
  assert.ok(toy.root.position.z >= -1);
});
