import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const chapters = JSON.parse(readFileSync(new URL('../src/chapters.json', import.meta.url)));

// Pin the number of playable demonstrations per pool so a missing route cannot
// silently turn into a skipped check. Chapter 17 has its own optics rule tests.
for (const { chapter, file } of chapters.filter(c => c.chapter < 17)) {
  const primary = chapter === 3 ? 20 : chapter === 1 ? 3 : 1;
  const secondary = chapter === 3 ? 100 : chapter === 9 ? 1 : 0;
  test(`chapter ${chapter}: verify all ${primary + secondary} reference routes`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const counts = { primary: 0, secondary: 0, candidate: 0 };
    for (const pool of Object.keys(counts)) {
      if (!chapters[chapter - 1][pool + 'Count']) continue;
      const framed = Boolean(file && pool !== 'candidate');
      await page.goto(framed ? `./${file}?pool=${pool}` : './#tutorial');
      if (framed) await page.waitForFunction(() => Boolean(window.mirrorChapter && window.__mirrorPool));
      counts[pool] = await page.evaluate(async ({ chapter, pool, framed }) => {
        const response = await fetch(`./assets/levels/${chapter}-${pool}.json`);
        if (!response.ok) throw Error(`Failed to load ${response.url}`);
        const index = await response.json();
        const pack = framed ? window.__mirrorPool : null;
        const levels = framed ? pack.data.levels ?? pack.data : index;
        if (framed && pack.pool !== pool) throw Error(`Wrong pool: ${pack.pool}`);
        if (levels.length !== index.length) throw Error(`Wrong level count in ${pool}`);
        const dirs = { U: 'up', D: 'down', L: 'left', R: 'right' };
        const sides = ['reality', 'mirror', 'echo', 'fourth', 'reserve'];
        let checked = 0;
        for (const [i, level] of levels.entries()) {
          const id = level.id;
          if (id !== index[i].id) throw Error(`Index mismatch at ${pool} ${i}: ${id}`);
          const route = level.solution ?? pack?.routes[id];
          if (route == null) continue;
          if (!route.length || route.length !== index[i].expectedSteps ||
              (level.solutionLength != null && route.length !== level.solutionLength)) {
            throw Error(`${id}: unexpected reference length ${route.length}`);
          }
          let state;
          if (framed) {
            window.mirrorChapter.load(i);
            const start = window.mirrorChapter.snapshot();
            if (start.levelId !== id || start.steps !== 0 || start.solved ||
                JSON.stringify(window.mirrorChapter.solution()) !== JSON.stringify(route)) {
              throw Error(`${id}: chapter did not expose this route at its start`);
            }
          } else {
            state = window.MirrorRules.initialState(level);
          }
          for (const [step, key] of Array.from(route).entries()) {
            const label = `${id}: step ${step + 1} (${key})`;
            if (!Object.hasOwn(dirs, key) && !(framed && chapter === 3 && /^E:[A-Z]+$/.test(key))) {
              throw Error(`${label}: unknown action`);
            }
            let solved;
            if (framed) {
              window.mirrorChapter.action(key);
              const next = window.mirrorChapter.snapshot();
              if (next.levelId !== id || next.steps !== step + 1) throw Error(`${label}: blocked or switched level`);
              solved = next.solved;
            } else {
              const next = window.MirrorRules.move(state, dirs[key], level);
              if (!next.changed) throw Error(`${label}: blocked`);
              state = next.next;
              solved = sides.every(side => !state[side] || window.MirrorRules.isSolved(state[side]));
            }
            if (solved !== (step + 1 === route.length)) throw Error(`${label}: early or missing win`);
          }
          checked++;
        }
        return checked;
      }, { chapter, pool, framed });
    }
    expect(counts).toEqual({ primary, secondary, candidate: 0 });
    expect(errors).toEqual([]);
  });
}
