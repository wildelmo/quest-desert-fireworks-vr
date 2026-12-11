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
  // "Explore camp" is normally hidden on touch devices. Emulate a desktop
  // embedded in a preview that has disabled the Pointer Lock API.
  await page.evaluate(() => {
    window.__app.renderer.domElement.requestPointerLock = undefined;
    document.querySelector('#camp').click();
  });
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
  assert.deepEqual(errors, []);
  console.log('PASS: touch, mouse, keyboard, loop playback, mute, watch, camp, and return to menu.');
} finally {
  await browser?.close();
  site.close();
}
