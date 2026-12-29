# 维护与开发指南

## 目录结构

- `src/chapters.json`：17 章清单与题池计数。
- `src/levels/`：各章分池索引与原生关卡数据（1、2、4、5 章）。
- `src/pools/`：独立章节（3、6–17 章）数据与参考路线源 JSON。
- `src/frames/`：独立章节页面模板（构建时自动拆出内联引擎脚本至 `dist/assets/frames/{n}.js`，并改为异步 `fetch` 加载纯 JSON 题库，零 `document.write`）。
- `src/rules.js` / `src/frame.js` / `src/game.js`：原生规则、iframe 桥接与主壳层逻辑。
- `src/static/`：PWA manifest、Service Worker、图标与 Open Graph 封面。
- `scripts/verify-levels.mjs`：元数据审计（全 3,330 关）及原生/Ch 7/Ch 8 精确 BFS 求解校验。
- `legacy/`：归档的历史未引用原型页面（`directional-gates.html`、`diversity-playtest.html`）。
- `dist/`：构建输出目录（不提交到 Git，由 GitHub Actions 部署至 GitHub Pages）。

## 常用命令（Node.js 24）

```sh
npm ci
npm run build         # 生成 dist/（含静态资源、异步题库 JSON、章节页面与 SW）
npm run check:build   # 逐字节比对 dist/ 与构建输出及 3,330 关存档键唯一性
npm run verify:audit  # 校验全 17 章 expectedSteps、ID 对齐与路线长度
npm run verify:levels # 对 Ch 1/2/4/5/7/8 实跑 BFS / 回放并输出 reports/level-verification.{json,md}
npx playwright install chromium
npm test              # 在 / 与 /Mirror-Sokoban/ 双前缀下运行 Playwright 回归
```

如需提高 BFS 预算复测 `CUTOFF` 关卡：

```sh
VERIFY_MAX_STATES=500000 npm run verify:levels
```

## 存档键与兼容性

- `msokoban_records_v1`：战绩与备注（按 `id` 或 `${pool}:${id}` 索引）。
- `msokoban_resume_v1`：续玩位置（`{ version: 1, chapter, pool, levelId }`）。
- 导出/导入格式为 `{ format: 'mirror-sokoban-save', version: 1, exportedAt, records, resume }`；导入前严格校验字段，合并模式保留更优步数与用时。

## GitHub Pages 切换说明

仓库已配备 `.github/workflows/deploy-pages.yml`（构建并上传 `dist/` 至 Pages）。首次切换到 Actions 部署前，请在 GitHub 仓库 **Settings → Pages → Build and deployment → Source** 中将模式从 `Deploy from a branch` 改为 **`GitHub Actions`**。
