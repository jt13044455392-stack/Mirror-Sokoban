import { expect, test } from '@playwright/test';

for (const [pool, count] of [['primary', 10], ['secondary', 200]]) {
  test(`optics: validate all ${count} ${pool} routes against the loaded rules`, async ({ page }) => {
    await page.goto(`./optics-playtest.html?pool=${pool}`);
    await page.waitForFunction(() => Boolean(window.mirrorChapter && window.__mirrorPool));
    const result = await page.evaluate(() => {
      const { data, routes, pool } = window.__mirrorPool;
      const invalid = [];
      for (const row of data.levels) {
        const route = routes[row.id];
        if (!route || !/^[UDLR]+$/.test(route) || route.length !== row.solutionLength) {
          invalid.push([row.id, 'missing route or length mismatch']);
          continue;
        }
        const rules = compile(row);
        let position = initialState(rules);
        for (const move of route) {
          const result = step(rules, position, move);
          if (!result.changed) { invalid.push([row.id, 'blocked move']); break; }
          position = result.state;
        }
        if (!isWon(rules, position)) invalid.push([row.id, 'not solved']);
      }
      return { pool, count: data.levels.length, invalid };
    });
    expect(result).toEqual({ pool, count, invalid: [] });
  });
}
