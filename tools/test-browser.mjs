import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

export async function launchTestBrowser() {
  const executablePath = [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium', '/usr/bin/chromium',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => p && existsSync(p));
  return chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required', '--no-sandbox'],
  });
}

export async function serveTestSite(port) {
  const base = process.env.TEST_URL || 'http://127.0.0.1:' + port;
  const server = process.env.TEST_URL ? null : spawn(process.execPath, ['tools/serve.mjs'], {
    env: { ...process.env, PORT: String(port) }, stdio: 'pipe',
  });
  const close = () => server?.kill();
  for (let i = 0; i < 100; ++i) {
    try { if ((await fetch(base)).ok) return { base, close }; } catch {}
    await delay(100);
  }
  close();
  throw new Error('Test server did not start at ' + base);
}
