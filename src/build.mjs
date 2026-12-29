import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('..',import.meta.url));
const read=p=>fs.readFileSync(path.join(root,p));
const load=p=>JSON.parse(read(p));
const chapters=load('src/chapters.json');
const {version}=load('package.json');
const scoreKeys=new Set();
const check=process.argv.includes('--check');
const output=new Map();
function emit(name,contents){
  assert(!output.has(name) && !name.includes('..') && !path.isAbsolute(name));
  output.set(name,Buffer.from(contents));
}
assert.deepEqual(chapters.map(x=>x.chapter),Array.from({length:17},(_,i)=>i+1));
for (const [pool,total] of [['primary',320],['secondary',2870],['candidate',140]]) {
  assert.equal(chapters.reduce((sum,c)=>sum+c[pool+'Count'],0),total);
}
for(const chapter of chapters){
  const n=chapter.chapter;
  for(const pool of ['primary','secondary','candidate']){
    const count=chapter[pool+'Count']; if(!count) continue;
    const name=`${n}-${pool}.json`;
    const rows=load(`src/levels/${name}`);
    assert.equal(rows.length,count,name);
    const ids=rows.map(x=>x.id);
    for(const id of ids){
      const key=pool==='primary'?id:`${pool}:${id}`;
      assert(typeof id==='string' && id.trim() && !scoreKeys.has(key),`Invalid or duplicate key ${key} in ${name}`);
      scoreKeys.add(key);
    }
    emit(`assets/levels/${name}`,JSON.stringify(rows)+'\n');
    if(chapter.file && pool!=='candidate'){
      const pack=load('src/pools/'+name);
      const levels=pack.data.levels??pack.data;
      assert.deepEqual(levels.map(l=>l.id),ids,`Pool IDs or order differ in ${name}`);
      for(const id of Object.keys(pack.routes??{})) assert(ids.includes(id),`Route without level ${id} in ${name}`);
      emit(`assets/pools/${n}-${pool}.js`,'window.__mirrorPool = '+JSON.stringify({...pack,pool})+';\n');
    }
  }
  if(chapter.file){
    // Keep synchronous legacy initialization, but request only one external data script.
    const boot=`<script>\n(function(){\n const pool=new URLSearchParams(location.search).get('pool')==='secondary'?'secondary':'primary';\n document.write('<script src="./assets/pools/${n}-'+pool+'.js"><\\/script>');\n})();\n</script>`;
    const template=read(`src/frames/${n}.html`).toString();
    assert.equal(template.split('<!--POOL_SCRIPT-->').length,2,`Pool marker missing or duplicated for chapter ${n}`);
    const html=template.replace('<!--POOL_SCRIPT-->',()=>boot);
    emit(chapter.file,html);
    if(n===17) emit('chapter17-optics.html',html);
  }
}
for (const pkg of ['react','react-dom']){
  emit(`assets/${pkg}.js`,read(`node_modules/${pkg}/umd/${pkg}.production.min.js`));
  emit(`assets/${pkg}.LICENSE.txt`,read(`node_modules/${pkg}/LICENSE`));
}
for(const name of ['rules.js','board.css','shell.css','game.js','frame.js']) emit('assets/'+name,read('src/'+name));
const html=read('src/index.template.html').toString().replace('/*CATALOG*/',()=>JSON.stringify(chapters).replaceAll('<','\\u003c')).replace('/*VERSION*/',version);
assert(Buffer.byteLength(html)<=150*1024);
emit('index.html',html);
for(const [name,value] of output){
  const target=path.join(root,name);
  if(check)assert(value.equals(read(name)),`Generated file out of sync: ${name}`);
  else {fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,value);}
}
console.log(`${check?'Verified':'Built'} ${output.size} files, ${Buffer.byteLength(html)} byte entry, 17 chapters · 320 main · 2870 extra · 140 candidates · ${scoreKeys.size} unique score keys`);
