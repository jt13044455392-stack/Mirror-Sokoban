import { expect, test } from '@playwright/test';

const keys = { U: 'ArrowUp', L: 'ArrowLeft', D: 'ArrowDown', R: 'ArrowRight' };

test('shows reference par steps and optimal badge after solving', async ({ page }) => {
  await page.goto('./#chapter-1');
  await expect(page.locator('.best-result')).toContainText('参考 5 步');
  for (const k of 'RRRDD') await page.keyboard.press(keys[k]);
  await expect(page.locator('.game-frame')).toHaveAttribute('data-solved', 'true');
  await expect(page.locator('.best-result')).toContainText('5 / 5 步');
  await expect(page.locator('.par-badge.optimal')).toHaveText('★ 最优');
});

test('supports single-level deep links across native and framed pools', async ({ page }) => {
  await page.goto('./#chapter-7/CG-05');
  await expect(page.locator('.hud')).toHaveAttribute('data-level', 'CG-05');
  await page.goto('./#chapter-17-secondary/opt-s012');
  await expect(page.locator('.hud')).toHaveAttribute('data-level', 'opt-s012');
});

test('exports and imports save codes, rejects corrupt input safely', async ({ page }) => {
  await page.goto('./#chapter-1');
  for (const k of 'RRRDD') await page.keyboard.press(keys[k]);
  await expect(page.locator('.game-frame')).toHaveAttribute('data-solved', 'true');

  await page.locator('#save-menu').click();
  const dialog = page.locator('#save-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '复制存档码' }).click();
  const code = await dialog.locator('textarea').inputValue();
  expect(code.startsWith('MSAVE1:')).toBe(true);

  // Reject corrupt input without clearing current records.
  await dialog.locator('textarea').fill('{broken');
  await dialog.getByRole('button', { name: '从文本框导入' }).click();
  await expect(dialog.locator('.save-status')).toContainText('导入失败');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('msokoban_records_v1')).hasOwnProperty('1-1'))).toBe(true);

  // Clear localStorage and restore via save code.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.best-result')).toContainText('暂无成绩');
  await page.locator('#save-menu').click();
  await dialog.locator('textarea').fill(code);
  await dialog.getByRole('button', { name: '从文本框导入' }).click();
  await expect(dialog.locator('.save-status')).toContainText('导入成功');
  await expect(page.locator('.best-result')).toContainText('5 / 5 步');
});

test('registers service worker and serves manifest/OG assets cleanly', async ({ page }) => {
  const errors = [];
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
  });
  await page.goto('./');
  const manifestRes = await page.request.get('./manifest.webmanifest');
  expect(manifestRes.ok()).toBe(true);
  const ogRes = await page.request.get('./og-cover.png');
  expect(ogRes.ok()).toBe(true);
  await expect.poll(async () =>
    page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return 'unsupported';
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active);
    })
  ).toBe(true);
  expect(errors).toEqual([]);
});

test('mobile touch swipe moves pawn on native board', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  try {
    await page.goto('./#chapter-1');
    const board = page.locator('.native-chapter .boards');
    await expect(board).toBeVisible();
    const box = await board.boundingBox();
    await board.evaluate((el, b) => {
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: cx, clientY: cy, bubbles: true }));
      el.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', clientX: cx + 60, clientY: cy, bubbles: true }));
    }, box);
    await expect(page.locator('.game-frame')).toHaveAttribute('data-steps', '1');
  } finally {
    await ctx.close();
  }
});
