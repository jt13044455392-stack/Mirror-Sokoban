import { expect, test } from '@playwright/test';

const score = 'msokoban_records_v1', resume = 'msokoban_resume_v1';
const read = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? '{}'), key);
const frame = page => page.frameLocator('iframe');
const level = (page, id) => expect(page.locator('.hud')).toHaveAttribute('data-level', id);
const steps = (page, count) => expect(page.locator('.hud')).toHaveAttribute('data-steps', String(count));
async function play(page, route) {
  for (const dir of route) await page.keyboard.press(({U:'ArrowUp', D:'ArrowDown', L:'ArrowLeft', R:'ArrowRight', E:'e'})[dir]);
}

test('standalone bridge switches actual pools in both directions', async ({page}) => {
  await page.goto('./color-bridge-playtest.html');
  for (const [name, pool, id, count] of [['扩展池', 'secondary', '12-b01', 100], ['正式关卡', 'primary', 'cb-01', 38]]) {
    await page.locator('#pool-nav button').filter({hasText:name}).click();
    await expect(page.locator('#level-nav button')).toHaveCount(count, {timeout:2000});
    expect(new URL(page.url()).searchParams.get('pool')).toBe(pool);
    expect(await page.evaluate(() => window.mirrorChapter.snapshot())).toMatchObject({pool, levelId:id, steps:0});
  }
});

test('embedded bridge has one pool picker, persists returning to first level', async ({page}) => {
  await page.goto('./#chapter-12');
  await level(page, 'cb-01');
  await expect(frame(page).locator('#pool-nav')).toBeHidden();
  await page.getByRole('button', {name:'扩展池', exact:true}).click();
  await level(page, '12-b01');
  const nav = frame(page).locator('#level-nav button');
  await nav.nth(1).click();
  await level(page, '12-b02');
  await nav.first().click();
  await level(page, '12-b01');
  expect(await read(page, resume)).toMatchObject({chapter:12, pool:'secondary', levelId:'12-b01'});
});

test('selection by dropdown syncs immediately and cancels an active replay', async ({page}) => {
  await page.goto('./#chapter-7');
  await level(page, 'CG-01');
  const group = frame(page).locator('#level-range');
  await page.locator('.native-tools').getByRole('button', {name:/演示/}).click();
  await expect(page.locator('.hud')).toHaveAttribute('data-source','replay');
  await group.selectOption('10');
  await level(page, 'CG-11');
  await steps(page,0);
  expect(await frame(page).locator('body').evaluate(() => window.mirrorChapter.snapshot())).toMatchObject({replaying:false, attemptSource:'manual'});
  await group.selectOption('0');
  await level(page, 'CG-01');
  expect(await read(page,resume)).toMatchObject({levelId:'CG-01'});
  expect(await read(page,score)).toEqual({});
});

test('lift controls and shortcuts update the host exactly once', async ({page}) => {
  await page.goto('./#chapter-3');
  await level(page, 'lb-01');
  await play(page, 'RRDLL');
  await steps(page,5);
  await play(page, 'E');
  await steps(page,6);
  await page.keyboard.press('z');
  await steps(page,5);
  await frame(page).locator('#lifts button:enabled').first().click();
  await steps(page,6);
  await play(page, 'RR');
  await expect(page.locator('.hud')).toHaveAttribute('data-solved','true');
  expect((await read(page,score))['lb-01']).toMatchObject({steps:8,undos:1});
});

test('child controls and host share successful undo and restart counts', async ({page}) => {
  await page.goto('./#chapter-7');
  await level(page,'CG-01');
  await page.keyboard.press('z');
  await play(page,'R');
  await frame(page).locator('#restart').click();
  await steps(page,0);
  await play(page, 'RR');
  await frame(page).locator('#undo').click();
  await steps(page,1);
  await play(page,'RRR');
  await expect(page.locator('.hud')).toHaveAttribute('data-solved','true');
  expect((await read(page,score))['CG-01']).toMatchObject({solved:true,steps:4,resets:1,undos:1});
  await expect(page.locator('.pool-progress')).toContainText('1 / 50');
  await expect(page.locator('.best-result')).toContainText(/4 步.*\d+:\d\d/);
});

test('notes keep previous fields and cannot move the player while typing', async ({page}) => {
  await page.addInitScript(k => {
    if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({'1-1':{comment:'原备注',curation:'hard',solved:true,steps:5,timeSec:63}}));
  },score);
  await page.goto('./');
  await expect(page.locator('.best-result')).toContainText(/5 步.*01:03/);
  await page.locator('.level-notes summary').click();
  const note = page.getByRole('textbox',{name:'本关备注'});
  await expect(note).toHaveValue('原备注');
  await note.pressSequentially('wasdzr');
  await expect(page.locator('.game-frame')).toHaveAttribute('data-steps','0');
  await note.fill('借墙时再向右');
  await page.locator('.chapter-levels button').nth(1).click();
  await expect(note).toHaveValue('');
  await page.locator('.chapter-levels button').first().click();
  await expect(note).toHaveValue('借墙时再向右');
  expect((await read(page,score))['1-1']).toMatchObject({curation:'hard',steps:5,timeSec:63,comment:'借墙时再向右'});
  await page.reload();
  await page.locator('.level-notes summary').click();
  await expect(note).toHaveValue('借墙时再向右');
});

for (const broken of [score,resume]) {
  test(`${broken} failure leaves the other storage usable`,async({page})=>{
    await page.addInitScript(k=>localStorage.setItem(k,'{bad'),broken);
    await page.goto('./');
    await expect(page.locator('.game-frame')).toBeVisible();
    await play(page,'RRRDD');
    await expect(page.locator('.game-frame')).toHaveAttribute('data-solved','true');
    await expect(page.locator('#save-warning')).toBeVisible();
    expect(await page.evaluate(k=>localStorage.getItem(k),broken)).toBe('{bad');
    if (broken===score) expect(await read(page,resume)).toMatchObject({levelId:'1-1'});
    else expect((await read(page,score))['1-1']).toMatchObject({steps:5,solved:true});
  });
}

test('mismatched pool IDs fail safely and retry from the correct index', async({page})=>{
  await page.route('**/assets/levels/7-primary.json',async route=>{
    const response=await route.fetch(), rows=await response.json();
    [rows[3],rows[4]]=[rows[4],rows[3]];
    await route.fulfill({response,json:rows});
  },{times:1});
  await page.goto('./#chapter-7');
  await expect(page.locator('.notice')).toContainText('不一致');
  expect(await read(page,score)).toEqual({});
  await page.getByRole('button',{name:'重试'}).click();
  await level(page, 'CG-01');
});

test('a partial gate demonstration never counts as a manual clear or changes the bookmark', async ({page}) => {
  await page.clock.install();
  await page.goto('./#chapter-1');
  await page.locator('.chapter-levels button').nth(1).click();
  await page.goto('./?deep#chapter-7');
  await level(page,'CG-01');
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+1000)));
  await page.locator('.native-tools').getByText('参考演示').click();
  await page.clock.runFor(310);
  await steps(page,1);
  await page.locator('.native-tools').getByText('停止演示').click();
  await page.clock.runFor(1200);
  await steps(page,1);
  await play(page,'RRR');
  await expect(page.locator('.hud')).toHaveAttribute('data-solved','true');
  await expect(page.locator('.hud')).toHaveAttribute('data-source','replay');
  expect(await read(page,score)).toEqual({});
  expect(await read(page,resume)).toMatchObject({levelId:'1-2'});
  await expect(frame(page).locator('#level-nav button').first()).not.toContainText('✓');
  await page.keyboard.press('r');
  await play(page,'RRRR');
  expect((await read(page,score))['CG-01']).toMatchObject({solved:true,steps:4,resets:0,undos:0});
});

test('missing demonstrations never run a legacy timer and bracket navigation stays synchronized',async({page})=>{
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto('./#chapter-9');
  await level(page,'va-01');
  await frame(page).locator('#grid0').click();
  await page.keyboard.press(']');
  await level(page,'va-02');
  await expect(page.locator('.native-tools').getByText(/演示/)).toBeHidden();
  await expect(frame(page).locator('#btnStep')).toBeHidden();
  await page.keyboard.press('Space');
  await steps(page,0);
  await page.keyboard.press('[');
  await level(page,'va-01');
  expect(await read(page,resume)).toMatchObject({levelId:'va-01'});
  await expect(page.locator('.native-tools').getByText('参考演示')).toBeVisible();
  expect(errors).toEqual([]);
});

test('quota errors on bookmarks do not prevent scores and never pretend a bookmark was saved', async({page})=>{
  await page.addInitScript(key=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException('Full','QuotaExceededError');return write.call(this,k,v)};
  },resume);
  await page.goto('./#chapter-1');
  await expect(page.locator('.game-frame')).toBeVisible();
  await play(page,'RRRDD');
  await expect(page.locator('#save-warning')).toContainText('续玩位置');
  await expect(page.locator('#resume')).toBeHidden();
  expect((await read(page,score))['1-1']).toMatchObject({solved:true,steps:5});
});

test.describe('phone layout',()=>{
  test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  test('d-pad has the conventional shape and never covers the first board',async({page})=>{
    await page.goto('./');
    await expect(page.locator('.boards .board').first()).toBeVisible();
    const box = dir => page.locator(`[data-direction="${dir}"]`).boundingBox();
    const [u,l,d,r] = await Promise.all(['U','L','D','R'].map(box));
    expect(u.x).toBe(d.x);expect(u.y).toBeLessThan(l.y);
    expect(l.y).toBe(d.y);expect(r.y).toBe(d.y);expect(l.x).toBeLessThan(d.x);expect(r.x).toBeGreaterThan(d.x);
    const board=await page.locator('.game-frame').boundingBox();
    expect(board.y+board.height).toBeLessThanOrEqual((await page.locator('.native-tools').boundingBox()).y);
    expect(board.y+board.height).toBeLessThan(844);
  });
  test('jump to boards fits the lift, three-board route and optics, including laser alignment',async({page})=>{
    for(const n of [3,10,17]){
      await page.goto(`./?phone=${n}#chapter-${n}`);
      await page.locator('.jump-board').tap();
      const bounds=await page.evaluate(()=>{
        const f=document.querySelector('iframe'), doc=f.contentDocument;
        const parent=f.getBoundingClientRect();
        const tools=document.querySelector('.native-tools').getBoundingClientRect();
        return [...doc.querySelectorAll('.grid,.board')].map(el=>{
          const box=el.getBoundingClientRect();
          return [box.left>=-1,box.right<=parent.width+1,parent.y+box.top>=-1,parent.y+box.bottom<=tools.top+1];
        });
      });
      expect(bounds, `chapter ${n} boards in view`).toEqual(Array(n===10?3:2).fill([true,true,true,true]));
    }
    await page.setViewportSize({width:320,height:720});
    await expect.poll(()=>frame(page).locator('#gridA').evaluate(grid=>{
      const b=grid.getBoundingClientRect(), c=grid.firstElementChild.getBoundingClientRect();
      const ray=document.getElementById('canvasA').getBoundingClientRect();
      return b.left>=0&&b.right<=innerWidth&&Math.abs(ray.left-c.left)<1&&Math.abs(ray.top-c.top)<1;
    })).toBe(true);
  });
});
