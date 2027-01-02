// Exercise actual navigator.xr / WebXRManager events with Meta's IWER.
// Inject only in this isolated test context. The shipped site needs no emulator.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launchTestBrowser, serveTestSite } from './test-browser.mjs';

const site = await serveTestSite(3185);
let browser;
try {
  browser = await launchTestBrowser();
  const page = await browser.newPage({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/39.2.0.0.56.754450099 Chrome/136.0.7103.177 VR Safari/537.36',
    viewport: { width: 500, height: 300 },
  });
  const checkMenu = async () => {
    await page.locator('#btn-vr').waitFor({state:'visible'});
    assert.deepEqual(await page.locator('button:visible').evaluateAll(list=>list.map(b=>b.id)), ['btn-vr']);
  };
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
  await page.goto(site.base + '/?stats=1');
  await checkMenu();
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
    await lookAt(world.camp.radio);
    checks.radioAim = hand('right')._overSpot === 'Tune radio';
    await select();
    checks.radio = world.visitors.mesh.visible && world.visitors.age>0;
    // Grip can close on empty air. Sweeping it across the sky must
    // leave the launcher and the recording untouched on both hands.
    const beforeGrip = director.shots;
    director.toggleLoop();
    for (const device of [right, left]) {
      const side = device === right ? 'right' : 'left';
      const sky = async (x, y) => {
        const target = player.worldToLocal(new THREE.Vector3(x, y, -18));
        await remote('look_at', { device, target });
        await step();
      };
      await sky(-5, 10);
      await button(device, 1, 1);
      await step();
      await sky(0, 16);
      await sky(5, 10);
      const h = hand(side);
      checks[side + 'EmptyGrip'] = h._gripDown && !h.held && !h.painting &&
        !window.__app.scene.getObjectByName('Skywriting') && director.shots === beforeGrip;
      await button(device, 1, 0);
      await step();
      checks[side + 'SilentRelease'] = !h._gripDown && director.shots === beforeGrip &&
        director.cues.length === 0;
    }
    director.toggleLoop();
    checks.emptyRecording = director.mode === 'idle';
    console.log('Empty grip', JSON.stringify(checks));
    // Take a ball by ray, aim at the cup and release without moving
    // the player's head. Then pick up another with a close hand.
    const drop = world.starDrop;
    const [cherry, lagoon] = drop.balls;
    const r = hand('right');
    await lookAt(cherry.home);
    await button(right, 1, 1);
    await step();
    checks.orb = r.held === cherry && !interactions.ghost.visible;
    await lookAt(drop.rim);
    checks.cup = r.overCup && r.held === cherry;
    await button(right, 1, 0);
    await step();
    checks.drop = !r.held && ['loading', 'seated', 'refill'].includes(cherry.state);
    const moveGrip = async (worldPoint) => {
      const pose = await remote('get_transform', { device: right });
      const shift = worldPoint.clone().sub(r.grip.getWorldPosition(new THREE.Vector3()));
      // Controller poses are in tracking space, even after a travel turn.
      shift.applyQuaternion(player.quaternion.clone().invert());
      const position = new THREE.Vector3().copy(pose.position).add(shift);
      await remote('set_transform', {device:right,position});
      await step();
    };
    const origin = r.grip.getWorldPosition(new THREE.Vector3());
    await moveGrip(lagoon.home);
    await button(right, 1, 1);
    await step();
    checks.nearBall = r.held === lagoon;
    await moveGrip(drop.rim.clone().add(new THREE.Vector3(0,0.28,0)));
    await button(right, 1, 0);
    await step();
    await moveGrip(origin);
    for(let i=0;i<110 && drop.shots<2;i++) await step();
    checks.pair = drop.shots === 2 && !r.held;
    // Aim the third orb at open water with Grip held. The trigger
    // should throw it immediately and leave the cup score alone.
    const prism = drop.balls[2];
    await lookAt(prism.home);
    await button(right, 1, 1);
    await step();
    checks.thirdBall = r.held === prism;
    await lookAt(new THREE.Vector3(-3, 0.1, -17));
    await select();
    await button(right, 1, 0);
    await step();
    checks.starSkip = !r.held && drop.skips === 1 && drop.shots === 2;
    console.log('Star Drop', JSON.stringify(checks));
    // Use real Touch edges for both launches, then accelerate only the
    // flight clock. The catch must resolve against the new tracked palm.
    const [jet,boom] = world.flyers;
    const throwToy = async toy => {
      await lookAt(toy.home);
      await button(right,1,1);
      await step();
      const held = r.held===toy && !interactions.ghost.visible;
      await lookAt(new THREE.Vector3(1,6,-26));
      const weights=r.visual.getObjectByName('Flight glove').morphTargetInfluences;
      if (toy === jet) {
        const nose=jet.root.getWorldDirection(new THREE.Vector3());
        checks.jetGrip=nose.dot(r.pointer.getWorldDirection(new THREE.Vector3()))>.999 && weights[2]>.7;
      } else {
        const band=boom.root.localToWorld(new THREE.Vector3(-.245,0,.11));
        const pinch=r.palm.localToWorld(new THREE.Vector3(0,.038,-.053));
        checks.tipGrip=band.distanceTo(pinch)<.001 && weights[1]>.7;
      }
      await select();
      await button(right,1,0);
      await step();
      return held && !r.held && toy.state==='air';
    };
    const fly = (toy,seconds) => {
      for(let n=0;n<seconds*72;n++) toy.update(1/72,fireworks.time,interactions);
    };
    checks.jet = await throwToy(jet);
    fly(jet,3);
    checks.jetLoop = jet.root.position.y>10 && jet.spool>0;
    fly(jet,5);
    checks.jetRestocked = jet.state==='idle' && !jet.sound;
    checks.boomerang = await throwToy(boom);
    fly(boom,2.65);
    checks.longThrow = boom.root.position.z < -31;
    const palm=window.__app.camera.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(.42,.03,-.45));
    await moveGrip(palm);
    fly(boom,4);
    checks.catch = r.held===boom && boom.catches===1 && !boom.sound;
    // A second squeeze and trigger can launch a caught toy again.
    await button(right,1,1);
    await step();
    await lookAt(new THREE.Vector3(2,7,-23));
    await select();
    await button(right,1,0);
    await step();
    checks.rethrow = !r.held && boom.throws===2;
    boom.reset();
    await moveGrip(origin);
    console.log('Flight toys',JSON.stringify(checks));
    // The launch console: point at the stick with the screen right behind it
    const { launch } = world, desk = launch.console;
    const tip = (h) => h.barWorldPos(new THREE.Vector3());
    await lookAt(tip(desk.stick));
    checks.stickCue = r._overHandle === desk.stick && !r._overSpot;
    await select();
    checks.stickEarly = launch.spot.id === 'camp' && !r.plunger && performance.now() < desk.noteUntil;
    launch.state = 'return';
    launch.back = { x: -20, y: 1400, z: 20, vx: 0, vy: -100, vz: 0, tiltX: 0, tiltZ: 0, thrust: 0, t: 0, result: null };
    await remote('set_select_value', { device: right, value: 1 });
    await step();
    checks.stickHeld = r.plunger === desk.stick && launch.pilot === 'hand' && Math.hypot(launch.steer.x, launch.steer.z) < 0.2;
    await moveGrip(r.grip.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0.08, 0, 0)));
    checks.stickFlies = Math.hypot(launch.steer.x, launch.steer.z) > 0.4;
    await remote('set_select_value', { device: right, value: 0 });
    await step();
    checks.stickReleased = !r.plunger && launch.pilot === null && launch.spot.id === 'camp';
    launch.abort();
    await moveGrip(origin);
    // the abort button: one press lifts the guard, the next blows it up
    launch.start();
    launch.state = 'flight';
    launch.flight = { t: 5, v: 60, y: 200, z: 0, pitch: 0 };
    await lookAt(tip(desk.abort));
    checks.abortCue = r._overHandle === desk.abort && !r._overSpot;
    await select();
    checks.abortGuard = launch.guardUp && launch.state === 'flight' && !r.plunger;
    await select();
    checks.abortBlows = launch.state === 'lost' && launch.spot.id === 'camp' && !r.plunger;
    launch.abort();
    await lookAt(tip(desk.leverHandle));
    await remote('set_select_value', { device: right, value: 1 });
    await step();
    const ahead = new THREE.Vector3(0, 0, -0.32).applyQuaternion(desk.root.quaternion);
    await moveGrip(r.grip.getWorldPosition(new THREE.Vector3()).add(ahead));
    checks.leverPushed = launch.state === 'count';
    await remote('set_select_value', { device: right, value: 0 });
    await step();
    launch.abort();
    await moveGrip(origin);
    // Aim a real Touch ray at a curved lens, board the ship and hit the
    // Camp key with the panel now in its new frame of reference.
    const startPosition = player.position.clone(), startRotation = player.quaternion.clone();
    const panelPoint = (x, y, z = .01) => desk.screen.localToWorld(new THREE.Vector3(x,y,z));
    await lookAt(panelPoint(-.302, .14, .045));
    await select();
    checks.prismSelected = launch.payload === 2;
    await lookAt(panelPoint(.21, -.17));
    await select();
    checks.shipView = launch.onboard && launch.cabin.root.visible && player.position.y > 120;
    // Use actual tracked steps. A head clamp can appear correct at first,
    // then pull the whole room along on the following animation frame.
    const basePose = (await remote('get_transform', { device: 'headset' })).position;
    const eyes = () => window.__app.camera.getWorldPosition(new THREE.Vector3());
    const flat = v => v.clone().setY(0);
    const walkRoom = async (delta) => {
      const offset = flat(delta).applyQuaternion(player.quaternion.clone().invert());
      const position = offset.add(basePose);
      await remote('set_transform', { device: 'headset', position });
      await step(4);
    };
    const cabin = launch.cabin.root, shipOrigin = flat(player.position);
    const shipEyes = eyes();
    launch.start();
    launch.state = 'flight';
    launch.flight = { t: 5, v: 60, y: 200, z: 0, pitch: 0 };
    const toGlass = new THREE.Vector3(0, 0, -1.4).applyQuaternion(cabin.quaternion);
    await walkRoom(toGlass);
    checks.walkToGlass = flat(player.position).distanceTo(shipOrigin) < .001 &&
      flat(eyes().sub(shipEyes)).distanceTo(toGlass) < .01 &&
      cabin.worldToLocal(eyes()).z < -1.3 && cabin.position.y > 128;
    await walkRoom(new THREE.Vector3());
    checks.leaveGlass = flat(eyes()).distanceTo(flat(shipEyes)) < .01;
    launch.abort();
    await lookAt(panelPoint(0, -.17));
    await select();
    checks.towerView = launch.spot.id === 'deck';
    const liftOrigin = flat(player.position), liftEyes = eyes();
    const towardDesk = new THREE.Vector3(-.35, 0, -.41).applyQuaternion(desk.root.quaternion);
    await walkRoom(towardDesk);
    const handHome = r.grip.getWorldPosition(new THREE.Vector3());
    await moveGrip(tip(desk.leverHandle));
    await button(right, 1, 1);
    await step();
    checks.towerReach = r.plunger === desk.leverHandle && flat(player.position).distanceTo(liftOrigin) < .001 &&
      flat(eyes().sub(liftEyes)).distanceTo(towardDesk) < .01;
    await button(right, 1, 0);
    await step();
    await moveGrip(handHome);
    // Lean up to the rail while the lift is climbing, then step back.
    launch.liftWait = 0;
    const rail = new THREE.Vector3(-1.48, 0, 0).applyQuaternion(launch.root.quaternion);
    await walkRoom(rail);
    checks.leanAtRail = flat(player.position).distanceTo(liftOrigin) < .001 &&
      flat(eyes().sub(liftEyes)).distanceTo(rail) < .01 && launch.liftV > 0;
    await walkRoom(new THREE.Vector3());
    checks.leaveRail = flat(eyes()).distanceTo(flat(liftEyes)) < .01;
    await lookAt(panelPoint(-.206, -.17));
    await select();
    checks.homeView = launch.spot.id === 'camp' && !launch.cabin.root.visible && player.position.y < 1;
    // Restore the original spawn for the following rack interaction.
    player.position.copy(startPosition);
    player.quaternion.copy(startRotation);
    await step();
    console.log('Launch console', JSON.stringify(checks));
    const slot = world.restocker.slots.find((s) => s.anchor.name === 'rocketGrand');
    const item = slot.item;
    await lookAt(item.root.localToWorld(new THREE.Vector3(0, item.grabY, 0)));
    checks.focus = hand('right')._hoverItem === item;
    await button(right, 1, 1);
    await step();
    checks.pull = hand('right').held === item && item.root.visible && !slot.displayed;
    const facingViewer = (item) => {
      const eye = window.__app.camera.getWorldPosition(new THREE.Vector3());
      const direction = eye.sub(item.root.getWorldPosition(new THREE.Vector3()));
      direction.y = 0;
      return item.root.getWorldDirection(new THREE.Vector3()).dot(direction.normalize()) > 0.96;
    };
    checks.heldBadge = facingViewer(item);
    const view = renderer.xr.getCamera().cameras[0].viewport;
    const res = window.__app.pool.uniforms.uRes.value;
    checks.eyeSize = res.x === view.z && res.y === view.w;
    let lamps = 0;
    window.__app.scene.traverseVisible((o) => {
      if (o.isPointLight) lamps++;
    });
    checks.vrLights = lamps === 6;
    await lookAt(interactions.pads[0].position);
    checks.preview = !!hand('right').landing;
    await select();
    checks.place = item.state === 'planted' && !hand('right').held;
    checks.plantedBadge = facingViewer(item);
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
    for (let i = 0; i < 120 && !slot.displayed; ++i) await step();
    checks.ballsReturned = drop.balls.every(b => b.state === 'idle' && b.root.visible);
    checks.restock = slot.displayed && slot.item && !slot.item.root.visible;
    checks.wristRate = !!hand('left').grip.getObjectByName('App FPS')?.visible;
    // Teleport with a translated headset to catch rig-origin placement bugs.
    const travel = interactions.teleport;
    const stick = async (x, y) => {
      await remote('set_gamepad_state', {
        device: right,
        axes: [
          { index: 0, value: x },
          { index: 1, value: y },
        ],
      });
      await step();
    };
    const head = () => window.__app.camera.getWorldPosition(new THREE.Vector3());
    const facing = () => window.__app.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const spot = () => hand('right').pointer.getWorldPosition(new THREE.Vector3());
    const aimAtGround = async (point) => {
      // Slightly above the spot so the descending arc lands close to it.
      const origin = spot(),
        d = origin.distanceTo(point);
      await lookAt(point.clone().setY(point.y + 0.035 * d * d));
    };
    const pose0 = await remote('get_transform', { device: 'headset' });
    const p0 = pose0.position;
    await remote('set_transform', {
      device: 'headset',
      position: { x: p0.x + 0.28, y: p0.y, z: p0.z + 0.13 },
    });
    await step();
    const homeHead = head();
    await aimAtGround(drop.rack.position);
    await stick(0, -1);
    checks.noCupJump = travel.active && !travel.valid;
    await stick(0, 0);
    await aimAtGround(world.stand.rack.position);
    await stick(0, -1);
    checks.noRackJump = travel.active && !travel.valid && travel.marker?.visible;
    await stick(0, 0);
    checks.blockedRelease = !travel.active && head().setY(0).distanceTo(homeHead.clone().setY(0)) < 0.01;
    await aimAtGround(new THREE.Vector3(2.1, 0, -3.2));
    await stick(0, -1);
    checks.arc = travel.active && travel.valid && travel.arc?.visible && travel.marker?.visible;
    const startYaw = travel.yaw;
    const poseR = await remote('get_transform', { device: right });
    const turned = new THREE.Quaternion()
      .copy(poseR.orientation)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.7));
    await remote('set_transform', {
      device: right,
      orientation: { x: turned.x, y: turned.y, z: turned.z, w: turned.w },
    });
    await step();
    const goal = travel.target.clone();
    const heading = () => new THREE.Vector3(-Math.sin(travel.yaw), 0, -Math.cos(travel.yaw));
    const forward = heading();
    checks.wrist = travel.yaw < startYaw - 0.8 && head().distanceTo(homeHead) < 0.1;
    await stick(0, 0);
    checks.arrived = head().setY(0).distanceTo(goal.setY(0)) < 0.06 && facing().dot(forward) > 0.999;
    checks.released = !travel.active && !travel.arc?.visible && !travel.marker?.visible;
    const landed = head();
    await aimAtGround(new THREE.Vector3(0.6, 0, 0));
    await stick(0, -1);
    await stick(1, 0);
    checks.steerWithoutSnap =
      travel.active && facing().dot(forward) > 0.999 && Math.abs(heading().dot(forward)) < 0.03;
    await select();
    await stick(0, 0);
    checks.cancelJump = !travel.active && head().distanceTo(landed) < 0.05 && !hand('right').held;
    await stick(0, -1);
    const pin = travel.target.clone();
    await tap(right, 1);
    await lookAt(spot().add(new THREE.Vector3(0, 0, -5)));
    checks.pinned = travel.pinned && travel.target.distanceTo(pin) < 0.001 && !hand('right').held;
    await stick(0, 0);
    checks.pinnedFacing = head().setY(0).distanceTo(pin.setY(0)) < 0.06 && facing().z < -0.999;
    // A left stick step still works after a pinned arrival.
    const beforeWalk = head();
    await remote('set_gamepad_state', { device: left, axes: [{ index: 1, value: -1 }] });
    await step(3);
    await remote('set_gamepad_state', { device: left, axes: [{ index: 1, value: 0 }] });
    await step();
    checks.walk = head().z < beforeWalk.z - 0.01;
    console.log('Teleport', JSON.stringify(checks));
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
  await checkMenu();
  for (const [name, ok] of Object.entries(result)) assert.equal(ok, true, name);
  assert.deepEqual(errors, []);
  console.log('PASS: Quest 3 stereo, Touch controls, grabs, show, directed teleport and return to title.');
} finally {
  await browser?.close();
  site.close();
}
