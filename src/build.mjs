import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import * as acorn from 'acorn';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = path.join(root, 'dist');
const read = (p) => fs.readFileSync(path.join(root, p));
const load = (p) => JSON.parse(read(p));
const chapters = load('src/chapters.json');
const { version } = load('package.json');
const scoreKeys = new Set();
const check = process.argv.includes('--check');
const output = new Map();

function emit(name, contents) {
  assert(!output.has(name) && !name.includes('..') && !path.isAbsolute(name), `Invalid emit: ${name}`);
  output.set(name, Buffer.isBuffer(contents) ? contents : Buffer.from(contents));
}

function buildFrameBootstrap(chapter) {
  return `<script>
(function () {
  var pool = new URLSearchParams(location.search).get('pool') === 'secondary' ? 'secondary' : 'primary';
  var ready = fetch('./assets/pools/${chapter}-' + pool + '.json')
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      window.__mirrorPool = Object.assign({}, data, { pool: pool });
      return new Promise(function (resolve, reject) {
        var engine = document.createElement('script');
        engine.src = './assets/frames/${chapter}.js';
        engine.async = false;
        engine.onload = function () {
          var bridge = document.createElement('script');
          bridge.src = './assets/frame.js';
          bridge.dataset.chapter = '${chapter}';
          bridge.async = false;
          bridge.onload = resolve;
          bridge.onerror = function () { reject(new Error('bridge load failed')); };
          document.body.appendChild(bridge);
        };
        engine.onerror = function () { reject(new Error('engine load failed')); };
        document.body.appendChild(engine);
      });
    });
  ready.catch(function (err) {
    var msg = document.createElement('p');
    msg.setAttribute('role', 'alert');
    msg.style.cssText = 'padding:20px;text-align:center;color:#874327;font-family:system-ui,sans-serif';
    msg.textContent = '题库加载失败：' + (err && err.message ? err.message : err) + '。请刷新重试。';
    document.body.prepend(msg);
  });
  window.__mirrorChapterReady = ready;
})();
</script>`;
}

assert.deepEqual(
  chapters.map((x) => x.chapter),
  Array.from({ length: 17 }, (_, i) => i + 1)
);
for (const [pool, total] of [
  ['primary', 320],
  ['secondary', 2870],
  ['candidate', 140],
]) {
  assert.equal(
    chapters.reduce((sum, c) => sum + c[pool + 'Count'], 0),
    total
  );
}

for (const chapter of chapters) {
  const n = chapter.chapter;
  for (const pool of ['primary', 'secondary', 'candidate']) {
    const count = chapter[pool + 'Count'];
    if (!count) continue;
    const name = `${n}-${pool}.json`;
    const rows = load(`src/levels/${name}`);
    assert.equal(rows.length, count, name);
    const ids = rows.map((x) => x.id);
    for (const id of ids) {
      const key = pool === 'primary' ? id : `${pool}:${id}`;
      assert(typeof id === 'string' && id.trim() && !scoreKeys.has(key), `Invalid or duplicate key ${key} in ${name}`);
      scoreKeys.add(key);
    }
    emit(`assets/levels/${name}`, JSON.stringify(rows) + '\n');
    if (chapter.file && pool !== 'candidate') {
      const pack = load('src/pools/' + name);
      const levels = pack.data.levels ?? pack.data;
      assert.deepEqual(
        levels.map((l) => l.id),
        ids,
        `Pool IDs or order differ in ${name}`
      );
      for (const id of Object.keys(pack.routes ?? {})) {
        assert(ids.includes(id), `Route without level ${id} in ${name}`);
      }
      emit(`assets/pools/${n}-${pool}.json`, JSON.stringify({ ...pack, pool }) + '\n');
    }
  }
  if (chapter.file) {
    const template = read(`src/frames/${n}.html`).toString();
    assert.equal(template.split('<!--POOL_SCRIPT-->').length, 2, `Pool marker missing or duplicated for chapter ${n}`);
    const markerIdx = template.indexOf('<!--POOL_SCRIPT-->');
    const before = template.slice(0, markerIdx);
    const after = template.slice(markerIdx + '<!--POOL_SCRIPT-->'.length);
    const scriptRe = /<script>([\s\S]*?)<\/script>\s*<script src="\.\/assets\/frame\.js" data-chapter="\d+"><\/script>/;
    const match = after.match(scriptRe);
    assert(match, `Unexpected script layout in src/frames/${n}.html`);
    const engineCode = match[1].trim() + '\n';
    // Verify extracted engine script parses cleanly as classic JS.
    acorn.parse(engineCode, { ecmaVersion: 'latest', sourceType: 'script' });
    assert(!/document\.write\s*\(/.test(engineCode), `document.write found in chapter ${n}`);
    emit(`assets/frames/${n}.js`, engineCode);
    const html = before + buildFrameBootstrap(n) + after.replace(scriptRe, '');
    assert(!/document\.write\s*\(/.test(html), `document.write found in built ${chapter.file}`);
    emit(chapter.file, html);
    if (n === 17) emit('chapter17-optics.html', html);
  }
}

for (const pkg of ['react', 'react-dom']) {
  emit(`assets/${pkg}.js`, read(`node_modules/${pkg}/umd/${pkg}.production.min.js`));
  emit(`assets/${pkg}.LICENSE.txt`, read(`node_modules/${pkg}/LICENSE`));
}
for (const name of ['rules.js', 'board.css', 'shell.css', 'game.js', 'frame.js']) {
  emit('assets/' + name, read('src/' + name));
}
// Static root assets & PWA files
for (const file of ['.nojekyll', 'favicon.svg', 'chapter12-bridge-playtest.html']) {
  emit(file, read(file));
}
for (const file of ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'og-cover.png']) {
  emit(file, read(`src/static/${file}`));
}
emit('sw.js', read('src/static/sw.js').toString().replaceAll('/*VERSION*/', version));

const html = read('src/index.template.html')
  .toString()
  .replace('/*CATALOG*/', () => JSON.stringify(chapters).replaceAll('<', '\\u003c'))
  .replace('/*VERSION*/', version);
assert(Buffer.byteLength(html) <= 150 * 1024);
emit('index.html', html);

if (!check) {
  fs.rmSync(outDir, { recursive: true, force: true });
}
for (const [name, value] of output) {
  const target = path.join(outDir, name);
  if (check) {
    assert(fs.existsSync(target), `Missing generated file: dist/${name}`);
    assert(value.equals(fs.readFileSync(target)), `Generated file out of sync: dist/${name}`);
  } else {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, value);
  }
}
console.log(
  `${check ? 'Verified' : 'Built'} ${output.size} files into dist/, ${Buffer.byteLength(html)} byte entry, 17 chapters · 320 main · 2870 extra · 140 candidates · ${scoreKeys.size} unique score keys`
);
