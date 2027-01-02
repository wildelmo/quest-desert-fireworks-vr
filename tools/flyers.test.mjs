import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Group, Vector3 } from 'three';
import { Flyer } from '../src/jet.js';

function setup(boom = true, rate = 72) {
  const camp = { hitsTrailer: () => false };
  const sounds = [];
  const audio = {
    play(name) {
      sounds.push(name);
    },
  };
  const pool = {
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
  return { toy, hand, palm, step, throwToy, sounds, camp };
}

test('a real toss coasts, fires its motor, banks and reacquires a moving palm', () => {
  for (const rate of [30, 72, 90, 120]) {
    const { toy, hand, palm, step, throwToy, sounds } = setup(true, rate);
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
  camp.hitsTrailer = (p) => p.z < -1;
  throwToy(0, 1, -6);
  step(0.3);
  assert.equal(toy.state, 'refill');
  assert.ok(toy.root.position.z >= -1);
});
