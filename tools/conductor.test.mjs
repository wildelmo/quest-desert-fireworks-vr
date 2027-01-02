import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Visitors } from '../src/visitors.js';
import { Color, Scene, Vector3, Vector4 } from 'three';
import { Conductor, EFFECTS } from '../src/conductor.js';
import { SkyPen, writeBurst } from '../src/skywriting.js';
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

function createPen({ fw }) {
  fw.scene = new Scene();
  fw.pool = { uniforms: { uTime: { value: 0 }, uRes: { value: null } } };
  return new SkyPen(fw);
}

test('a tap, a hand tremor and a cancelled stroke leave no drawing or launch', () => {
  const { director, shots } = setup();
  const pen = createPen(director);
  assert.equal(pen.begin(eye, new Vector3(0, -1, 0), EFFECTS[0]), false);
  assert.equal(pen.guide, undefined);
  pen.begin(eye, aim, EFFECTS[0]);
  assert.equal(pen.finish(director), false);
  pen.begin(eye, aim, EFFECTS[0]);
  for (let i = 0; i < 12; i++)
    pen.draw(
      aim
        .clone()
        .setX(aim.x + 0.005 * (i % 2))
        .normalize()
    );
  assert.equal(pen.finish(director), false);
  pen.begin(eye, aim, EFFECTS[0]);
  pen.draw(new Vector3(0, 1, 0));
  pen.cancel();
  assert.equal(pen.finish(director), false);
  assert.equal(pen.guide.visible, false);
  assert.equal(shots.length, 0);
});

test('a loop keeps the sky stroke, location and colors after drawing again', () => {
  const { director, shots, step } = setup();
  const pen = createPen(director);
  director.toggleLoop();
  pen.begin(eye, aim, EFFECTS[4]);
  pen.draw(new Vector3(-1, 0.5, -1).normalize());
  assert.ok(pen.finish(director));
  const { drawing } = shots[0];
  const points = drawing.points.slice();
  assert.ok(impact(shots[0]).distanceTo(drawing.center) < 0.00001);
  step(0.5);
  director.toggleLoop();
  pen.begin(new Vector3(-5, 1, 4), aim, EFFECTS[1]);
  pen.draw(new Vector3(0, 1, 0));
  assert.ok(pen.finish(director));
  step(0.9);
  assert.equal(shots[2].pattern, 'skywriting');
  assert.equal(shots[2].palette, EFFECTS[4]);
  assert.deepEqual(shots[2].drawing.points, points);
  assert.deepEqual(impact(shots[2]), impact(shots[0]));
  assert.equal(director.fw.scene.children.length, 1);
});

test('quick successive strokes use a smaller burst for the second stroke', () => {
  const { director, shots, step } = setup();
  const pen = createPen(director);
  for (const t of [0, 0.18]) {
    step(t);
    pen.begin(eye, aim, EFFECTS[3]);
    pen.draw(new Vector3(0, 1, 0));
    assert.ok(pen.finish(director));
  }
  assert.equal(shots[1].drawing.small, true);
  assert.equal(shots[0].drawing.small, false);
});

test('a very long stroke preserves both ends and stays within the particle budgets', () => {
  const { director, shots } = setup();
  const pen = createPen(director);
  const end = new Vector3(-1, 0.5, -1).normalize();
  pen.begin(eye, aim, EFFECTS[1]);
  for (let i = 0; i < 21; i++) pen.draw(i % 2 ? aim : end);
  assert.equal(pen.guide.geometry.drawRange.count, pen.count);
  assert.ok(pen.count <= pen.guide.geometry.attributes.position.count);
  assert.ok(pen.finish(director));
  const { drawing } = shots[0];
  const { points } = drawing;
  assert.ok(new Vector3().fromArray(points).sub(eye).normalize().distanceTo(aim) < 0.001);
  assert.ok(
    new Vector3()
      .fromArray(points, points.length - 3)
      .sub(eye)
      .normalize()
      .distanceTo(end) < 0.03
  );
  for (const small of [true, false]) {
    let stars = 0,
      trails = 0;
    const pool = {
      spawn(n, fill) {
        for (let i = 0; i < n; i++) fill(i);
      },
      set(...args) {
        assert.ok(args.every(Number.isFinite));
        stars++;
      },
      trails: {
        add() {
          trails++;
        },
      },
    };
    writeBurst(pool, drawing.center, 0, { ...drawing, small });
    assert.ok(stars > 0 && stars <= (small ? 1200 : 4340));
    assert.ok(trails > 0 && trails <= (small ? 42 : 100));
  }
});
