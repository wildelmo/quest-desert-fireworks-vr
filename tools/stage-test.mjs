// Exercise real page controls. Step the game's clock independently of the
// display so a full loop can run quickly even on a software GPU.
import assert from 'node:assert/strict';
import { launchTestBrowser, serveTestSite } from './test-browser.mjs';

const site = await serveTestSite(3186);
let browser;
try {
  browser = await launchTestBrowser();
  const page = await browser.newPage({ viewport: { width: 720, height: 450 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.setDefaultTimeout(120000);
  await page.goto(site.base);
  await page.waitForFunction(() => !document.body.classList.contains('loading'));
  await page.evaluate(() => {
    const { renderer, world, fireworks, stage, director } = window.__app;
    renderer.setAnimationLoop(null);
    const original = fireworks.mortarShot.bind(fireworks);
    window.patterns = [];
    fireworks.mortarShot = (pos, opts) => {
      window.patterns.push(opts.pattern);
      original(pos, opts);
    };
    window.advance = (seconds) => {
      for (let i = 0; i < Math.round(seconds * 40); i++) {
        const t = fireworks.time + 0.025;
        world.update(0.025, t);
        fireworks.update(0.025, t);
        window.__app.interactions.update(0.025, t);
        director.update();
        stage.update();
      }
    };
  });
  const advance = (seconds) => page.evaluate((seconds) => window.advance(seconds), seconds);
  const click = (selector) => page.locator(selector).click();
  await click('#btn-help');
  assert.equal(await page.locator('#help').isVisible(), true);
  await page.keyboard.press('Escape');
  await click('#sound-btn');
  await click('#btn-desktop');
  await page.waitForFunction(() => window.__app.audio.ready);
  assert.equal(await page.evaluate(() => window.__app.audio.ctx.state), 'running');
  await click('#sound-btn');
  // The desktop desk is picked in world space. The same actions are also
  // available on big touch targets on a narrow phone.
  await click('#launch-rocket');
  await advance(.1);
  const tapDesk = async (x,y,z) => {
    const point = await page.evaluate(([x,y,z]) => {
      const { camera, world, THREE } = window.__app;
      const p = world.launch.console.screen.localToWorld(new THREE.Vector3(x,y,z)).project(camera);
      return [(1+p.x)*innerWidth/2, (1-p.y)*innerHeight/2];
    }, [x,y,z]);
    await page.touchscreen.tap(...point);
    await advance(.1);
  };
  await tapDesk(-.546, .14, .045);
  assert.equal(await page.evaluate(() => window.__app.world.launch.payload), 0);
  await tapDesk(.21, -.17, .009);
  assert.equal(await page.evaluate(() => window.__app.world.launch.onboard), true);
  await page.setViewportSize({ width: 375, height: 770 });
  await click('#payloads button:last-child');
  await advance(.1);
  assert.equal(await page.evaluate(() => window.__app.world.launch.payload), 2);
  await click('#view button:nth-child(4)');
  await advance(.1);
  assert.equal(await page.evaluate(() => window.__app.world.launch.spot.id), 'ridge');
  await click('#launch-rocket');
  await advance(.1);
  assert.equal(await page.locator('#payloads').isVisible(), false);
  await click('#launch-rocket');
  await advance(.1);
  assert.equal(await page.evaluate(() => window.__app.world.launch.guardUp), true);
  await click('#launch-rocket');
  await advance(.1);
  assert.equal(await page.evaluate(() => window.__app.world.launch.state), 'ready');
  await click('#leave-pad');
  await page.setViewportSize({ width: 720, height: 450 });
  await advance(.1);
  await click('#choices button:nth-child(5)');
  await page.keyboard.press('l');
  await page.touchscreen.tap(390, 119);
  await advance(0.5);
  await page.keyboard.press('2');
  await page.mouse.move(217, 134);
  await page.mouse.down();
  await page.mouse.move(397, 108);
  await advance(0.4);
  await page.mouse.up();
  await click('#loop');
  await advance(1.5);
  assert.deepEqual(await page.evaluate(() => window.patterns), [
    'corona',
    'dahlia',
    'dahlia',
    'corona',
    'dahlia',
    'dahlia',
  ]);
  await click('#loop');
  await advance(0.1);
  assert.equal(await page.locator('#loop').innerText(), 'Record loop');

  await click('#draw');
  assert.equal(await page.locator('#draw').getAttribute('aria-pressed'), 'true');
  await click('#loop');
  await page.mouse.move(245, 155);
  await page.mouse.down();
  await page.mouse.move(360, 60, { steps: 12 });
  await page.mouse.move(475, 155, { steps: 12 });
  await advance(0.25);
  const preview = () => page.evaluate(() => {
    const { scene, renderer, camera } = window.__app;
    renderer.render(scene, camera);
    return scene.getObjectByName('Skywriting')?.visible;
  });
  assert.equal(await preview(), true);
  await page.mouse.up();
  await advance(0.1);
  assert.equal(await preview(), false);
  assert.equal(await page.evaluate(() => window.__app.director.cues.length), 1);
  await click('#loop');
  await advance(2.25);
  assert.deepEqual(await page.evaluate(() => window.patterns.slice(-2)), ['skywriting', 'skywriting']);
  await click('#loop');
  await page.keyboard.press('d');
  assert.equal(await page.locator('#draw').getAttribute('aria-pressed'), 'false');
  await click('#back-btn');
  await click('#btn-show');
  await advance(4.5);
  assert.equal(
    await page.evaluate(
      () => window.__app.world.show.running && document.body.classList.contains('watching')
    ),
    true
  );
  await page.mouse.move(33, 67);
  await click('#show-toggle');
  await advance(0.1);
  assert.equal(await page.evaluate(() => window.__app.world.show.running), false);
  await page.keyboard.press('Escape');
  await click('#btn-desktop');
  await page.evaluate(() => document.querySelector('#camp').click());
  await page.mouse.move(300, 200);
  await page.mouse.down();
  await page.mouse.move(450, 135);
  await page.mouse.up();
  assert.ok(await page.evaluate(() => window.__app.interactions.desktop.pitch > 0));
  await page.keyboard.press('m');
  assert.ok(
    await page.evaluate(
      () => !document.querySelector('#overlay').inert && !window.__app.interactions.desktop.enabled
    )
  );
  await click('#btn-sandbox');
  await advance(0.1);
  const aim = (key) =>
    page.evaluate((key) => {
      const { camera, world, interactions, THREE } = window.__app;
      const pos = new THREE.Vector3();
      if (key === 'jet' || key === 'boomerang') pos.copy(world.flyers[key==='jet'?0:1].home);
      else if (key === 'lake') pos.set(-3, 0.1, -16);
      else if (key === 'cup') pos.copy(world.starDrop.rim);
      else if (String(key).startsWith('ball')) pos.copy(world.starDrop.balls[Number(key.at(-1))].home);
      else if (key === 'exit') world.exitBoard.getWorldPosition(pos);
      else if (key === 'planted') {
        const item = [...interactions.fireworks.items].find((i) => i.state === 'planted' && !i.isLit);
        item.root.localToWorld(pos.set(0, item.grabY, 0));
      } else if (typeof key === 'number') pos.copy(interactions.pads[key].position);
      else {
        const item = world.restocker.slots.find((s) => s.anchor.name === key).item;
        item.root.localToWorld(pos.set(0, item.grabY, 0));
      }
      pos.project(camera);
      return [((pos.x + 1) * innerWidth) / 2, ((1 - pos.y) * innerHeight) / 2];
    }, key);
  const playBall = async (index) => {
    const ball = await aim('ball' + index);
    const cup = await aim('cup');
    for (const [x,y] of [ball,cup]) {
      const {width,height} = page.viewportSize();
      assert.ok(x>0 && x<width && y>0 && y<height, 'cup and balls inside view');
    }
    const before = await page.evaluate(() => window.__app.world.starDrop.shots);
    await page.touchscreen.tap(...ball);
    await advance(0.1);
    assert.equal(await page.evaluate(() => window.__app.interactions.desktop.held?.design.name),
      ['Cherry','Lagoon','Prism'][index]);
    await page.touchscreen.tap(...cup);
    await advance(1.1);
    assert.equal(await page.evaluate(() => window.__app.world.starDrop.shots), before+1);
    assert.equal(await page.evaluate(() => window.patterns.at(-1)), ['dahlia','corona','prism'][index]);
    await advance(2);
    assert.ok(await page.evaluate(() => window.__app.interactions.desktop.pitch>0.5));
    await advance(3.5);
    assert.ok(await page.evaluate(() => window.__app.world.starDrop.balls.every(b=>b.root.visible && b.state==='idle')));
  };
  // From the normal Sandbox view, a second tap over the water throws the
  // selected ball. The camera comes back and the cup remains usable.
  await page.touchscreen.tap(...await aim('ball1'));
  await advance(0.1);
  await page.touchscreen.tap(...await aim('lake'));
  await advance(1);
  assert.equal(await page.evaluate(() => window.__app.world.starDrop.skips), 1);
  assert.equal(await page.evaluate(() => window.__app.interactions.desktop.held), null);
  await advance(7);
  assert.ok(await page.evaluate(() => window.__app.interactions.desktop.atStand));
  for(const name of ['jet','boomerang']) {
    await page.touchscreen.tap(...await aim(name));
    await advance(.1);
    assert.equal(await page.evaluate(()=>window.__app.interactions.desktop.held?.flyer),true,name);
    await page.touchscreen.tap(360,146);
    await advance(1);
    assert.equal(await page.evaluate(()=>window.__app.interactions.desktop.held),null);
    await advance(7);
    if(name==='boomerang'){
      assert.equal(await page.evaluate(()=>window.__app.interactions.desktop.held?.boom),true);
      await page.keyboard.press('e');
      await advance(2);
    }
    await click('#face-stand');
    await advance(.15);
  }
  // The wider fins and Saturn hoop must leave each neighboring piece selectable.
  for (const name of ['rocketSmall', 'rocketMed', 'rocketGrand', 'rocketLarge', 'pinwheel']) {
    await page.mouse.move(...(await aim(name)));
    await advance(0.1);
    assert.equal(await page.evaluate(() => window.__app.interactions.desktop.focus?.typeName), name);
  }
  await playBall(2);
  await playBall(1);
  for (const [i, type] of ['rocketGrand', 'rocketLarge'].entries()) {
    await page.mouse.click(...(await aim(type)));
    await advance(0.1);
    assert.equal(await page.evaluate(() => window.__app.interactions.desktop.held?.typeName), type);
    await page.touchscreen.tap(...(await aim(i)));
    await advance(0.1);
    assert.equal(await page.evaluate(() => window.__app.interactions.desktop.held), null);
  }
  await advance(1.9);
  assert.equal(
    await page.evaluate(() =>
      window.__app.world.restocker.slots.every((s) => s.item?.typeName === s.anchor.name)
    ),
    true
  );
  const count = () =>
    page.evaluate(
      () => [...window.__app.fireworks.items].filter((i) => i.state === 'planted' && i.isLit).length
    );
  await click('#light-row');
  assert.equal(await count(), 1);
  await advance(0.6);
  assert.equal(await count(), 2);
  await advance(4);
  assert.ok(await page.evaluate(() => window.__app.interactions.desktop.pitch > 0.55));
  await click('#face-stand');
  await page.touchscreen.tap(...(await aim('exit')));
  assert.equal(await page.evaluate(() => document.querySelector('#overlay').inert), false);
  await page.setViewportSize({ width: 390, height: 844 });
  await click('#btn-desktop');
  await click('#draw');
  const cdp = await page.context().newCDPSession(page);
  const stroke = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: x === undefined ? [] : [{ x, y }],
  });
  await stroke('touchStart', 85, 260);
  await stroke('touchMove', 195, 120);
  await stroke('touchMove', 305, 260);
  await stroke('touchEnd');
  await advance(2.7);
  assert.equal(await page.evaluate(() => window.patterns.at(-1)), 'skywriting');
  await click('#back-btn');
  await click('#btn-sandbox');
  await advance(0.3);
  await playBall(0);
  for (const target of ['rocketGrand', 'exit', 0, 1, 2]) {
    const [x, y] = await aim(target);
    assert.ok(x > 0 && x < 390 && y > 0 && y < 844, 'outside portrait frame: ' + target);
  }
  await page.touchscreen.tap(...(await aim('rocketGrand')));
  await advance(0.1);
  assert.equal(await page.evaluate(() => window.__app.interactions.desktop.held?.typeName), 'rocketGrand');
  await page.touchscreen.tap(...(await aim(2)));
  await advance(0.1);
  await page.touchscreen.tap(...(await aim('planted')));
  assert.equal(await count(), 1, 'light the farthest firework by touch');
  await page.touchscreen.tap(...(await aim('exit')));
  assert.equal(await page.evaluate(() => document.querySelector('#overlay').inert), false);
  assert.deepEqual(errors, []);
  console.log('PASS: skywriting, touch, mouse, keyboard, loop playback, mute, watch, camp, and return to menu.');
} finally {
  await browser?.close();
  site.close();
}
