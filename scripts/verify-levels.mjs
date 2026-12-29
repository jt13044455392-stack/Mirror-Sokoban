import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const load = (p) => JSON.parse(read(p));
const checkAuditOnly = process.argv.includes('--check-audit');
const maxStates = Number(process.env.VERIFY_MAX_STATES || 100000);
const nativeMaxStates = Number(process.env.VERIFY_NATIVE_MAX_STATES || 15000);
const onlyChapters = process.env.VERIFY_CHAPTERS
  ? new Set(process.env.VERIFY_CHAPTERS.split(',').map((s) => Number(s.trim())))
  : null;

const chapters = load('src/chapters.json');

function extractRuleBlock(chapter) {
  const html = read(`src/frames/${chapter}.html`);
  const scriptMatch = html.match(/<script[^>]*>([\s\S]*?)<\/script>/);
  if (!scriptMatch) throw new Error(`Missing inline script in src/frames/${chapter}.html`);
  const marker = chapter === 7 ? 'class GateGame' : 'class SealedGateGame';
  const idx = scriptMatch[1].indexOf(marker);
  if (idx < 0) throw new Error(`Missing ${marker} in chapter ${chapter}`);
  return scriptMatch[1].slice(0, idx);
}

function loadNativeRules() {
  const sandbox = {
    window: {},
    React: { createElement: () => null, Fragment: Symbol('Fragment') },
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(read('src/rules.js'), sandbox, { filename: 'src/rules.js' });
  return sandbox.window.MirrorRules;
}

function loadFrameSolver(chapter) {
  const code = extractRuleBlock(chapter);
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext(`${code}\nthis.__api = { compile, step, solve, solved };`, sandbox, {
    filename: `src/frames/${chapter}.html`,
  });
  return sandbox.__api;
}

function nativeStateKey(state) {
  const sides = ['reality', 'mirror', 'echo', 'fourth', 'reserve'];
  const boardParts = [];
  for (const s of sides) {
    const b = state[s];
    if (!b) continue;
    const boxes = b.boxes
      .map((p) => `${p.x},${p.y}`)
      .sort()
      .join(';');
    boardParts.push(`${s}:${b.player.x},${b.player.y}|${boxes}`);
  }
  const lenses = state.lenses
    ? Object.keys(state.lenses)
        .sort()
        .map((k) => `${k}=${state.lenses[k] ? 1 : 0}`)
        .join(',')
    : '';
  return `${boardParts.join('#')}@${state.mapping ?? ''}|${state.echoMapping ?? ''}|${state.fourthMapping ?? ''}|${state.reserveMapping ?? ''}|${state.rail ?? ''}|${state.network ?? ''}|${state.mirrorSteps ?? 1}|${lenses}`;
}

function isNativeSolved(rules, state) {
  return ['reality', 'mirror', 'echo', 'fourth', 'reserve'].every(
    (side) => !state[side] || rules.isSolved(state[side])
  );
}

function solveNativeBfs(rules, level, limit) {
  const dirs = [
    ['U', 'up'],
    ['D', 'down'],
    ['L', 'left'],
    ['R', 'right'],
  ];
  const start = rules.initialState(level);
  if (isNativeSolved(rules, start)) {
    return { status: 'EXACT_OPTIMAL', steps: 0, states: 1, solution: '' };
  }
  const seen = new Set([nativeStateKey(start)]);
  const queue = [start];
  const parent = [-1];
  const moveAt = [''];
  let head = 0;

  while (head < queue.length) {
    const state = queue[head];
    head++;
    for (const [key, dir] of dirs) {
      const res = rules.move(state, dir, level);
      if (!res.changed) continue;
      if (isNativeSolved(rules, res.next)) {
        const pathMoves = [key];
        let cur = head - 1;
        while (cur > 0) {
          pathMoves.push(moveAt[cur]);
          cur = parent[cur];
        }
        pathMoves.reverse();
        return {
          status: 'EXACT_OPTIMAL',
          steps: pathMoves.length,
          states: queue.length + 1,
          solution: pathMoves.join(''),
        };
      }
      const k = nativeStateKey(res.next);
      if (seen.has(k)) continue;
      if (queue.length >= limit) {
        return { status: 'CUTOFF', steps: null, states: queue.length, solution: null };
      }
      seen.add(k);
      queue.push(res.next);
      parent.push(head - 1);
      moveAt.push(key);
    }
  }
  return { status: 'UNSOLVABLE', steps: null, states: queue.length, solution: null };
}

function replayNative(rules, level, route) {
  const map = { U: 'up', D: 'down', L: 'left', R: 'right' };
  let state = rules.initialState(level);
  for (const ch of route) {
    const dir = map[ch];
    if (!dir) return { ok: false, reason: `unknown move ${ch}` };
    const res = rules.move(state, dir, level);
    if (!res.changed) return { ok: false, reason: `blocked at ${ch}` };
    state = res.next;
  }
  return { ok: isNativeSolved(rules, state), reason: isNativeSolved(rules, state) ? '' : 'not solved' };
}

function auditStatusOf(row) {
  if (row.verificationStatus) return row.verificationStatus;
  const a = row.audit;
  if (!a) return 'NONE';
  if (typeof a.search?.status === 'string') return a.search.status;
  if (typeof a.status === 'string') return a.status;
  if (a.replay?.solved === true) return 'REPLAY_CONFIRMED';
  return 'OTHER';
}

function runAuditCheck() {
  const issues = [];
  const summary = [];
  let totalLevels = 0;
  let storedRoutes = 0;

  for (const c of chapters) {
    const n = c.chapter;
    for (const pool of ['primary', 'secondary', 'candidate']) {
      const count = c[`${pool}Count`];
      if (!count) continue;
      const idx = load(`src/levels/${n}-${pool}.json`);
      if (idx.length !== count) {
        issues.push(`Ch${n} ${pool}: index count ${idx.length} != manifest ${count}`);
      }
      const framed = Boolean(c.file && pool !== 'candidate');
      const pack = framed ? load(`src/pools/${n}-${pool}.json`) : null;
      const rows = pack ? (pack.data.levels ?? pack.data) : idx;
      const routes = pack?.routes ?? {};
      const statusCounts = {};
      let missingExpected = 0;
      let poolRoutes = 0;

      for (let i = 0; i < idx.length; i++) {
        totalLevels++;
        const meta = idx[i];
        const row = rows[i];
        if (!Number.isInteger(meta.expectedSteps) || meta.expectedSteps <= 0) {
          missingExpected++;
          issues.push(`Ch${n} ${pool} ${meta.id}: missing positive expectedSteps`);
        }
        if (row.id !== meta.id) {
          issues.push(`Ch${n} ${pool} [${i}]: id mismatch ${row.id} vs ${meta.id}`);
        }
        const route = row.solution ?? routes[row.id];
        if (route) {
          poolRoutes++;
          storedRoutes++;
          if (route.length !== meta.expectedSteps) {
            issues.push(
              `Ch${n} ${pool} ${meta.id}: route len ${route.length} != expectedSteps ${meta.expectedSteps}`
            );
          }
          if (row.solutionLength != null && route.length !== row.solutionLength) {
            issues.push(
              `Ch${n} ${pool} ${meta.id}: route len ${route.length} != solutionLength ${row.solutionLength}`
            );
          }
        }
        const st = auditStatusOf(row);
        statusCounts[st] = (statusCounts[st] ?? 0) + 1;
      }
      summary.push({ chapter: n, pool, count, missingExpected, storedRoutes: poolRoutes, statusCounts });
    }
  }
  return { totalLevels, storedRoutes, issues, summary };
}

const audit = runAuditCheck();
if (audit.issues.length) {
  console.error('Audit issues found:');
  for (const issue of audit.issues) console.error('  -', issue);
  process.exit(1);
}
console.log(
  `Audit check passed: ${audit.totalLevels} levels, ${audit.storedRoutes} stored routes, 0 metadata issues.`
);

if (checkAuditOnly) {
  process.exit(0);
}

// Run live BFS verification for native chapters (1, 2, 4, 5) and un-audited framed chapters (7, 8).
const nativeRules = loadNativeRules();
const ch7Solver = loadFrameSolver(7);
const ch8Solver = loadFrameSolver(8);

const results = [];
const counts = {
  EXACT_OPTIMAL: 0,
  REPLAY_OK: 0,
  CUTOFF: 0,
  UNSOLVABLE: 0,
  STEP_MISMATCH: 0,
  ERROR: 0,
};

const targets = [
  { ch: 1, pool: 'primary', type: 'native' },
  { ch: 1, pool: 'secondary', type: 'native' },
  { ch: 1, pool: 'candidate', type: 'native' },
  { ch: 2, pool: 'primary', type: 'native' },
  { ch: 2, pool: 'secondary', type: 'native' },
  { ch: 2, pool: 'candidate', type: 'native' },
  { ch: 4, pool: 'primary', type: 'native' },
  { ch: 5, pool: 'primary', type: 'native' },
  { ch: 5, pool: 'secondary', type: 'native' },
  { ch: 7, pool: 'primary', type: 'frame7' },
  { ch: 7, pool: 'secondary', type: 'frame7' },
  { ch: 8, pool: 'primary', type: 'frame8' },
  { ch: 8, pool: 'secondary', type: 'frame8' },
];

for (const { ch, pool, type } of targets) {
  if (onlyChapters && !onlyChapters.has(ch)) continue;
  const idx = load(`src/levels/${ch}-${pool}.json`);
  const pack = type === 'native' ? null : load(`src/pools/${ch}-${pool}.json`);
  const rows = pack ? pack.data : idx;
  const routes = pack?.routes ?? {};
  const t0 = Date.now();
  const bucket = { exact: 0, replayOk: 0, cutoff: 0, unsolvable: 0, mismatch: 0, errors: 0 };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const expected = idx[i].expectedSteps;
    const stored = row.solution ?? routes[row.id];
    let entry;

    try {
      if (type === 'native') {
        if (stored) {
          const rep = replayNative(nativeRules, row, stored);
          if (rep.ok) {
            counts.REPLAY_OK++;
            bucket.replayOk++;
            entry = { chapter: ch, pool, id: row.id, expectedSteps: expected, status: 'REPLAY_OK', solvedSteps: stored.length };
          } else {
            counts.ERROR++;
            bucket.errors++;
            entry = { chapter: ch, pool, id: row.id, expectedSteps: expected, status: 'REPLAY_FAILED', reason: rep.reason };
          }
        } else {
          const solved = solveNativeBfs(nativeRules, row, nativeMaxStates);
          if (solved.status === 'EXACT_OPTIMAL') {
            counts.EXACT_OPTIMAL++;
            bucket.exact++;
            if (solved.steps !== expected) {
              counts.STEP_MISMATCH++;
              bucket.mismatch++;
            }
          } else if (solved.status === 'CUTOFF') {
            counts.CUTOFF++;
            bucket.cutoff++;
          } else {
            counts.UNSOLVABLE++;
            bucket.unsolvable++;
          }
          entry = {
            chapter: ch,
            pool,
            id: row.id,
            expectedSteps: expected,
            status: solved.status,
            solvedSteps: solved.steps,
            exploredStates: solved.states,
          };
        }
      } else {
        const solver = type === 'frame7' ? ch7Solver : ch8Solver;
        const compiled = solver.compile(row);
        const solved = solver.solve(compiled, { maxStates });
        const status = solved.status === 'SOLVED' ? 'EXACT_OPTIMAL' : solved.status;
        const steps = typeof solved.solution === 'string' ? solved.solution.length : Array.isArray(solved.solution) ? solved.solution.length : null;
        if (status === 'EXACT_OPTIMAL') {
          counts.EXACT_OPTIMAL++;
          bucket.exact++;
          if (steps !== expected) {
            counts.STEP_MISMATCH++;
            bucket.mismatch++;
          }
        } else if (status === 'CUTOFF') {
          counts.CUTOFF++;
          bucket.cutoff++;
        } else {
          counts.UNSOLVABLE++;
          bucket.unsolvable++;
        }
        entry = {
          chapter: ch,
          pool,
          id: row.id,
          expectedSteps: expected,
          status,
          solvedSteps: steps,
          exploredStates: solved.states,
        };
      }
    } catch (error) {
      counts.ERROR++;
      bucket.errors++;
      entry = { chapter: ch, pool, id: row.id, expectedSteps: expected, status: 'ERROR', reason: error.message };
    }
    results.push(entry);
  }
  console.log(
    `Ch${String(ch).padStart(2, '0')} ${pool.padEnd(9)} (${rows.length}): exact=${bucket.exact} replay=${bucket.replayOk} cutoff=${bucket.cutoff} unsolvable=${bucket.unsolvable} mismatch=${bucket.mismatch} err=${bucket.errors} [${Date.now() - t0}ms]`
  );
}

const reportsDir = path.join(root, 'reports');
fs.mkdirSync(reportsDir, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  maxStates,
  nativeMaxStates,
  audit,
  liveVerification: {
    counts,
    totalChecked: results.length,
    anomalies: results.filter(
      (r) =>
        r.status === 'UNSOLVABLE' ||
        r.status === 'ERROR' ||
        r.status === 'REPLAY_FAILED' ||
        (r.status === 'EXACT_OPTIMAL' && r.solvedSteps !== r.expectedSteps)
    ),
    cutoffs: results.filter((r) => r.status === 'CUTOFF'),
    results,
  },
};
fs.writeFileSync(path.join(reportsDir, 'level-verification.json'), JSON.stringify(report, null, 2) + '\n');

const mdLines = [
  '# Mirror-Sokoban 关卡校验报告',
  '',
  `- 生成时间：${report.generatedAt}`,
  `- 单关 BFS 预算上限：原生章节 \`${nativeMaxStates.toLocaleString()}\` 状态，Ch 7/8 \`${maxStates.toLocaleString()}\` 状态`,
  `- 全量元数据审计：${audit.totalLevels} 关，${audit.storedRoutes} 条内嵌路线，0 项元数据冲突`,
  '',
  '## 实跑 BFS / 回放汇总（Ch 1、2、4、5、7、8）',
  '',
  '| 指标 | 数量 |',
  '| --- | ---: |',
  `| 已实跑校验关卡数 | ${results.length} |`,
  `| EXACT_OPTIMAL（BFS 找到最短解） | ${counts.EXACT_OPTIMAL} |`,
  `| REPLAY_OK（已存储路线回放通过） | ${counts.REPLAY_OK} |`,
  `| CUTOFF（超过状态预算，需更高预算复测） | ${counts.CUTOFF} |`,
  `| UNSOLVABLE（完整搜索无解，高危） | ${counts.UNSOLVABLE} |`,
  `| STEP_MISMATCH（BFS 最短步数 != expectedSteps） | ${counts.STEP_MISMATCH} |`,
  `| ERROR（规则执行/回放报错） | ${counts.ERROR} |`,
  '',
  '## 章节元数据审计总览（全 17 章）',
  '',
  '| 章节 | 题池 | 关卡数 | 缺失 expectedSteps | 内嵌路线 | audit/verification 状态分布 |',
  '| --- | --- | ---: | ---: | ---: | --- |',
  ...audit.summary.map(
    (s) =>
      `| Ch ${s.chapter} | ${s.pool} | ${s.count} | ${s.missingExpected} | ${s.storedRoutes} | ${Object.entries(s.statusCounts)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ')} |`
  ),
  '',
];

if (report.liveVerification.anomalies.length) {
  mdLines.push('## 需人工核查的异常关卡（未自动删除）', '');
  mdLines.push('| 章节 | 题池 | ID | 状态 | expectedSteps | solvedSteps | 详情 |');
  mdLines.push('| --- | --- | --- | --- | ---: | ---: | --- |');
  for (const a of report.liveVerification.anomalies) {
    mdLines.push(
      `| Ch ${a.chapter} | ${a.pool} | \`${a.id}\` | ${a.status} | ${a.expectedSteps ?? '-'} | ${a.solvedSteps ?? '-'} | ${a.reason ?? ''} |`
    );
  }
  mdLines.push('');
}

if (report.liveVerification.cutoffs.length) {
  mdLines.push(`## 超出 BFS 状态预算的关卡（共 ${report.liveVerification.cutoffs.length} 关，原生上限 ${nativeMaxStates.toLocaleString()}，Ch 7/8 上限 ${maxStates.toLocaleString()}）`, '');
  const preview = report.liveVerification.cutoffs.slice(0, 60);
  mdLines.push(preview.map((c) => `- Ch ${c.chapter} ${c.pool} \`${c.id}\` (expected=${c.expectedSteps}, explored=${c.exploredStates})`).join('\n'));
  if (report.liveVerification.cutoffs.length > preview.length) {
    mdLines.push(`- ……其余 ${report.liveVerification.cutoffs.length - preview.length} 关见 \`level-verification.json\``);
  }
  mdLines.push('');
}

fs.writeFileSync(path.join(reportsDir, 'level-verification.md'), mdLines.join('\n'));
console.log('Wrote reports/level-verification.json and reports/level-verification.md');
console.log('Summary:', counts);
