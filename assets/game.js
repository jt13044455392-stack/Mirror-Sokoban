'use strict';
(() => {
  const catalog=JSON.parse(document.getElementById('catalog').textContent);
  const rules=window.MirrorRules, area=document.getElementById('area');
  const tabs=document.querySelector('.chapter-tabs'), resume=document.getElementById('resume');
  const RECORDS='msokoban_records_v1',RESUME='msokoban_resume_v1';
  const dirs={U:'up',L:'left',D:'down',R:'right'},labels={U:'↑',L:'←',D:'↓',R:'→'};
  const keyMap={ArrowUp:'U',ArrowLeft:'L',ArrowDown:'D',ArrowRight:'R',KeyW:'U',KeyA:'L',KeyS:'D',KeyD:'R',KeyZ:'undo',KeyR:'reset',KeyE:'E',Space:'play',BracketLeft:'prev',BracketRight:'next'};
  let epoch=0,cleanup=()=>{},send=()=>{},current=null,saved=null,records={};
  const unavailable=new Set();
  function warn(key){
    unavailable.add(key);
    const banner=document.getElementById('save-warning');
    banner.hidden=false;
    banner.textContent=[unavailable.has(RECORDS)?'战绩与备注不可用，本次进度不会保存。':'',
      unavailable.has(RESUME)?'续玩位置无法保存。':''].join('');
  }
  function readResume(){
    try{
      const raw=localStorage.getItem(RESUME);
      if(raw===null)return null;
      const v=JSON.parse(raw);
      if(v?.version===1&&Number.isInteger(v.chapter)&&typeof v.levelId==='string'&&v.levelId&&['primary','secondary','candidate'].includes(v.pool)&&catalog[v.chapter-1]?.[v.pool+'Count'])return v;
      warn(RESUME);
    }catch{warn(RESUME)}
    return null;
  }
  try{
    const raw=localStorage.getItem(RECORDS);const data=raw===null?{}:JSON.parse(raw);
    if(!data||typeof data!=='object'||Array.isArray(data)||Object.values(data).some(x=>!x||typeof x!=='object'||Array.isArray(x)))warn(RECORDS);else records=data;
  }catch{warn(RECORDS)}
  saved=readResume();resume.hidden=!saved;
  function save(key,value){
    if(unavailable.has(key))return false;
    try{localStorage.setItem(key,JSON.stringify(value));return true}
    catch{warn(key);return false}
  }
  function remember(chapter,pool,levelId){
    if(!levelId||!chapter||(saved?.chapter===chapter&&saved.pool===pool&&saved.levelId===levelId))return;
    const next={version:1,chapter,pool,levelId};
    if(save(RESUME,next)){saved=next;resume.hidden=false}
  }
  const scoreKey=(pool,id)=>pool==='primary'?id:`${pool}:${id}`;
  function record(chapter,pool,id,steps,timeSec,undos,resets,target){
    const key=scoreKey(pool,id),old=records[key]||{};
    const better=!old.solved||!Number.isFinite(old.steps)||steps<old.steps||(steps===old.steps&&(!Number.isFinite(old.timeSec)||timeSec<old.timeSec));
    records[key]={...old,chapter,solved:true,steps:better?steps:old.steps,timeSec:better?timeSec:old.timeSec,lastSteps:steps,lastTimeSec:timeSec,undos,resets,optSteps:target||steps,ratio:better?(steps/(target||steps)).toFixed(2):old.ratio,completedAt:new Date().toISOString()};
    save(RECORDS,records);
  }
  function node(parent,tag,cls='',text){
    const el=document.createElement(tag);if(cls)el.className=cls;
    if(text!==undefined)el.textContent=text;parent.append(el);return el;
  }
  function button(parent,label,fn,cls=''){const b=node(parent,'button',cls,label);b.type='button';b.onclick=fn;return b}
  function formatTime(seconds){
    if(!Number.isFinite(seconds)||seconds<0)return '—';
    return [Math.floor(seconds/60),Math.floor(seconds%60)].map(v=>String(v).padStart(2,'0')).join(':');
  }
  function createProgress(section,chapter,pool,levels){
    if(!chapter)return ()=>{};
    const bar=node(section,'div','progress-bar');
    const count=node(bar,'span','pool-progress');
    const best=node(bar,'span','best-result');
    const notes=node(bar,'details','level-notes');
    const summary=node(notes,'summary');
    const label=node(notes,'label','','本关备注');
    const field=node(label,'textarea');
    field.rows=3;field.placeholder='记下思路或下次想试的路线';
    const status=node(notes,'small');status.setAttribute('role','status');
    let key=null,displayed=null;
    field.addEventListener('input',()=>{
      if(!key)return;
      records[key]={solved:false,...records[key],chapter,comment:field.value};
      status.textContent=save(RECORDS,records)?'已保存到此浏览器':'仅本次游玩可见';
      summary.textContent=field.value?'查看备注':'写备注';
    });
    return id=>{
      const next=scoreKey(pool,id),rec=records[next];
      if(key===next&&displayed===rec)return;
      if(key!==next){
        key=next;
        field.value=typeof rec?.comment==='string'?rec.comment:'';
        status.textContent=unavailable.has(RECORDS)?'仅本次游玩可见':'自动保存在此浏览器';
        summary.textContent=field.value?'查看备注':'写备注';
      }
      displayed=rec;
      const done=levels.filter(l=>records[scoreKey(pool,l.id)]?.solved===true).length;
      count.textContent=`本池已完成 ${done} / ${levels.length}`;
      best.textContent=rec?.solved&&Number.isFinite(rec.steps)?`本关最佳 ${rec.steps} 步 · ${formatTime(rec.timeSec)}`:'本关暂无成绩';
    };
  }
  const route=(n,pool)=>`#chapter-${n}`+(pool==='primary'?'':`-${pool}`);
  function leave(){++epoch;cleanup();cleanup=()=>{};send=()=>{};area.replaceChildren();return epoch}
  function centerTab(tab){
    const nav=tab.parentElement;
    if(nav.scrollWidth>nav.clientWidth)nav.scrollLeft+=tab.getBoundingClientRect().left-nav.getBoundingClientRect().left+(tab.offsetWidth-nav.clientWidth)/2;
  }
  function activate(n){for(const t of tabs.children){const active=Number(t.dataset.id)===n;t.classList.toggle('active',active);t.setAttribute('aria-pressed',String(active));if(active)centerTab(t)}}
  function tools(parent,doAction){
    const bar=node(parent,'div','native-tools');const undo=button(bar,'撤销',()=>doAction('undo'));
    const pad=node(bar,'div','d-pad');
    for(const k of Object.keys(dirs)){const b=button(pad,labels[k],()=>doAction(k));b.dataset.direction=k;b.setAttribute('aria-label','向'+({U:'上',D:'下',L:'左',R:'右'}[k])+'移动')}
    button(bar,'重开',()=>doAction('reset'));return {bar,undo};
  }
  function fail(error,n,pool,id){
    leave();node(area,'p','notice','加载失败：'+error.message+'。可重试或切换章节。');
    button(area,'重试',()=>open(n,pool,id),'retry');const file=catalog[n-1]?.file;if(file)node(area,'a','','  打开独立章节').href=`./${file}?pool=${pool}`;
  }
  async function open(n=1,pool='primary',id=null,bookmark=false,selected=false){
    if(!Number.isInteger(n)||!catalog[n-1])n=1;
    const ch=catalog[n-1];if(!['primary','secondary','candidate'].includes(pool)||!ch[pool+'Count'])pool='primary';
    const token=leave();current={n,pool};activate(n);
    if(!bookmark)history.replaceState(null,'',route(n,pool));
    const abort=new AbortController();cleanup=()=>abort.abort();node(area,'p','notice','正在载入…');
    try{
      const response=await fetch(`./assets/levels/${n}-${pool}.json`,{signal:abort.signal});
      if(!response.ok)throw Error('题库暂时不可用');
      const levels=await response.json();if(token!==epoch)return;
      if(!Array.isArray(levels)||levels.length!==ch[pool+'Count']||levels.some(l=>typeof l?.id!=='string'||!l.id)||new Set(levels.map(l=>l.id)).size!==levels.length)throw Error('题库和章节清单不一致');
      const idx=id===null?0:levels.findIndex(l=>l.id===id);
      if(idx<0){saved=null;resume.hidden=true;return open(1)}
      if(bookmark)history.replaceState(null,'',route(n,pool));
      area.replaceChildren();const embedded=ch.file&&pool!=='candidate';
      const section=node(area,'section',embedded?'integrated-chapter':'native-chapter');
      const strip=node(section,'div','level-strip');node(strip,'b','',ch.title);
      for(const [key,title] of [['primary','正式关卡'],['secondary','扩展池'],['candidate','候选池']]){
        const count=ch[key+'Count'];if(!count)continue;
        const b=button(strip,embedded?title:`${title} (${count})`,()=>{if(key!==pool)open(n,key,null,false,true)},key===pool?'active':'');b.setAttribute('aria-pressed',String(key===pool));
      }
      if(embedded)mountFrame(section,ch,pool,levels,idx,token,selected);
      else {mountNative(section,n,pool,levels,idx,token);if(selected)remember(n,pool,levels[idx].id)}
    }catch(e){if(token===epoch)fail(e,n,pool,id)}
  }
  function mountFrame(section,ch,pool,levels,idx,token,selected){
    const n=ch.chapter;
    if(n===12)node(node(section,'div','ch12-portal'),'a','','精选关卡与 B 池专页 →').href='./chapter12-bridge-playtest.html';
    const frame=document.createElement('iframe');frame.title=ch.title;frame.src=`./${ch.file}?embed=chapter${n}&pool=${pool}&v=${document.documentElement.dataset.version}`;
    let api,dispose,observer,started=0,previous=null,scored=false,resets=0,undos=0;
    const timeout=setTimeout(()=>{if(token===epoch)fail(Error('棋盘未就绪'),n,pool,levels[idx].id)},12000);
    const progress=createProgress(section,n,pool,levels);
    const hud=node(section,'div','hud');
    const text=node(hud,'span');
    const jump=button(hud,'定位棋盘 ↓',()=>{
      const board=frame.contentDocument?.querySelector('.boards-container,#boards,.boards');
      if(!board)return;
      const bounds=board.getBoundingClientRect();
      const free=window.innerHeight-bar.offsetHeight-bounds.height;
      window.scrollBy({top:frame.getBoundingClientRect().top+bounds.top-Math.max(8,free/2),behavior:'instant'});
    },'jump-board');
    jump.disabled=true;
    const change=(s,cause)=>{
      if(token!==epoch)return;
      const row=levels[s.levelIndex];
      if(s.pool!==pool||!row||s.levelId!==row.id){fail(Error('棋盘与关卡索引不一致'),n,pool,levels[idx].id);return}
      const prev=previous;
      previous=s;
      const changedLevel=prev?.levelId!==row.id;
      if(changedLevel||cause==='select'){started=0;resets=undos=0;scored=false}
      replayButton.hidden=!api.solution();
      replayButton.textContent=s.replaying?'停止演示':'参考演示';
      undo.disabled=!s.steps||s.replaying;
      text.textContent=`${row.displayId||row.id}　${s.steps} 步`+(s.attemptSource==='manual'?'':'　演示不计分，重开后可计分')+(s.solved?'　✓ 目标达成':'');
      hud.dataset.steps=s.steps;hud.dataset.solved=s.solved;hud.dataset.level=row.id;hud.dataset.source=s.attemptSource;
      if(s.attemptSource==='manual'&&!s.replaying){
        if(cause==='reset'){
          if(prev?.steps>0&&prev.attemptSource==='manual')resets++;
          started=0;undos=0;scored=false;
        }
        if(cause==='undo'&&prev?.steps>s.steps)undos++;
        if(s.steps>0&&!started)started=Date.now();
        if(!s.solved)scored=false;
        if(cause==='select'||(cause==='init'&&selected)||s.steps>0)remember(n,pool,row.id);
        if(s.solved&&s.steps>0&&!scored){scored=true;record(n,pool,row.id,s.steps,Math.floor((Date.now()-started)/1000),undos,resets,row.expectedSteps)}
      }else{started=0;undos=resets=0;scored=false}
      progress(row.id);
    };
    frame.onload=()=>{
      if(token!==epoch)return;clearTimeout(timeout);
      try{
        const doc=frame.contentDocument,child=frame.contentWindow;api=child.mirrorChapter;
        if(!api||!doc?.querySelector('.grid > .cell, .board > .tile, #boards .cell, #boards .tile'))throw Error('棋盘没有完成初始化');
        const pack=child.__mirrorPool,rows=pack?.data?.levels??pack?.data;
        if(pack?.pool!==pool||rows?.length!==levels.length||levels.some((l,i)=>rows[i]?.id!==l.id))throw Error('棋盘与关卡索引不一致');
        const style=node(doc.head,'style');style.textContent='header,.back-link,footer{display:none!important}html,body,main{min-height:0!important}body{margin:0!important;background:transparent!important;padding:0!important}main{padding:8px 0!important;max-width:100%!important}#level-nav,#levels,#levelButtons,#levelNav,.level-grid,.level-nav{max-height:150px;overflow:auto}';
        const main=doc.querySelector('main')||doc.body;
        const resize=()=>{if(token===epoch)frame.style.height=Math.max(400,Math.ceil(main.getBoundingClientRect().height)+36)+'px'};
        observer=new ResizeObserver(resize);observer.observe(main);resize();
        if(idx)api.load(idx);
        dispose=api.subscribe(change);
        jump.disabled=false;
        child.addEventListener('mirror-pool',e=>{if(token===epoch)open(n,e.detail,null,false,true)});
        replayButton.hidden=!api.solution();
      }catch(e){fail(e,n,pool,levels[idx].id)}
    };
    send=k=>{
      if(!api||token!==epoch)return;
      if(k==='next'||k==='prev')api.load((api.snapshot().levelIndex+(k==='next'?1:-1)+levels.length)%levels.length);
      else api.action(k);
    };
    cleanup=()=>{clearTimeout(timeout);frame.onload=null;observer?.disconnect();dispose?.()};
    const {bar,undo}=tools(section,send);undo.disabled=true;
    if(n===3)button(bar,'电梯 E',()=>send('E'));
    const replayButton=button(bar,'参考演示',()=>send('play'));replayButton.hidden=true;
    section.insertBefore(frame,bar);
  }
  const lessons=[
    ['上下同向','向上走，把两边的箱子一起推到目标。',['#####','# G #','# B #','# P #','#####'],['#####','# G #','# B #','# Q #','#####'],'U'],
    ['左右相反','按右键。现实向右，镜像向左。',['#####','#PBG#','#####'],['#####','#GBQ#','#####'],'R'],
    ['借墙停顿','右侧角色停在墙边。继续向右，让左侧箱子到位。',['######','#P BG#','######'],['#####','#Q *#','#####'],'RR'],
    ['两边协作','先把箱子推到目标下方，再绕到箱子下面向上推。',['######','#  G #','#PB  #','#    #','######'],['######','# G  #','#  BQ#','#    #','######'],'RDRU']
  ].map(([title,premise,reality,mirror,solution],i)=>({id:`T-${i+1}`,chapter:1,title,premise,reality,mirror,solution,mirrorMapping:'vertical',expectedSteps:solution.length}));
  function tutorial(){
    const token=leave();activate(0);history.replaceState(null,'','#tutorial');
    const section=node(area,'section','native-chapter');const guide=node(section,'div','guide');node(guide,'b','','入门练习');node(guide,'span','','四个小练习，不计入正式成绩。');
    button(guide,'跳过练习',()=>open(current?.n||1,current?.pool||'primary'));
    mountNative(section,0,'tutorial',lessons,0,token);
  }
  function mountNative(section,n,pool,levels,idx,token){
    const progress=createProgress(section,n,pool,levels);
    const nav=node(section,'div','chapter-levels');const title=node(section,'div','guide');const heading=node(title,'b');const premise=node(title,'span');
    const frame=node(section,'div','game-frame');const boards=node(frame,'div','boards');const hud=node(frame,'div','hud');
    const hint=node(section,'p','hint');hint.setAttribute('role','status');const {bar,undo}=tools(section,action);
    let state,level,moves=[],history=[],started=0,solved=false,source='manual',timer=null,undos=0,resets=0,preview=false;
    const show=button(bar,'下一步提示',()=>{
      const path=typeof level.solution==='string'?level.solution:'';
      hint.textContent=path.startsWith(moves.join(''))&&path.length>moves.length?`试试 ${labels[path[moves.length]]}`:'先看哪一侧可以借墙停住，另一侧仍能移动。';
    });
    const arrows=button(bar,'方向预览',()=>{preview=!preview;arrows.setAttribute('aria-pressed',String(preview));hint.textContent=preview?'按方向键或点方向按钮查看两侧走向，不会移动。再点一次关闭。':''});
    show.hidden=arrows.hidden=n>1;
    const demo=button(bar,'参考演示',()=>action('play'));
    const next=button(title,'下一关',()=>idx+1<levels.length?select(idx+1):open(n?n%17+1:1,'primary',null,false,!!n));next.id='next-lesson';
    const buttons=levels.map((row,i)=>button(nav,'',()=>select(i)));
    function select(i){resets=0;load(i);if(n)remember(n,pool,level.id)}
    const stop=()=>{clearInterval(timer);timer=null};
    const found=()=>['reality','mirror','echo','fourth','reserve'].every(k=>!state[k]||rules.isSolved(state[k]));
    function render(frozen={}){
      const wasSolved=solved;solved=found();if(solved&&timer)stop();
      if(!wasSolved&&solved&&source==='manual'&&n&&moves.length)record(n,pool,level.id,moves.length,Math.floor((Date.now()-started)/1000),undos,resets,level.expectedSteps);
      const sides=['reality','mirror','echo','fourth','reserve'].filter(k=>state[k]);
      boards.className='boards '+(['','','','three','four','five'][sides.length]||'');
      ReactDOM.render(React.createElement(React.Fragment,null,...sides.map(kind=>React.createElement(rules.Board,{key:kind,kind,board:state[kind],frozen:frozen[kind],lenses:state.lenses||{},rail:state.rail}))),boards);
      buttons.forEach((b,i)=>{const l=levels[i],done=n&&records[scoreKey(pool,l.id)]?.solved;b.className=[i===idx?'active':'',done?'solved-chip':''].join(' ');b.textContent=(l.displayId||l.id)+(done?' ✓':'');b.title=l.title||l.id});
      progress(level.id);
      hud.textContent=`${moves.length} 步`+(source==='replay'?'　演示不计分，重开后可计分':'')+(solved?'　✓ 目标达成':'');
      next.hidden=!solved;next.textContent=!n&&idx===3?'进入正式关卡':'下一关';undo.disabled=!moves.length||!!timer;demo.hidden=!level.solution;demo.textContent=timer?'停止演示':'参考演示';
      frame.dataset.solved=String(solved);frame.dataset.steps=String(moves.length);frame.dataset.source=source;frame.dataset.level=level.id;
    }
    function load(i,attempt='manual'){
      stop();preview=false;arrows.setAttribute('aria-pressed','false');idx=i;level=levels[i];source=attempt;state=rules.initialState(level);history=[];moves=[];started=0;undos=0;
      heading.textContent=level.title||level.id;premise.textContent=level.premise||'';hint.textContent='';render();
      centerTab(buttons[i]);
    }
    function action(k,viaTimer=false){
      if(token!==epoch)return;
      if(k==='play'){
        if(timer){stop();render();return}if(!level.solution)return;
        resets=0;load(idx,'replay');const route=level.solution;let cursor=0;
        timer=setInterval(()=>{if(cursor>=route.length){stop();render()}else action(route[cursor++],true)},280);render();return;
      }
      if(k==='prev'||k==='next'){select((idx+(k==='next'?1:-1)+levels.length)%levels.length);return}
      if(k==='reset'){if(moves.length&&source==='manual')resets++;load(idx);return}
      if(timer&&!viaTimer)return;
      if(k==='undo'){if(!history.length)return;state=history.pop();moves.pop();undos++;hint.textContent='';render();return}
      if(solved||!dirs[k])return;
      const result=rules.move(state,dirs[k],level);
      if(preview){const side=(name,d)=>result.frozen?.[name]?'停':labels[d];hint.textContent=`现实 ${side('reality',k)}　镜像 ${side('mirror',({L:'R',R:'L'})[k]||k)}`;return}
      if(!result.changed){hint.textContent=result.note||'两侧都无法移动';return}
      history.push(state);state=result.next;moves.push(k);if(!started)started=Date.now();if(n&&source==='manual')remember(n,pool,level.id);
      hint.textContent=result.note||'';render(result.frozen);
    }
    const pause=()=>{if(document.hidden&&timer){stop();render()}};
    document.addEventListener('visibilitychange',pause);
    send=action;cleanup=()=>{stop();document.removeEventListener('visibilitychange',pause);ReactDOM.unmountComponentAtNode(boards)};load(idx);
  }
  function fromHash(){
    if(location.hash==='#tutorial')return tutorial();
    const m=location.hash.match(/^#chapter-(\d+)(?:-(secondary|candidate))?$/);
    const legacy={'#color-bridge-embed':12,'#color-synth':9,'#pit-pillar':6};
    open(m?Number(m[1]):legacy[location.hash]||1,m?.[2]||'primary');
  }
  for(const {chapter:n,title} of catalog){const tab=button(tabs,`第 ${n} 章`,()=>open(n,'primary',null,false,true));tab.dataset.id=n;tab.title=title}
  document.getElementById('learn').onclick=tutorial;
  resume.onclick=()=>{if(saved)open(saved.chapter,saved.pool,saved.levelId,true)};
  window.addEventListener('hashchange',fromHash);
  window.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.target?.closest?.('input,textarea,select,[contenteditable]'))return;
    if(e.code==='Space'&&e.target?.closest?.('button,a,summary'))return;
    const key=keyMap[e.code];if(!key||key==='E'&&current?.n!==3)return;
    e.preventDefault();if(!e.repeat||key.length===1)send(key);
  });
  fromHash();
})();
