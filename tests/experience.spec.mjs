import { expect, test } from '@playwright/test';
import fs from 'node:fs';
const chapters = JSON.parse(fs.readFileSync(new URL('../src/chapters.json', import.meta.url)));
const keys = {U:'ArrowUp',L:'ArrowLeft',D:'ArrowDown',R:'ArrowRight'};
const score = 'msokoban_records_v1', bookmark = 'msokoban_resume_v1';
const data = (name) => JSON.parse(fs.readFileSync(new URL('../src/' + name + '.json', import.meta.url)));
const readStorage = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}'), key);

test('lazy first load, no cross-chapter or extra pool downloads', async ({page}) => {
  const urls = [];
  page.on('request', r => urls.push(new URL(r.url()).pathname));
  await page.goto('./');
  await expect(page.locator('.game-frame .cell').first()).toBeVisible();
  expect(urls.filter(x => x.includes('/levels/') || x.includes('/pools/')).map(x => x.split('/').pop())).toEqual(['1-primary.json']);
  await page.getByRole('button',{name:'第 17 章',exact:true}).click();
  await expect(page.locator('.hud')).toHaveAttribute('data-level','opt-01');
  expect(urls.filter(x => x.includes('/pools/')).map(x => x.split('/').pop())).toEqual(['17-primary.json']);
  await page.getByRole('button',{name:'扩展池',exact:true}).click();
  await expect(page.locator('.hud')).toHaveAttribute('data-level','opt-s001');
  expect(urls.some(x=>x.endsWith('/17-secondary.json'))).toBe(true);
});

test('four playable lessons, preview, hints, skip, and isolated progress', async ({page}) => {
  await page.goto('./#tutorial');
  const board=page.locator('.game-frame');
  await expect(board).toBeVisible();
  await page.getByText('方向预览',{exact:true}).click();
  await page.keyboard.press('ArrowUp');
  await expect(board).toHaveAttribute('data-steps','0');
  await expect(page.locator('.hint')).toContainText('现实');
  await page.getByText('方向预览',{exact:true}).click();
  await page.getByText('下一步提示',{exact:true}).click();
  await expect(page.locator('.hint')).toHaveText('试试 ↑');
  for(const path of ['U','R','RR','RDRU']){
    for(const k of path) await page.keyboard.press(keys[k]);
    await expect(board).toHaveAttribute('data-solved','true');
    await page.locator('#next-lesson').click();
  }
  await expect(board).toHaveAttribute('data-level','1-1');
  expect(await readStorage(page,score)).toEqual({});
  expect(await readStorage(page,bookmark)).toEqual({});
  await page.locator('#learn').click();
  await page.getByText('跳过练习',{exact:true}).click();
  await expect(board).toHaveAttribute('data-level','1-1');
});

test('resume restarts the intended level, explicit deep link wins', async ({page}) => {
  await page.goto('./#chapter-2');
  await page.locator('.chapter-levels button').nth(1).click();
  await expect(page.locator('.game-frame')).toHaveAttribute('data-level','2-2');
  await page.goto('./?reload#chapter-1');
  await expect(page.locator('.game-frame')).toHaveAttribute('data-level','1-1');
  await page.locator('#resume').click();
  await expect(page.locator('.game-frame')).toHaveAttribute('data-level','2-2');
  await expect(page.locator('.game-frame')).toHaveAttribute('data-steps','0');
  await page.goto('./?broken#chapter-17-secondary');
  await page.frameLocator('iframe').locator('#btnNext').click();
  await expect(page.locator('.hud')).toHaveAttribute('data-level','opt-s002');
  await page.goto('./?again'); await page.locator('#resume').click();
  await expect(page.locator('.hud')).toHaveAttribute('data-level','opt-s002');
  await page.evaluate(key=>localStorage.setItem(key,JSON.stringify({version:1,chapter:1,pool:'primary',levelId:'gone'})),bookmark);
  await page.reload();await page.locator('#resume').click();
  await expect(page.locator('.game-frame')).toHaveAttribute('data-level','1-1');
  await expect(page.locator('#resume')).toBeHidden();
});

test('standalone deep links select the requested level of every chapter pool', async ({page})=>{
  for(const {chapter,file} of chapters.filter(chapter=>chapter.file)){
    for(const pool of ['primary','secondary']){
      const id=data(`levels/${chapter}-${pool}`)[1].id;
      await page.goto(`./${file}?pool=${pool}#${id}`);
      await page.waitForFunction(() => Boolean(window.mirrorChapter && window.__mirrorPool));
      expect(await page.evaluate(()=>window.mirrorChapter.snapshot()),`${file} ${pool}`).toMatchObject({
        pool,levelId:id,levelIndex:1,steps:0,attemptSource:'manual',replaying:false,
      });
    }
  }
});

test('changing the level link during a replay starts a clean manual attempt',async({page})=>{
  await page.goto('./mirror-gates.html#CG-01');
  await page.waitForFunction(() => Boolean(window.mirrorChapter));
  const result=await page.evaluate(async()=>{
    const api=window.mirrorChapter;
    api.action('play');
    const before=api.snapshot();
    const changed=new Promise(resolve=>window.addEventListener('hashchange',resolve,{once:true}));
    location.hash='CG-02';
    await changed;
    return [before,api.snapshot()];
  });
  expect(result[0]).toMatchObject({levelId:'CG-01',replaying:true});
  expect(result[1]).toMatchObject({levelId:'CG-02',steps:0,replaying:false,attemptSource:'manual'});
});

test('recovery from missing resources and rapidly changing chapters', async({page})=>{
  await page.route('**/assets/levels/7-primary.json',r=>r.fulfill({status:404,body:''}),{times:1});
  await page.goto('./#chapter-7');
  await expect(page.getByRole('link',{name:/独立章节/})).toBeVisible();
  await page.getByRole('button',{name:'重试'}).click();
  await expect(page.locator('.hud')).toHaveAttribute('data-level','CG-01');
  await page.evaluate(()=>{for(const n of [3,15,17,8,2])document.querySelector(`button[data-id="${n}"]`).click()});
  await expect(page.locator('.game-frame')).toHaveAttribute('data-level','2-1');
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('readable but unwritable storage never destroys the previous record', async ({page})=>{
  await page.addInitScript(key=>{
    localStorage.setItem(key,JSON.stringify({'2-2':{comment:'saved note'}}));
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException('Full','QuotaExceededError');return write.call(this,k,v)};
  },score);
  await page.goto('./#chapter-1');
  await expect(page.locator('.game-frame')).toBeVisible();
  for(const k of 'RRRDD') await page.keyboard.press(keys[k]);
  await expect(page.locator('.game-frame')).toHaveAttribute('data-solved','true');
  await expect(page.locator('#save-warning')).toBeVisible();
  expect(await readStorage(page,score)).toEqual({'2-2':{comment:'saved note'}});
});

test.describe('touch layout and keyboard parity',()=>{
  test.use({viewport:{width:390,height:844},hasTouch:true});
  for(const {chapter:n,file} of chapters){
    test(`chapter ${n}: move, undo, restart and replay`,async({page})=>{
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(()=>{
        const schedule=window.setInterval.bind(window);
        window.setInterval=(fn,delay,...rest)=>schedule(fn,delay===280?12:delay,...rest);
      });
      const meta=data(`levels/${n}-primary`);
      const pack=file?data(`pools/${n}-primary`):null;
      const rows=file?(pack.data.levels??pack.data):meta;
      const i=rows.findIndex(row=>{
        const path=row.solution??pack?.routes[row.id];
        if(n===3 && Array.isArray(path))return path.length>0 && path.every(k=>/^(?:[UDLR]|E:[A-Z]+)$/.test(k));
        return typeof path==='string' && /^[UDLR]+$/.test(path);
      });
      expect(i,`chapter ${n} missing a checked demonstration`).toBeGreaterThanOrEqual(0);
      const path=rows[i].solution??pack.routes[rows[i].id];
      await page.goto(`./#chapter-${n}`);
      const state=page.locator(file?'.hud':'.game-frame');
      await expect(state).toHaveAttribute('data-level',meta[0].id);
      if(i>0){
        if(file)await page.frameLocator('iframe').locator('body').evaluate((_,index)=>window.mirrorChapter.load(index),i);
        else await page.locator('.chapter-levels button').nth(i).click();
        await expect(state).toHaveAttribute('data-level',meta[i].id);
      }
      const pad=page.locator('.native-tools');
      await pad.locator(`[data-direction="${path[0]}"]`).tap();
      await expect(state).toHaveAttribute('data-steps','1',{timeout:1200});
      await pad.getByText('撤销',{exact:true}).tap();
      await expect(state).toHaveAttribute('data-steps','0',{timeout:1200});
      await page.keyboard.press(keys[path[0]]);
      await expect(state).toHaveAttribute('data-steps','1',{timeout:1200});
      await page.keyboard.press('r');
      await expect(state).toHaveAttribute('data-steps','0',{timeout:1200});
      await pad.getByRole('button',{name:/演示/}).tap({timeout:1500});
      await expect(state).toHaveAttribute('data-solved','true',{timeout:3500});
      await expect(state).toHaveAttribute('data-source','replay');
      expect(await readStorage(page,score)).toEqual({});
      await pad.getByText('重开',{exact:true}).tap();
      await expect(state).toHaveAttribute('data-source','manual');
      expect(errors).toEqual([]);
    });
  }
});
