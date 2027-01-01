// Drive a whole launch and return in the real game: state order, budgets,
// recovery after a failure, console handles, and the frame rate switch.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { launchTestBrowser } from './test-browser.mjs';

const base = process.env.TEST_URL || 'http://127.0.0.1:8086';
const server = process.env.TEST_URL ? null
  : spawn(process.execPath, ['tools/serve.mjs'], { env: { ...process.env, PORT: '8086' }, stdio: 'ignore', windowsHide: true });
let browser;
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    if (i === 100) throw new Error('Server did not start');
    await delay(100);
  }
  browser = await launchTestBrowser();
  const page = await browser.newPage({ viewport: { width: 480, height: 360 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/?autostart=desktop');
  await page.waitForFunction(() => window.__app?.audio.lib?.launchRumble && window.__app.audio.lib.realCountdown && window.__app.scene.getObjectByName('Milky Way')?.children.length, null, { timeout: 60000 });
  const out = await page.evaluate(async () => {
    const { world, fireworks: fw, renderer, scene, camera, player, pool, interactions: ix, director, THREE } = window.__app;
    renderer.setAnimationLoop(null);
    renderer.xr.dispatchEvent({ type: 'sessionstart' });
    renderer.setAnimationLoop(null);
    const L = world.launch, checks = {}, seen = [], peak = { calls: 0, triangles: 0, clouds: 0, rumble: 0 };
    const lights = () => { let n = 0; scene.traverseVisible((o) => { if (o.isLight) n++; }); return n; };
    const { audio } = window.__app, heard = new Set(), play = audio._play.bind(audio);
    // Time runs faster here than sound does, so voices pile up and some are
    // refused. Count what was asked for and is loaded.
    audio._play = (name, ...rest) => { if (audio.lib[name]) heard.add(name); return play(name, ...rest); };
    const base = lights(), programs = () => renderer.info.programs.length;
    let steady = true;
    const step = (s, until, draw = true) => {
      for (let i = 0; i < s * 30; i++) {
        const t = fw.time + 1 / 30;
        if (L.onboard) {
          L.ride(1 / 30);
          player.position.y = L.floorAt(player.position.x, player.position.z);
        }
        camera.getWorldPosition(L.eyeAt);
        world.update(1 / 30, t);
        fw.update(1 / 30, t);
        ix.update(1 / 30, t);
        if (seen.at(-1) !== L.state) seen.push(L.state);
        peak.rumble = Math.max(peak.rumble, L.rumble);
        if (draw && i % 60 === 0) {
          const f = L.focus(new THREE.Vector3()).sub(L.eyeAt);
          player.rotation.set(0, Math.atan2(-f.x, -f.z), 0);
          camera.rotation.set(Math.min(1.2, Math.atan2(f.y, Math.hypot(f.x, f.z))), 0, 0);
          pool.update(t, 480, 360);
          renderer.render(scene, camera);
          peak.calls = Math.max(peak.calls, renderer.info.render.calls);
          peak.triangles = Math.max(peak.triangles, renderer.info.render.triangles);
          peak.clouds = Math.max(peak.clouds, L.clouds.live.length);
          if (lights() !== base) steady = false;
        }
        if (until?.()) return true;
      }
      return !until;
    };
    step(1);
    // the salute's shells use the game's own effects; have those ready
    fw.burst(new THREE.Vector3(0, 60, -80), { pattern: 'peony', size: 0.7, palette: { a: 0xffffff, b: 0xffffff }, sound: null });
    step(1);
    // look all the way around, so camp's own materials are ready too
    for (const pitch of [-0.7, 0, 0.8]) for (let a = 0; a < 6; a++) {
      player.rotation.set(0, a, 0);
      camera.rotation.set(pitch, 0, 0);
      renderer.render(scene, camera);
    }
    const idle = programs(), known = new Set(renderer.info.programs.map((q) => q.cacheKey));
    // the lever, worked by a hand
    const lever = L.console.leverHandle, at = new THREE.Vector3();
    const hand = (h, x, y, z) => L.console.root.localToWorld(at.set(x, y, z).add(h.root.position));
    checks.leverGrab = lever.beginGrab() && !lever.beginGrab();
    L.console.root.updateMatrixWorld(true);
    for (let i = 0; i <= 10; i++) lever.dragTo(hand(lever, 0, 0.17, 0.12 - i * 0.03), null);
    lever.endGrab();
    checks.leverStarts = L.state === 'count';
    director.toggleShow();
    checks.showWaits = !world.show.running && world.detonator.anim !== 'down';
    checks.stickAsleep = !L.console.stick.beginGrab();
    let darkness = null, sound = null;
    checks.returns = step(75, () => {
      if (darkness === null && L.fire.ambient > 0.2) darkness = L.clock;
      if (sound === null && L.rumble > 0.2) sound = L.clock;
      return L.state === 'return';
    });
    checks.bothReleases = L.payloadFired === 2;
    checks.lightBeforeSound = darkness < sound - 0.3;
    let lastArmY = L.armY, largestStep = 0;
    checks.caught = step(50, () => {
      largestStep = Math.max(largestStep, Math.abs(lastArmY - L.armY));
      lastArmY = L.armY;
      return L.state === 'caught' || L.state === 'lost';
    }) && L.state === 'caught';
    step(.1);
    checks.smoothCatch = largestStep < .3 && Math.abs(lastArmY - L.armY) < .3;
    checks.finsRestOnArms = Math.abs(L.armY + 6.7 + .53 / 2 - (L.booster.position.y + 65 - 1.1 / 2)) < .01;
    // In the fully open pose the truss is closest to the platform at
    // its inboard end. Project the arm centerline there and allow for width.
    const hinge = L.arms[0].position;
    const reach = hinge.x - (L.lift.position.x - 9.5);
    const sweep = hinge.z + reach * Math.tan(.62) + (.7 + .65) / Math.cos(.62);
    checks.armClearsLift = sweep < L.lift.position.z - 2.6;
    checks.readyAgain = step(70, () => L.state === 'ready');
    checks.order = seen.join() === 'ready,count,flight,coast,return,caught,stacking,ready';
    checks.lightCountSteady = steady;
    checks.noRecompileOfLitScene = programs() === idle;
    checks.quietAfter = L.fire.power === 0 && L.rumble === 0 && !L.roar && !L.crackling;
    // it only blows up when told to, twice, and clears up after itself
    checks.noAbortOnPad = !L.console.abort.beginGrab();
    L.start();
    step(20, () => L.state === 'flight');
    step(6);
    L.console.abort.autoPlunge();
    checks.guardFirst = L.guardUp && L.state === 'flight';
    step(4.5);
    checks.guardCloses = !L.guardUp && L.state === 'flight';
    L.console.abort.autoPlunge();
    step(0.3);
    L.console.abort.autoPlunge();
    checks.explodes = L.state === 'lost';
    checks.recovers = step(40, () => L.state === 'ready');
    // staying at its feet is survivable, once
    ix.travel('foot');
    step(0.2);
    checks.atItsFeet = L.tooClose && L.console.root.position.distanceTo(player.position) < 1.2;
    L.start();
    step(20, () => L.state === 'flight');
    step(0.2);
    checks.wakesAtCamp = L.spot.id === 'camp' && player.position.length() < 8;
    L.abort();
    // the lift climbs from the ground and carries the player with it
    ix.travel('deck');
    step(0.2);
    checks.boardsAtGround = L.liftY < 1 && L.riding;
    checks.crewClearsPad = L.crew.visible;
    let fastest = 0, jolt = 0, was = L.liftY, speed = 0, ride = 0;
    for (; ride < 80 * 72 && L.riding; ride++) {
      L.ride(1 / 72);
      const s = (L.liftY - was) * 72;
      fastest = Math.max(fastest, s);
      jolt = Math.max(jolt, Math.abs(s - speed) * 72);
      speed = s;
      was = L.liftY;
    }
    checks.gentleRide = !L.riding && L.liftY > 126 && ride > 40 * 72 && fastest < 3.3 && jolt < 1;
    checks.consoleRides = Math.abs(L.console.root.position.y - L.liftY) < 0.01;
    // the deck is a real floor with railings
    player.position.y = L.liftY;
    player.updateMatrixWorld(true);
    const head = camera.getWorldPosition(new THREE.Vector3());
    checks.deckFloor = L.floorAt(head.x, head.z) > 90 && player.position.y > 90;
    player.position.x += 30;
    player.updateMatrixWorld(true);
    L.hold(player, camera.getWorldPosition(head));
    player.updateMatrixWorld(true);
    const inside = L.lift.worldToLocal(camera.getWorldPosition(head));
    checks.railings = Math.abs(inside.x) < 9.5 && Math.abs(inside.z) < 2.6;
    // pointing at the screen picks a place
    const ray = new THREE.Raycaster(), face = L.console.screen;
    const hit = (x, y) => {
      ray.set(face.localToWorld(at.set(x, y, 1)), new THREE.Vector3(0, 0, -1).transformDirection(face.matrixWorld));
      return L.console.pick(ray);
    };
    checks.pointToTravel = ['camp', 'bunker', 'deck', 'ridge', 'ship'].every((id, i) =>
      hit(-.206 + .104 * i, -.17)?.travel === id) && hit(.556, .189)?.travel === 'foot';
    checks.lenses = ['Heart', 'Orbit', 'Prism'].every((name, i) =>
      hit(-.546 + .122 * i, .14)?.payload === name);
    // reaching for the stick takes the stick, whatever the pointer crosses
    const tip = L.console.stick.barWorldPos(new THREE.Vector3()), eyes = new THREE.Vector3(0, 1.5, 0.75);
    L.console.root.localToWorld(eyes);
    ray.set(eyes, tip.clone().sub(eyes).normalize());
    checks.pointAtStick = L.console.pick(ray)?.handle === L.console.stick;
    checks.handBeatsScreen = L.console.near(tip.clone().add(new THREE.Vector3(0, 0.15, 0))) === L.console.stick;
    L.console.stick.autoPlunge();
    checks.earlyGrabAnswers = L.pilot === null && performance.now() < L.console.noteUntil;
    ix.travel('camp');
    step(0.2);
    // hand flying from the console
    L.start();
    step(75, () => L.state === 'return', false);
    const stick = L.console.stick;
    checks.stickWakes = stick.beginGrab() && L.pilot === 'hand';
    stick.dragTo(hand(stick, 0.2, 0.15, -0.065), null);
    checks.stickSteers = L.steer.x === 1 && Math.abs(L.steer.z + 0.5) < 0.01;
    stick.endGrab();
    checks.autopilotTakesOver = L.pilot === null;
    L.abort();
    checks.abortClean = L.state === 'ready' && L.clouds.live.length === 0 && L.ship.visible;
    // Ride a complete ascent and check the position of the floor and the
    // controls at staging. Looking through the window should show the burst.
    ix.travel('ship');
    step(.2, null, false);
    checks.safeSeat = L.cabin.root.visible && !L.tooClose && player.position.y === 128;
    checks.loadHeart = L.choosePayload(0) && L.start() && !L.choosePayload(2);
    step(55, () => L.payloadFired === 1, false);
    checks.orbit = L.state === 'coast' && L.onboard && L.payload === 0 && L.cabin.earth.material.opacity === 1 &&
      L.console.root.position.y === player.position.y && player.position.y === L.cabin.root.position.y;
    step(1, null, false);
    player.rotation.set(0, L.spot.yaw, 0);
    camera.rotation.set(0, 0, 0);
    pool.update(fw.time, 480, 360);
    renderer.render(scene, camera);
    peak.cabin = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    checks.cabinBudget = peak.cabin.calls <= 70 && peak.cabin.triangles < 110000;
    checks.noDoubleFire = !L.firePayload();
    step(1, null, false);
    checks.extraPayload = L.firePayload();
    ix.travel('ridge');
    step(.2, null, false);
    checks.disembark = !L.cabin.root.visible && L.spot.id === 'ridge' &&
      player.position.distanceTo(L.spot.stand) < .01 && Math.abs(player.position.y) < 1 &&
      !scene.getObjectByName('Tracking dish');
    L.abort();
    checks.prism = L.choosePayload(2) && L.firePayload();
    ix.travel('camp');
    step(.2, null, false);
    checks.voices = ['tMinus', 'countdown', 'realCountdown', 'launchRumble', 'returning', 'landing', 'caught'].every((n) => heard.has(n));
    document.querySelector('#fps-btn').click();
    checks.rateOn = !document.querySelector('#fps').hidden;
    ix.onRate();
    checks.rateOff = document.querySelector('#fps').hidden;
    // Render just the side plume against black. At both thrust settings
    // the core must be lit and the ribbon must finish in darkness, even
    // when the moving noise would otherwise expose the last row of pixels.
    const plume = new THREE.Mesh(L.flame.geometry, L.flame.material);
    plume.frustumCulled = false;
    const testScene = new THREE.Scene();
    testScene.background = new THREE.Color(0);
    testScene.add(plume);
    const target = new THREE.WebGLRenderTarget(64, 128);
    const pixels = new Uint8Array(64 * 128 * 4);
    const u = plume.material.uniforms;
    u.uFrom.value.set(0, 0, 0);
    u.uAxis.value.set(0, -1, 0);
    u.uPower.value = 1;
    checks.plumeTapers = true;
    renderer.setRenderTarget(target);
    for (const [width, length] of [[41, 105], [15, 52]]) {
      const cam = new THREE.OrthographicCamera(-width/2, width/2, 0, -length, .1, 500);
      cam.position.z = 150;
      u.uSize.value.set(width, length);
      for (const time of [10.7, 12, 61.8, 63]) {
        u.uTime.value = time;
        renderer.render(testScene, cam);
        renderer.readRenderTargetPixels(target, 0, 0, 64, 128, pixels);
        const red = (y) => pixels.slice(y * 256, (y + 2) * 256).filter((_, i) => i % 4 === 0);
        checks.plumeTapers &&= Math.max(...red(0)) <= 1 && Math.max(...red(64)) > 60;
      }
    }
    renderer.setRenderTarget(null);
    target.dispose();
    return { checks, peak, compiled: renderer.info.programs.filter((q) => !known.has(q.cacheKey)).map((q) => q.cacheKey.slice(0, 60)) };
  });
  console.log(JSON.stringify(out, null, 2));
  for (const [name, ok] of Object.entries(out.checks)) assert.equal(ok, true, name);
  assert.ok(out.peak.calls <= 70 && out.peak.triangles < 110000, 'launch budget');
  assert.ok(out.peak.rumble > 0.6, 'felt through the controllers');
  assert.deepEqual(errors, []);
  console.log('PASS: launch, return, catch, failure and hand flying.');
} finally {
  await browser?.close();
  server?.kill();
}
