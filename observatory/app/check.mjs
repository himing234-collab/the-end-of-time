import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const runtime = process.env.PLAYWRIGHT_NODEJS_PATH;
const runtimeRequire = runtime && createRequire(join(dirname(dirname(runtime)), 'package.json'));

function load(name) {
  try {
    return require(name);
  } catch (error) {
    if (!runtimeRequire) throw error;
    return runtimeRequire(name);
  }
}

const { chromium } = load('playwright');
const { PNG } = load('pngjs');
const options = new Set(process.argv.slice(2));
const base = process.env.TEST_URL || 'http://localhost:3000';
const url = new URL(base);
url.searchParams.set('test', '');
const shotDirectory = process.env.TEST_SHOTS || fileURLToPath(new URL('../time-screenshots', import.meta.url));
const diagnostic = (page) => page.evaluate(() => window.__timeDiagnostics());
const canvasSelector = '#scene canvas';
const timeout = 20_000;

function launch(webgl = true) {
  return chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: webgl
      ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
      : ['--disable-webgl'],
  });
}

function collectErrors(page, allowWebGLFailure = false) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (allowWebGLFailure && /Error creating WebGL context/.test(text)) return;
    errors.push(text);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  return errors;
}

async function expectState(page, fields) {
  await page.waitForFunction((values) => {
    const state = window.__timeDiagnostics?.();
    return state && Object.entries(values).every(([key, value]) => state[key] === value);
  }, fields, { polling: 75, timeout });
  return diagnostic(page);
}

async function openScene(page) {
  if (url.protocol === 'file:') await page.context().setOffline(true);
  const response = await page.goto(url.toString(), { waitUntil: 'load' });
  if (url.protocol !== 'file:') {
    assert.ok(response?.ok(), `Scene returned ${response?.status() ?? 'no HTTP response'}`);
  }
  await expectState(page, { ready: true, chapter: 0, crossing: 'orbit' });
  await page.waitForFunction(() => window.__timeDiagnostics().frames >= 7, null, { polling: 80, timeout });
  const glVersion = await page.locator(canvasSelector).evaluate((canvas) => {
    const gl = canvas.getContext('webgl2');
    return gl?.getParameter(gl.VERSION);
  });
  assert.match(glVersion ?? '', /^WebGL 2/, 'The scene did not obtain a WebGL 2 context');
  assert.ok(await page.getByRole('heading', { level: 1 }).isVisible());
}

async function screenshot(page, filename) {
  await mkdir(shotDirectory, { recursive: true });
  return page.screenshot({ path: join(shotDirectory, filename), animations: 'disabled', timeout });
}

function checkLight(buffer, mobile) {
  const { width, height, data } = PNG.sync.read(buffer);
  const bounds = mobile ? [0.17, 0.83, 0.14, 0.58] : [0.42, 0.96, 0.12, 0.85];
  let dark = 0;
  let light = 0;
  let count = 0;
  for (let y = Math.floor(height * bounds[2]); y < height * bounds[3]; y += 3) {
    for (let x = Math.floor(width * bounds[0]); x < width * bounds[1]; x += 3) {
      const index = (y * width + x) * 4;
      const peak = Math.max(data[index], data[index + 1], data[index + 2]);
      if (peak < 35) dark++;
      if (peak > 95) light++;
      count++;
    }
  }
  assert.ok(dark / count > 0.16, 'The scene has lost its dark negative space');
  assert.ok(light / count > 0.004, 'The scene is missing a rendered light source');
}

async function pointOnCanvas(page, mobile = false) {
  const point = await page.locator(canvasSelector).evaluate((canvas, isMobile) => {
    const box = canvas.getBoundingClientRect();
    const candidates = isMobile ? [[0.55, 0.29], [0.74, 0.37], [0.45, 0.43]] : [[0.74, 0.45], [0.82, 0.40], [0.68, 0.48]];
    for (const [relativeX, relativeY] of candidates) {
      const x = Math.round(box.left + box.width * relativeX);
      const y = Math.round(box.top + box.height * relativeY);
      if (document.elementFromPoint(x, y) === canvas) return { x, y };
    }
    return null;
  }, mobile);
  assert.ok(point, 'Interface overlays intercepted all tested interaction points');
  return point;
}

async function waitForOrbitChange(page, previous) {
  await page.waitForFunction(({ yaw, pitch }) => {
    const state = window.__timeDiagnostics();
    return Math.abs(state.yaw - yaw) + Math.abs(state.pitch - pitch) > 0.065;
  }, previous, { polling: 75, timeout });
}

async function testDesktop(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  const errors = collectErrors(page);
  try {
    await openScene(page);
    checkLight(await screenshot(page, '01-orbit.png'), false);
    console.log('PASS desktop WebGL 2 startup, lit render, and 1440×900 screenshot');
    if (options.has('--shots-only')) return;

    const starting = await diagnostic(page);
    const { x, y } = await pointOnCanvas(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 115, y + 39, { steps: 10 });
    await page.mouse.up();
    await waitForOrbitChange(page, starting);
    await page.mouse.wheel(0, -400);
    await page.waitForFunction((distance) => window.__timeDiagnostics().distance < distance - 0.15, starting.distance, { polling: 75, timeout });
    await page.locator('#reset').click();
    await page.waitForFunction((initial) => {
      const current = window.__timeDiagnostics();
      return Math.abs(current.distance - initial.distance) < 0.25 && Math.abs(current.yaw - initial.yaw) < 0.11;
    }, starting, { polling: 75, timeout });
    console.log('PASS mouse orbit, wheel zoom, and camera reset');

    await page.locator('.chapter[data-chapter="1"]').click();
    await expectState(page, { chapter: 1 });
    await page.waitForFunction(() => Math.abs(window.__timeDiagnostics().phase - 1) < 0.15, null, { polling: 75, timeout });
    if (options.has('--all-shots')) await screenshot(page, '02-lens.png');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('3');
    await expectState(page, { chapter: 2 });
    await page.waitForFunction(() => Math.abs(window.__timeDiagnostics().phase - 2) < 0.15, null, { polling: 75, timeout });
    if (options.has('--all-shots')) await screenshot(page, '03-rupture.png');
    await page.keyboard.press('1');
    await expectState(page, { chapter: 0 });
    console.log('PASS three chapters by pointer and keyboard with scene transitions');

    await page.locator('#pause').click();
    await page.waitForFunction(() => Math.abs(window.__timeDiagnostics().rate) < 0.015, null, { polling: 75, timeout });
    const paused = await diagnostic(page);
    await page.waitForFunction((frames) => window.__timeDiagnostics().frames >= frames + 6, paused.frames, { polling: 75, timeout });
    assert.ok(Math.abs((await diagnostic(page)).time - paused.time) < 0.05, 'World time moved while paused');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Space');
    await page.waitForFunction((time) => window.__timeDiagnostics().time > time + 0.08, paused.time, { polling: 75, timeout });
    await page.locator('#reverse').click();
    await page.waitForFunction(() => window.__timeDiagnostics().rate < -0.1, null, { polling: 75, timeout });
    const reversed = await diagnostic(page);
    await page.waitForFunction((time) => window.__timeDiagnostics().time < time - 0.09, reversed.time, { polling: 75, timeout });
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('v');
    await page.waitForFunction(() => window.__timeDiagnostics().rate > 0.1, null, { polling: 75, timeout });
    console.log('PASS pause, keyboard resume, and actual backward simulation time');

    assert.equal((await diagnostic(page)).sound, false, 'The page started with audio enabled');
    await page.locator('#sound').click();
    await expectState(page, { sound: true });
    await page.locator('#sound').click();
    await expectState(page, { sound: false });
    console.log('PASS user-initiated WebAudio on/off');

    await page.locator('#help').click();
    await page.locator('#instructions[open]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#instructions[open]').waitFor({ state: 'detached' });
    console.log('PASS observatory instructions and Escape dismissal');

    await page.locator('#cross').click();
    await expectState(page, { crossing: 'diving' });
    await page.waitForFunction(() => window.__timeDiagnostics().dive > 0.15, null, { polling: 75, timeout });
    await expectState(page, { crossing: 'beyond' });
    await page.locator('#return').waitFor();
    if (options.has('--all-shots')) await screenshot(page, '04-beyond.png');
    await page.locator('#return').click();
    await expectState(page, { crossing: 'orbit' });
    const hold = await pointOnCanvas(page);
    await page.mouse.move(hold.x, hold.y);
    await page.mouse.down();
    await expectState(page, { crossing: 'diving' });
    await page.mouse.up();
    await expectState(page, { crossing: 'beyond' });
    await page.keyboard.press('Escape');
    await expectState(page, { crossing: 'orbit' });
    console.log('PASS button and mouse hold crossing, return, and Escape');

    const fullscreenEnabled = await page.evaluate(() => document.fullscreenEnabled);
    if (fullscreenEnabled) {
      await page.locator('#fullscreen').click();
      await page.waitForFunction(() => Boolean(document.fullscreenElement), null, { polling: 75, timeout });
      await page.locator('#fullscreen').click();
      await page.waitForFunction(() => !document.fullscreenElement, null, { polling: 75, timeout });
      console.log('PASS native fullscreen enter and exit');
    }
  } finally {
    await page.close();
    assert.deepEqual(errors, [], 'Unexpected desktop browser errors');
  }
}

async function testMobile(browser) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  });
  const errors = collectErrors(page);
  try {
    await openScene(page);
    const dimensions = await page.evaluate(() => ({
      actual: document.documentElement.scrollWidth,
      available: document.documentElement.clientWidth,
    }));
    assert.equal(dimensions.actual, dimensions.available, 'The portrait layout overflows horizontally');
    checkLight(await screenshot(page, '05-mobile.png'), true);
    if (options.has('--shots-only')) return;

    const before = await diagnostic(page);
    const { x, y } = await pointOnCanvas(page, true);
    const session = await page.context().newCDPSession(page);
    // Dispatch the complete gesture without waiting for a software compositor to acknowledge each point.
    await Promise.all([
      session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] }),
      session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 27, y: y - 7, id: 0 }] }),
      session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 54, y: y - 15, id: 0 }] }),
      session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    ]);
    await waitForOrbitChange(page, before);
    const beforePinch = await diagnostic(page);
    await Promise.all([
      session.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: x - 30, y, id: 0 }, { x: x + 30, y, id: 1 }],
      }),
      session.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: x - 52, y, id: 0 }, { x: x + 52, y, id: 1 }],
      }),
      session.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: x - 70, y, id: 0 }, { x: x + 70, y, id: 1 }],
      }),
      session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    ]);
    await page.waitForFunction((distance) => window.__timeDiagnostics().distance < distance - 0.15, beforePinch.distance, { polling: 75, timeout });
    await page.locator('.chapter[data-chapter="2"]').tap();
    await expectState(page, { chapter: 2 });
    await page.locator('#cross').tap();
    await expectState(page, { crossing: 'beyond' });
    await page.locator('#return').tap();
    await expectState(page, { crossing: 'orbit' });
    console.log('PASS 390×844 portrait layout, touch orbit, pinch zoom, chapter tap, crossing, and return');
  } finally {
    await page.close();
    assert.deepEqual(errors, [], 'Unexpected mobile browser errors');
  }
}

async function testFallback() {
  const browser = await launch(false);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = collectErrors(page, true);
    if (url.protocol === 'file:') await page.context().setOffline(true);
    await page.goto(url.toString(), { waitUntil: 'load' });
    assert.equal(await page.evaluate(() => document.createElement('canvas').getContext('webgl2')), null);
    assert.ok(await page.getByRole('heading', { level: 1 }).isVisible());
    assert.ok(await page.locator('#scene').isVisible());
    const notice = page.locator('#notice');
    await notice.waitFor();
    assert.match(await notice.textContent(), /WebGL 2/);
    for (const selector of ['#cross', '#pause', '#reverse']) {
      assert.ok(await page.locator(selector).isDisabled(), `Unavailable control ${selector} was still enabled`);
    }
    await page.locator('.chapter[data-chapter="1"]').click();
    assert.equal(await page.locator('body').getAttribute('data-chapter'), '1');
    if (options.has('--require-poster')) {
      const background = await page.locator('#scene').evaluate((element) => getComputedStyle(element).backgroundImage);
      assert.match(background, /data:image\/webp|\.webp/, 'Offline poster artwork was missing');
    }
    assert.deepEqual(errors, [], 'Unexpected errors with WebGL disabled');
    if (options.has('--all-shots')) await screenshot(page, '06-fallback.png');
    console.log('PASS graceful page load with WebGL disabled');
  } finally {
    await browser.close();
  }
}

if (!options.has('--fallback-only')) {
  const browser = await launch();
  try {
    if (!options.has('--mobile-only')) await testDesktop(browser);
    if (!options.has('--desktop-only')) await testMobile(browser);
  } finally {
    await browser.close();
  }
}
if (options.has('--fallback-only') || (!options.has('--shots-only') && !options.has('--mobile-only') && !options.has('--desktop-only'))) await testFallback();
console.log(`Screenshots saved to ${shotDirectory}`);
