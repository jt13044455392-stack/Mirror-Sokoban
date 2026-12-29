import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, test as base } from '@playwright/test';

const require = createRequire(import.meta.url);
const frameworkBundles = Object.fromEntries(['react', 'react-dom'].map((name) => [
  name,
  join(dirname(require.resolve(`${name}/package.json`)), 'umd', `${name}.production.min.js`),
]));

const test = base.extend({
  game: async ({ page, baseURL }, use) => {
    const errors = [];
    const origin = new URL(baseURL).origin;
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (response) => {
      if (new URL(response.url()).origin === origin && response.status() >= 400) {
        errors.push(`${response.status()} ${response.url()}`);
      }
    });
    // Run the same production builds served by unpkg's React 18 URLs, but
    // avoid making the local browser regressions depend on the CDN's uptime.
    await page.route(/^https:\/\/unpkg\.com\/(react|react-dom)@18(?:\.3\.1)?\/umd\/\1\.production\.min\.js$/, async (route) => {
      const name = new URL(route.request().url()).pathname.split('/')[1].split('@')[0];
      await route.fulfill({ path: frameworkBundles[name], contentType: 'text/javascript' });
    });
    await use(page);
    expect(errors, 'same-origin HTTP and browser script errors').toEqual([]);
  },
});

const embeddedChapters = new Map([
  [3, 'layered-boxes.html'],
  [6, 'pit-pillar-playtest.html'],
  [7, 'mirror-gates.html'],
  [8, 'sealed-gates.html'],
  [9, 'color-synth-playtest.html'],
  [10, 'routed-gates.html'],
  [11, 'tempo-gates.html'],
  [12, 'color-bridge-playtest.html'],
  [13, 'seesaw-playtest.html'],
  [14, 'ice-slide-playtest.html'],
  [15, 'conveyor-playtest.html'],
  [16, 'sticky-box-playtest.html'],
  [17, 'optics-playtest.html'],
]);
const nativeSecondary = new Map([[1, 100], [2, 50], [5, 20]]);
const embeddedFrame = '.integrated-chapter iframe';
const nativeCell = '.board-panel.reality .board > .cell';
const embeddedCell = '.grid > .cell, .board > .tile, #boards .cell, #boards .tile';
const recordsKey = 'msokoban_records_v1';

async function expectEmbeddedChapter(page, baseURL, chapter, pool) {
  const src = await page.locator(embeddedFrame).getAttribute('src');
  const expected = new URL(embeddedChapters.get(chapter), baseURL);
  const actual = new URL(src, page.url());
  expect(actual.origin + actual.pathname).toBe(expected.origin + expected.pathname);
  expect(actual.searchParams.get('embed')).toBe(`chapter${chapter}`);
  expect(actual.searchParams.get('pool')).toBe(pool);
  expect(actual.searchParams.get('v')).toBeTruthy();
  const frame = page.frameLocator(embeddedFrame);
  await expect(frame.locator(embeddedCell).first()).toBeVisible();
  if (chapter === 12) {
    // This chapter selects its actual dataset by URL, not active tab styling.
    await expect(frame.locator('#level-nav button')).toHaveCount(pool === 'secondary' ? 100 : 38);
  } else {
    await expect(frame.locator(pool === 'secondary' ? '#btnPoolSecondary' : '#btnPoolPrimary')).toHaveClass(/\bactive\b/);
  }
  return frame;
}

for (let chapter = 1; chapter <= 17; chapter += 1) {
  test(`chapter ${chapter} loads its playable levels`, async ({ game, baseURL }) => {
    await game.goto('./');
    const tab = game.getByRole('button', { name: `第 ${chapter} 章`, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-pressed', 'true');
    await expect(game).toHaveURL(new URL(`#chapter-${chapter}`, baseURL).href);

    if (embeddedChapters.has(chapter)) {
      await expectEmbeddedChapter(game, baseURL, chapter, 'primary');
      await game.locator('.integrated-chapter').getByRole('button', { name: '扩展池', exact: true }).click();
      await expect(game).toHaveURL(new URL(`#chapter-${chapter}-secondary`, baseURL).href);
      await expectEmbeddedChapter(game, baseURL, chapter, 'secondary');
      return;
    }

    await expect(game.locator(nativeCell).first()).toBeVisible();
    await expect(game.locator('.chapter-levels button.active')).toHaveText(`${chapter}-1`);
    if (nativeSecondary.has(chapter)) {
      await game.getByRole('button', { name: `扩展池 (${nativeSecondary.get(chapter)})`, exact: true }).click();
      await expect(game).toHaveURL(new URL(`#chapter-${chapter}-secondary`, baseURL).href);
      await expect(game.locator('.chapter-levels button')).toHaveCount(nativeSecondary.get(chapter));
      await expect(game.locator(nativeCell).first()).toBeVisible();
    }
  });
}

test('chapter 12 keeps its playable companion, not the missing mass pool', async ({ game, baseURL }) => {
  await game.goto('./#chapter-12-secondary');
  await expectEmbeddedChapter(game, baseURL, 12, 'secondary');
  const portal = game.locator('.ch12-portal');
  await expect(portal.getByText(/1[,.，]?500|1500|全量题库/)).toHaveCount(0);
  await expect(game.locator('a[href*="chapter12-mass-playtest"]')).toHaveCount(0);
  const companion = portal.getByRole('link');
  const href = await companion.getAttribute('href');
  expect(new URL(href, baseURL).href).toBe(new URL('chapter12-bridge-playtest.html', baseURL).href);
  await companion.click();
  await expect(game).toHaveURL(new URL('chapter12-bridge-playtest.html', baseURL).href);
  await expect(game.locator('.board-grid > .cell').first()).toBeVisible();
});

async function readRawRecords(page) {
  return page.evaluate((key) => localStorage.getItem(key), recordsKey);
}

async function seedRecords(page, raw) {
  await page.addInitScript(({ key, raw }) => {
    if (window.top === window && localStorage.getItem(key) === null) localStorage.setItem(key, raw);
  }, { key: recordsKey, raw });
}

test('a fresh profile starts without fabricated scores', async ({ game }) => {
  await game.goto('./');
  await expect(game.locator(nativeCell).first()).toBeVisible();
  await expect(game.locator('.chapter-levels button.solved-chip')).toHaveCount(0);
  expect(JSON.parse(await readRawRecords(game) ?? '{}')).toEqual({});
});

test('legacy records and their metadata are not rewritten', async ({ game }) => {
  const prior = JSON.stringify({
    '1-2': { solved: true, steps: 9, timeSec: 13, comment: 'old score', chapter: 1 },
    'secondary:existing': { solved: false, comment: 'old note', chapter: 1 },
  });
  await seedRecords(game, prior);
  await game.goto('./');
  await expect(game.locator('.chapter-levels button.solved-chip')).toHaveText('1-2 ✓');
  expect(await readRawRecords(game)).toBe(prior);
  await game.reload();
  await expect(game.locator('.chapter-levels button.solved-chip')).toHaveText('1-2 ✓');
  expect(await readRawRecords(game)).toBe(prior);
});

test('a damaged save leaves the game playable with a save warning', async ({ game }) => {
  const raw = '{not valid json';
  await seedRecords(game, raw);
  await game.goto('./');
  await expect(game.getByText('本次进度不会保存', { exact: false })).toBeVisible();
  await expect(game.locator('.chapter-levels button.solved-chip')).toHaveCount(0);
  const playable = game.locator('.board-panel.reality .pawn');
  await expect(playable).toBeVisible();
  const before = await playable.boundingBox();
  await game.keyboard.press('ArrowRight');
  await expect.poll(() => playable.boundingBox()).not.toEqual(before);
  expect(await readRawRecords(game)).toBe(raw);
});

test('blocked storage leaves a playable game with a save warning', async ({ game }) => {
  await game.addInitScript((key) => {
    for (const method of ['getItem', 'setItem']) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function (name, ...values) {
        if (name === key) throw new DOMException('Storage is blocked for this test', 'SecurityError');
        return original.call(this, name, ...values);
      };
    }
  }, recordsKey);
  await game.goto('./');
  await expect(game.getByText('本次进度不会保存', { exact: false })).toBeVisible();
  await expect(game.locator(nativeCell).first()).toBeVisible();
  await expect(game.locator('.chapter-levels button.solved-chip')).toHaveCount(0);
});

const opticsKeys = { U: 'ArrowUp', D: 'ArrowDown', L: 'ArrowLeft', R: 'ArrowRight' };
const opticsSolution = 'URRULDRRRR'; // opt-01's verified ten-step route.

function opticsState(frame) {
  return frame.locator('body').evaluate(() => window.getOpticsChapterState?.() ?? null);
}

test('optics replay completes without a score; manual play records one', async ({ game, baseURL }) => {
  await game.goto('./#chapter-17');
  const frame = await expectEmbeddedChapter(game, baseURL, 17, 'primary');
  const replay = frame.locator('#btnPlaySolution');
  await replay.click();
  await expect.poll(() => opticsState(frame)).toMatchObject({
    levelId: 'opt-01', steps: 10, solved: true, attemptSource: 'replay', replaying: false,
  });
  await expect(frame.locator('#metricSteps')).toHaveText('10');
  await expect(frame.locator('#bannerWin')).toBeVisible();
  expect(JSON.parse(await readRawRecords(game) ?? '{}')).toEqual({});

  await frame.locator('#btnReset').click();
  await expect.poll(() => opticsState(frame)).toMatchObject({ steps: 0, solved: false, attemptSource: 'manual' });
  await frame.locator('#gridA').click();
  for (const direction of opticsSolution) await game.keyboard.press(opticsKeys[direction]);
  await expect(frame.locator('#bannerWin')).toBeVisible();
  await expect.poll(async () => JSON.parse(await readRawRecords(game) ?? '{}')).toMatchObject({
    'opt-01': { solved: true, steps: 10, chapter: 17 },
  });
});

test('interrupting an optics replay does not turn it into a scored attempt', async ({ game, baseURL }) => {
  await game.goto('./#chapter-17');
  const frame = await expectEmbeddedChapter(game, baseURL, 17, 'primary');
  const replay = frame.locator('#btnPlaySolution');
  await replay.click();
  await expect.poll(() => opticsState(frame)).toMatchObject({ attemptSource: 'replay', replaying: true });
  await expect.poll(async () => (await opticsState(frame))?.steps).toBeGreaterThan(0);
  await replay.click();
  await expect.poll(() => opticsState(frame)).toMatchObject({ attemptSource: 'replay', replaying: false });
  const { steps } = await opticsState(frame);
  expect(steps).toBeLessThan(opticsSolution.length);

  await frame.locator('#gridA').click();
  for (const direction of opticsSolution.slice(steps)) await game.keyboard.press(opticsKeys[direction]);
  await expect(frame.locator('#bannerWin')).toBeVisible();
  // Let the parent process its asynchronous score synchronization before
  // asserting that manually completing a replay does not record a score.
  await game.waitForTimeout(100);
  expect(JSON.parse(await readRawRecords(game) ?? '{}')).toEqual({});
  await frame.locator('#btnNext').click();
  await expect.poll(() => opticsState(frame)).toMatchObject({
    levelId: 'opt-02', steps: 0, solved: false, attemptSource: 'manual', replaying: false,
  });
});

test('the older standalone optics URL still plays the first chapter 17 solution', async ({ game }) => {
  await game.goto('./chapter17-optics.html');
  await expect(game.locator('#gridA > .cell').first()).toBeVisible();
  await game.locator('#btnPlaySolution').click();
  await expect(game.locator('#metricSteps')).toHaveText('10');
  await expect(game.locator('#bannerWin')).toBeVisible();
});
