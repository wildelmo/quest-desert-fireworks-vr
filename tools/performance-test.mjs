// Rendering work and particle-lifetime invariants. Desktop timings aren't
// Quest timings; assert removed work rather than promising a headset FPS.
import assert from 'node:assert/strict';
import { launchTestBrowser } from './test-browser.mjs';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.TEST_URL || 'http://127.0.0.1:8082';
const server = process.env.TEST_URL
  ? null
  : spawn(process.execPath, ['tools/serve.mjs'], {
      env: { ...process.env, PORT: '8082' },
      stdio: 'pipe',
      windowsHide: true,
    });
let browser;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    if (i === 100) throw new Error('Performance test server did not start');
    await delay(100);
  }
  browser = await launchTestBrowser();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/?autostart=desktop');
  await page.waitForFunction(
    () => window.__app?.audio.ready && window.__app?.scene.getObjectByName('Milky Way')?.children.length,
    null,
    { timeout: 60000 }
  );
  const result = await page.evaluate(async () => {
    const { renderer, pool, world, audio, THREE } = window.__app;
    renderer.setAnimationLoop(null);
    clearInterval(audio._gustTimer);
    const { ParticlePool } = await import('./src/particles.js');
    const checks = {};
    renderer.xr.dispatchEvent({ type: 'sessionstart' });
    checks.vrShadowsOff = renderer.shadowMap.enabled === false;
    renderer.xr.dispatchEvent({ type: 'sessionend' });
    renderer.setAnimationLoop(null);
    checks.desktopShadowsRestored = renderer.shadowMap.enabled === true;
    checks.xrResolutionHeadroom = window.__app.getPerformance().xrScale === 0.8;
    const p = new ParticlePool(512);
    const write = (i, birth, life) => p.set(i, 0, 5, -5, 0, 0, 0, 1, 1, 1, birth, life, 0.1, 1, 0.1, 0);
    p.update(0);
    checks.emptySkipsAllSlots = p.points.geometry.drawRange.count === 0;
    p.spawn(256, (i) => write(i, 0, 100));
    p.spawn(256, (i) => write(i, 0, 1));
    p.spawn(1, (i) => write(i, 0, 1));
    p.update(2);
    checks.partialOverwriteKeepsNeighbors = p.points.geometry.drawRange.count === 256;
    p.spawn(255, (i) => write(i, 0, 1));
    p.update(2);
    checks.fullOverwriteDropsOldExpiry = p.points.geometry.drawRange.count === 0;
    p.spawn(1, (i) => write(i, 10, 2));
    p.update(3);
    checks.futureChildrenKept = p.points.geometry.drawRange.count > 0;
    p.update(11);
    checks.futureChildStillPresent = p.points.geometry.drawRange.count > 0;
    p.update(12);
    checks.expiryDrains = p.points.geometry.drawRange.count === 0;
    checks.dynamicBuffers = Object.values(p.points.geometry.attributes).every(
      (a) => a.usage === THREE.DynamicDrawUsage
    );

    // Compare the conservative submitted range to the actual lifetimes,
    // including wrapping, partial writes and children born in the future.
    const q = new ParticlePool(777);
    let seed = 7;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let safe = true;
    for (let frame = 0; frame < 600; frame++) {
      const t = frame / 30;
      q.spawn(Math.floor(random() * 80), (i) =>
        q.set(i, 0, 5, -5, 0, 0, 0, 1, 1, 1, t + random() * 3, 0.1 + random() * 4, 0.1, 1, 0.1, 0)
      );
      q.update(t);
      const { start, count } = q.points.geometry.drawRange;
      if (start < 0 || start + count > q.capacity) safe = false;
      for (let i = 0; i < q.capacity; i++) {
        const timings = q.aTiming.array;
        if (timings[i * 2] + timings[i * 2 + 1] > t && (i < start || i >= start + count)) safe = false;
      }
    }
    checks.randomizedLifetimesNeverCulled = safe;

    const slots = world.restocker.slots;
    checks.standReady = slots.length === 9 && slots.every((s) => s.item?.state === 'idle');
    checks.uniqueSelection = new Set(slots.map((s) => s.item?.typeName)).size === 9;
    checks.wheelRemoved = !world.colossus && world.detonators.length === 1;
    checks.exitVisible = world.exitBoard.visible && world.exitBoard.name === 'Exit flag';
    const startupSubmittedSlots = pool.points.geometry.drawRange.count;
    const { camera, player, scene, interactions, fireworks } = window.__app;
    const lights = () => {
      let n = 0;
      scene.traverseVisible((o) => {
        if (o.isPointLight) n++;
      });
      return n;
    };
    const desktopLights = lights();
    renderer.xr.dispatchEvent({ type: 'sessionstart' });
    checks.vrLightBudget = lights() === 6;
    const shelf = scene.getObjectByName('Shelf inventory');
    checks.sharedDisplay = shelf.children.length < 22 && slots.filter((s) => s.displayed).length === 8;
    const toy = (item) => item.root.getObjectByName('Desert Bloom • ' + item.typeName);
    const models = slots.slice(0, 4).map(({ item }) => toy(item));
    const batch = shelf.children.filter((part) => part.material === models[0].material);
    const count = models.reduce((sum, model) => sum + model.geometry.index.count, 0);
    checks.tinToys =
      new Set(models.map((model) => model.geometry)).size === 4 &&
      models.every(
        (model) =>
          model.material === models[0].material &&
          model.geometry.attributes.finish.count === model.geometry.attributes.position.count
      );
    // Before a first removal Three.js uses an unbounded draw range.
    const submitted = () => Math.min(batch[0].geometry.index.count, batch[0].geometry.drawRange.count);
    checks.singleBatch = batch.length === 1 && submitted() === count;
    const crown = slots[2];
    const first = crown.item;
    interactions.desktop.toggleGrab({ item: first });
    checks.unbatchedOnGrab = first.root.visible && !crown.displayed && first.holder === interactions.desktop;
    checks.singleRemoval = submitted() === count - toy(first).geometry.index.count;
    for (let i = 0; i < 84; i++) {
      const t = fireworks.time + 0.025;
      world.update(0.025, t);
      fireworks.update(0.025, t);
      interactions.update(0.025, t);
    }
    checks.refillBatched =
      crown.displayed && crown.item !== first && !crown.item.root.visible && first.root.visible;
    checks.reusedModel =
      toy(crown.item).geometry === toy(first).geometry &&
      toy(crown.item).material === toy(first).material &&
      submitted() === count;
    pool.update(fireworks.time, 800, 600);
    renderer.render(scene, camera);
    const held = {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      lights: lights(),
    };
    // Include the most detailed shell if the user switches from Crown.
    const extra =
      Math.max(...models.map((model) => model.geometry.index.count)) - toy(first).geometry.index.count;
    held.maxToyTriangles = held.triangles + extra / 3;
    checks.heldBudget = held.calls <= 78 && held.maxToyTriangles < 96000;
    // Include the lights and the lake reflections while holding a shell.
    const visitors = world.visitors;
    checks.visitorsAwake = visitors.call();
    visitors.update(5, fireworks.time);
    renderer.render(scene, camera);
    held.visitorCalls = renderer.info.render.calls;
    held.visitorTriangles = renderer.info.render.triangles + extra / 3;
    checks.visitorBudget = held.visitorCalls <= 78 && held.visitorTriangles < 96000 && lights() === 6;
    for (const toy of world.flyers) {
      toy.root.position.copy(camera.getWorldPosition(new THREE.Vector3()));
      toy.release(null,new THREE.Vector3(0,1,-5));
      for(let i=0;i<72;i++) toy.update(1/72,fireworks.time,interactions);
    }
    renderer.render(scene,camera);
    held.withBothFlying = renderer.info.render.calls;
    held.flightTriangles = renderer.info.render.triangles + extra/3;
    checks.flightBudget = held.withBothFlying<=78 && held.flightTriangles<96000 && lights()===6;
    // At the loop crest all eight flare pairs have fired. Upload the
    // particles and the shared trail strip before measuring this frame.
    const [jet] = world.flyers;
    for (let i = 1; i <= 194; i++) {
      for (const toy of world.flyers) toy.update(1/72, fireworks.time + i/72, interactions);
    }
    pool.update(fireworks.time + 194/72, 800, 600);
    renderer.render(scene, camera);
    held.flareCalls = renderer.info.render.calls;
    held.flareTriangles = renderer.info.render.triangles + extra / 3;
    checks.flareBudget = jet.nextFlare === 8 && pool.trails.mesh.visible &&
      held.flareCalls <= 78 && held.flareTriangles < 96000 && lights() === 6;
    for (const toy of world.flyers) toy.reset();
    pool.trails.clear();
    visitors.reset();
    renderer.xr.dispatchEvent({ type: 'sessionend' });
    checks.restoreLights = lights() === desktopLights;
    renderer.setAnimationLoop(null);

    // Compare actual sky pixels with and without a maximum ambient pulse.
    // Freeze time and keep direct shell lights unchanged to isolate exposure.
    player.rotation.set(0, 0, 0);
    camera.rotation.set(0.52, -0.46, 0, 'YXZ');
    const galaxy = scene.getObjectByName('Milky Way');
    const gl = renderer.getContext();
    const readSky = (energy) => {
      world.sky.update(0, 2, { energy, color: new THREE.Color(1, 0.6, 0.3) });
      renderer.render(scene, camera);
      const bytes = new Uint8Array(320 * 140 * 4);
      gl.readPixels(240, 230, 320, 140, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      return bytes;
    };
    const quiet = readSky(0),
      peak = readSky(2.6);
    galaxy.visible = false;
    const base = readSky(0);
    galaxy.visible = true;
    const luma = (pixels) =>
      pixels.reduce((s, n, i) => s + (i % 4 === 3 ? 0 : n), 0) / (pixels.length * 0.75);
    const sky = { quiet: luma(quiet), peak: luma(peak), base: luma(base) };
    checks.milkyWayStable = quiet.every((v, i) => Math.abs(v - peak[i]) <= 1) && sky.quiet > sky.base + 1;
    checks.darkSky = sky.base < 15;
    return { checks, held, sky, startupSubmittedSlots, poolCapacity: pool.capacity };
  });
  console.log(JSON.stringify(result, null, 2));
  for (const [name, passed] of Object.entries(result.checks)) assert.equal(passed, true, name);
  assert.ok(
    result.startupSubmittedSlots < result.poolCapacity / 4,
    'idle draw must skip most of the unused pool'
  );
  assert.deepEqual(errors, []);
  const override = await browser.newPage();
  await override.goto(base + '/?xrScale=1&shadows=1');
  await override.waitForFunction(() => window.__app);
  const settings = await override.evaluate(() => {
    window.__app.renderer.xr.dispatchEvent({ type: 'sessionstart' });
    return window.__app.getPerformance();
  });
  assert.equal(settings.xrScale, 1);
  assert.equal(settings.shadows, true);
  console.log('PASS: less rendering work, stand ready, and no live/future particles trimmed.');
} finally {
  await browser?.close();
  server?.kill();
}
