import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Visitors } from '../src/visitors.js';
import { Color, Scene, Vector3, Vector4 } from 'three';
import { Conductor, EFFECTS } from '../src/conductor.js';
import { TrailPool } from '../src/trails.js';

const eye = new Vector3(4, 1.65, -2.8);
const aim = new Vector3(0.6, 0.77, -1).normalize();
function setup() {
  const shots = [];
  const fw = {
    time: 0,
    mortarShot(pad, opts) {
      shots.push({ pad, ...opts });
    },
  };
  const world = {
    show: {
      running: false,
      stop() {
        this.running = false;
      },
    },
    detonator: {
      autoPlunge() {
        this.anim = 'down';
      },
      rearm() {
        this.anim = null;
      },
    },
  };
  const director = new Conductor(fw, world);
  const step = (t) => {
    fw.time = t;
    director.update();
  };
  return { director, step, shots, world };
}

test('the lights answer a tight volley once, reflect the color and clear for the show', () => {
  const { director, world, step } = setup();
  const lake = {
    uVisitors: { value: Array.from({ length:3 }, () => new Vector4()) },
    uSignal: { value: new Color() },
  };
  const sounds = [], replies = [];
  const pool = { spawn: (n, fill) => { for (let i=0;i<n;i++) fill(i); },
    set: (...spark) => replies.push(spark) };
  const radio = { play: name => sounds.push(name) };
  const v = world.visitors = new Visitors(new Scene(), lake, pool, radio, new Vector3(), () => !world.show.running);
  const ray = new Vector3(-3,18,-114).sub(eye).normalize();
  assert.equal(v.call(), false);
  v.enabled = true;
  const tick = seconds => {
    for(let i=0;i<Math.round(seconds*40);i++) v.update(.025,i/40);
  };
  director.launch(eye, ray, 'left');
  tick(6);
  for(let i=0;i<3;i++) {
    step(i+6);
    assert.equal(v.mesh.visible,false);
    director.launch(eye,ray,'left');
    tick(1);
  }
  assert.equal(v.mesh.visible,true);
  assert.equal(v.call(),false);
  assert.deepEqual(sounds,['receiver']);
  tick(3);
  assert.equal(replies.length,0);
  tick(1);
  assert.equal(replies.length,144);
  assert.equal(lake.uSignal.value.getHex(),EFFECTS[0].a);
  assert.ok(lake.uVisitors.value.every(p=>p.w>0));
  world.show.running=true;
  tick(.1);
  assert.equal(v.mesh.visible,false);
  assert.ok(lake.uVisitors.value.every(p=>p.w===0));
  assert.equal(v.call(),false);
  world.show.running=false;
  tick(76);
  assert.equal(v.mesh.visible,true);
  tick(31);
  assert.equal(v.mesh.visible,false);
  assert.ok(lake.uVisitors.value.every(p=>p.w===0));
});

function impact({ pad, dir, flightT, speed, drag, gravity }) {
  const k = (1 - Math.exp(-drag * flightT)) / drag;
  const result = pad.clone().addScaledVector(dir.clone().normalize(), speed * k);
  result.y -= (9.81 * gravity * (flightT - k)) / drag;
  return result;
}

test('a sky shot meets the ray, and a low tap clears the opposite bank', () => {
  const { director, shots } = setup();
  director.launch(eye, aim, 'right');
  director.launch(eye, new Vector3(0, -0.5, -1), 'left');
  assert.ok(impact(shots[0]).distanceTo(eye.clone().addScaledVector(aim, 94)) < 0.00001);
  assert.ok(impact(shots[1]).y - shots[1].pad.y >= 15);
});

test('each hand has a separate cooldown and sweeps use smaller shells', () => {
  const { director, step, shots } = setup();
  assert.equal(director.launch(eye, aim, 'left'), true);
  assert.equal(director.launch(eye, aim, 'left', true), false);
  assert.equal(director.launch(eye, aim, 'right'), true);
  step(0.35);
  assert.equal(director.launch(eye, aim, 'left', true), true);
  assert.ok(shots[2].size < shots[0].size);
  assert.equal(shots[0].echo.compact, false);
  assert.equal(shots[1].echo.compact, false);
  assert.equal(shots[2].echo.compact, true);
  assert.equal(shots[2].onBurst, undefined);
  director.index = 1;
  step(2);
  director.launch(eye, aim, 'left');
  assert.equal(typeof shots[3].onBurst, 'function');
});

test('loop retains world positions, spacing and effects across repeats and live launches', () => {
  const { director, step, shots } = setup();
  director.toggleLoop();
  director.launch(eye, aim, 'left');
  step(0.65);
  director.index = 4;
  director.launch(eye, new Vector3(-1, 0.3, -1), 'right');
  step(1);
  director.toggleLoop();
  director.index = 2;
  step(1.34);
  assert.equal(shots.length, 2);
  step(1.36);
  assert.deepEqual(impact(shots[2]), impact(shots[0]));
  director.launch(new Vector3(41, 2, 0), aim, 'left');
  assert.equal(director.cues.length, 2);
  assert.equal(shots[3].pattern, EFFECTS[2].pattern);
  step(2.01);
  assert.deepEqual(impact(shots[4]), impact(shots[1]));
  step(3.36);
  step(3.39);
  assert.deepEqual(
    shots.map((s) => s.pattern),
    [0, 4, 0, 2, 4, 0].map((i) => EFFECTS[i].pattern)
  );
  director.toggleLoop();
  step(4.1);
  assert.equal(shots.length, 6);
  assert.deepEqual(director.cues, []);
});

test('empty recordings cancel, a full take loops, a show takes priority', () => {
  const { director, step, world } = setup();
  director.toggleLoop();
  step(20);
  assert.equal(director.mode, 'idle');
  director.toggleLoop();
  director.launch(eye, aim, 'left');
  step(40);
  assert.equal(director.mode, 'playing');
  director.toggleShow();
  director.toggleLoop();
  assert.equal(world.detonator.anim, 'down');
  assert.equal(director.mode, 'idle');
  director.toggleShow();
  director.toggleLoop();
  world.show.running = true;
  step(40.05);
  assert.equal(director.mode, 'idle');
  director.toggleShow();
  assert.equal(world.show.running, false);
});

test('trails survive ring wrap, future births, expiry and clearing the title', () => {
  const pool = new TrailPool({}, 4);
  const white = new Color(0xffffff);
  const add = (birth, life) => pool.add(eye, 1, 2, 3, birth, life, white, white, 1, 1, 0.4, 1, 0);
  for (let j = 0; j < 3; j++) add(0, 1);
  pool.update(0.2);
  assert.equal(pool.mesh.geometry.instanceCount, 3);
  add(0.3, 2);
  add(4, 1);
  pool.update(1.5);
  assert.equal(pool.data.updateRanges.length, 2);
  assert.equal(pool.mesh.geometry.instanceCount, 4);
  pool.update(3);
  assert.equal(pool.mesh.geometry.instanceCount, 1);
  pool.update(4.9);
  assert.equal(pool.mesh.visible, true);
  pool.update(5.1);
  assert.equal(pool.mesh.visible, false);
  assert.equal(pool.cursor, 0);
  add(8, 3);
  pool.clear();
  pool.update(8.5);
  assert.equal(pool.mesh.geometry.instanceCount, 0);
  assert.equal(pool.mesh.visible, false);
});
