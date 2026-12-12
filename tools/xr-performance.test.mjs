import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene, PerspectiveCamera, PointLight } from 'three';
import { XRFramePacing, XRLighting } from '../src/xr-performance.js';

test('foveation responds to sustained missed frames, recovers slowly and honors the override', () => {
  const changes = [];
  const xr = {
    isPresenting: true,
    getSession: () => ({ frameRate: 72 }),
    setFoveation: (n) => changes.push(n),
  };
  const pacing = new XRFramePacing(xr, null);
  let t = 0;
  const advance = (frames, step) => {
    for (let i = 0; i < frames; i++) pacing.record((t += step));
  };
  advance(100, 14);
  advance(1, 28);
  advance(12, 14);
  assert.deepEqual(changes, [0]);
  advance(140, 28);
  assert.deepEqual(changes, [0, 0.2, 0.4]);
  advance(200, 14);
  assert.equal(changes.at(-1), 0.4);
  advance(1200, 14);
  assert.deepEqual(changes, [0, 0.2, 0.4, 0.2, 0]);
  const manual = new XRFramePacing(xr, 0.12);
  for (let i = 1; i < 400; i++) manual.record(i * 34);
  assert.equal(changes.at(-1), 0.12);
});

test('XR proxy lights follow the strongest nearby effects without changing the source lights', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const flashes = Array.from({ length: 8 }, (_, i) => {
    const light = new PointLight(0xff2244, 200 + i, 0, 1.6);
    light.position.set(0, 100, -i * 7);
    scene.add(light);
    return { light };
  });
  const fuse = new PointLight(0xffcc66, 1.2, 0.9, 2);
  fuse.position.set(0.3, 0, 0);
  const rocket = new PointLight(0xffffff, 0);
  scene.add(fuse, rocket);
  const rig = new XRLighting(scene, {
    flashes: { lights: flashes },
    fuseLights: { slots: [{ light: fuse }] },
    utilFlashes: { lights: [] },
    emitterLights: [],
    rocketLight: rocket,
  });
  const count = () => scene.children.filter((o) => o.isPointLight && o.visible).length;
  assert.equal(count(), 10);
  rig.setActive(true);
  rig.update(camera);
  assert.equal(count(), 3);
  assert.ok(
    rig.slots.some(
      (o) => o.position.equals(fuse.position) && o.distance === fuse.distance && o.intensity === 1.2
    )
  );
  assert.ok(rig.slots.some((o) => o.color.equals(flashes[0].light.color)));
  for (const source of rig.sources) source.intensity = 0;
  rig.update(camera);
  assert.equal(count(), 3);
  assert.ok(rig.slots.every((o) => o.intensity === 0));
  rig.setActive(false);
  assert.equal(count(), 10);
  assert.ok(rig.sources.every((o) => o.visible));
});
