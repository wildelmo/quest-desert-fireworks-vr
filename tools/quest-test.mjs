// Exercise actual navigator.xr / WebXRManager events with Meta's IWER.
// Inject only in this isolated test context. The shipped site needs no emulator.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launchTestBrowser, serveTestSite } from './test-browser.mjs';

const site = await serveTestSite(3185);
let browser;
try {
  browser = await launchTestBrowser();
  const page = await browser.newPage({ viewport: { width: 500, height: 300 } });
  page.setDefaultTimeout(90000);
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    if (m.type() !== 'debug') console.log(m.type(), m.text().slice(0, 1000));
  });
  // Playwright does not guarantee ordering across separate init scripts.
  const runtime = readFileSync('node_modules/iwer/build/iwer.min.js', 'utf8');
  await page.addInitScript({
    content:
      runtime +
      `
    ;window.device = new IWER.XRDevice(IWER.metaQuest3, { stereoEnabled:true });
    window.device.installRuntime({ forceInstall:true });
  `,
  });
  await page.goto(site.base);
  await page.click('#btn-vr');
  await page.waitForFunction(
    () =>
      window.__app.renderer.xr.isPresenting &&
      window.__app.interactions.hands.every((h) => h.gamepad && h.pointer.visible),
    null,
    { polling: 200 }
  );
  const result = await page.evaluate(async () => {
    const { renderer, interactions, director, world, fireworks, player, THREE } = window.__app;
    const remote = (method, params) => device.remote.dispatch(method, params);
    const left = 'controller-left',
      right = 'controller-right';
    const hand = (side) => interactions.hands.find((h) => h.handedness === side);
    // IWER remote commands use compact indices (A/X=3, B/Y=4, stick X=0).
    // The delivered XR gamepad includes the standard placeholder slots.
    const button = (device, index, value) =>
      remote('set_gamepad_state', { device, buttons: [{ index, value }] });
    const step = async (n = 2) => {
      for (let i = 0; i < n; i++)
        await new Promise((resolve) => renderer.xr.getSession().requestAnimationFrame(resolve));
    };
    const tap = async (device, index) => {
      await button(device, index, 1);
      await step();
      await button(device, index, 0);
      await step();
    };
    const checks = {};
    checks.stereo = renderer.xr.getCamera().cameras.length === 2;
    checks.shadows = !renderer.shadowMap.enabled;
    console.log('Two controllers connected');
    await tap(right, 3);
    checks.next = director.index === 1;
    await tap(left, 3);
    checks.previous = director.index === 0;
    await tap(left, 4);
    checks.record = director.mode === 'recording';
    await remote('look_at', { device: right, target: { x: 4, y: 12, z: -18 } });
    await step();
    await remote('set_select_value', { device: right, value: 1 });
    await step(3);
    await remote('set_select_value', { device: right, value: 0 });
    await step();
    checks.aim = director.shots > 0 && !hand('right').painting;
    console.log('Sky launch', director.shots);
    await tap(left, 4);
    checks.loop = director.mode === 'playing' && director.cues.length > 0;
    await tap(left, 4);
    checks.clear = director.mode === 'idle' && director.cues.length === 0;
    // Drive the rack entirely through Touch poses and real button edges.
    const lookAt = async (point) => {
      const target = player.worldToLocal(point.clone());
      await remote('look_at', { device: right, target });
      await step();
    };
    const select = async () => {
      await remote('set_select_value', { device: right, value: 1 });
      await step();
      await remote('set_select_value', { device: right, value: 0 });
      await step();
    };
    const slot = world.restocker.slots.find((s) => s.anchor.name === 'rocketGrand');
    const item = slot.item;
    await lookAt(item.root.localToWorld(new THREE.Vector3(0, item.grabY, 0)));
    checks.focus = hand('right')._hoverItem === item;
    await button(right, 1, 1);
    await step();
    checks.pull = hand('right').held === item;
    await lookAt(interactions.pads[0].position);
    checks.preview = !!hand('right').landing;
    await select();
    checks.place = item.state === 'planted' && !hand('right').held;
    await button(right, 1, 0);
    await step();
    if (checks.place) {
      await lookAt(item.root.localToWorld(new THREE.Vector3(0, item.grabY, 0)));
      await select();
      checks.light = item.isLit;
    } else checks.light = false;
    const pair = [];
    for (const [i, name] of ['rocketMed', 'rocketLarge'].entries()) {
      const next = world.restocker.slots.find((s) => s.anchor.name === name).item;
      await lookAt(next.root.localToWorld(new THREE.Vector3(0, next.grabY, 0)));
      await button(right, 1, 1);
      await step();
      await lookAt(interactions.pads[i + 1].position);
      await select();
      await button(right, 1, 0);
      await step();
      pair.push(next);
    }
    checks.pairReady = pair.every((piece) => piece.state === 'planted' && !piece.isLit);
    await lookAt(pair[1].root.localToWorld(new THREE.Vector3(0, pair[1].grabY, 0)));
    await tap(right, 3);
    const litAt = fireworks.time;
    for (let i = 0; i < 50 && fireworks.time < litAt + 0.5; ++i) await step();
    checks.lightAll = pair.every((piece) => piece.isLit);
    console.log('Sandbox', JSON.stringify(checks));
    // Correct for the Touch profile's target-ray-to-grip offset.
    const home = world.torch.root.getWorldPosition(new THREE.Vector3());
    home.y += 0.43;
    const grip = hand('left').grip;
    const delta = home.sub(grip.getWorldPosition(new THREE.Vector3()));
    const pose = await remote('get_transform', { device: left });
    const position = new THREE.Vector3().copy(pose.position).add(delta);
    await remote('set_transform', { device: left, position });
    await step();
    await button(left, 1, 1);
    await step();
    checks.grip = hand('left').held === world.torch;
    await button(left, 1, 0);
    await step(5);
    checks.release = !hand('left').held;
    const yaw = player.rotation.y;
    await remote('set_gamepad_state', { device: right, axes: [{ index: 0, value: 1 }] });
    await step();
    checks.snapOnce = Math.abs(Math.abs(player.rotation.y - yaw) - Math.PI / 6) < 0.001;
    await remote('set_gamepad_state', { device: right, axes: [{ index: 0, value: 0 }] });
    await tap(right, 4);
    const start = fireworks.time;
    for (let i = 0; i < 50 && fireworks.time < start + 0.45; ++i) await step();
    checks.show = world.show.running;
    await tap(right, 4);
    checks.stop = !world.show.running && world.detonator.armed;
    await lookAt(world.exitBoard.getWorldPosition(new THREE.Vector3()));
    checks.flagTargeted = hand('right')._overExit;
    console.log('Flag target', checks.flagTargeted);
    await remote('set_select_value', { device: right, value: 1 });
    for (let i = 0; i < 100 && renderer.xr.isPresenting; i++)
      await new Promise((resolve) => setTimeout(resolve, 50));
    checks.exitFlag = !renderer.xr.isPresenting;
    if (!checks.exitFlag) await renderer.xr.getSession()?.end();
    return checks;
  });
  console.log(result);
  await page.waitForFunction(
    () => !window.__app.renderer.xr.isPresenting && !document.querySelector('#overlay').inert
  );
  for (const [name, ok] of Object.entries(result)) assert.equal(ok, true, name);
  assert.deepEqual(errors, []);
  console.log('PASS: Quest 3 stereo, Touch controls, grabs, show, return to title.');
} finally {
  await browser?.close();
  site.close();
}
