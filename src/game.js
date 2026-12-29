'use strict';
(() => {
  const catalog=JSON.parse(document.getElementById('catalog').textContent);
  const rules=window.MirrorRules, area=document.getElementById('area');
  const tabs=document.querySelector('.chapter-tabs'), resume=document.getElementById('resume');
  const RECORDS='msokoban_records_v1',RESUME='msokoban_resume_v1';
  const SAVE_FORMAT='mirror-sokoban-save';
  const dirs={U:'up',L:'left',D:'down',R:'right'},labels={U:'↑',L:'←',D:'↓',R:'→'};
  const keyMap={ArrowUp:'U',ArrowLeft:'L',ArrowDown:'D',ArrowRight:'R',KeyW:'U',KeyA:'L',KeyS:'D',KeyD:'R',KeyZ:'undo',KeyR:'reset',KeyE:'E',Space:'play',BracketLeft:'prev',BracketRight:'next'};
  let epoch=0,cleanup=()=>{},send=()=>{},current=null,saved=null,records={},activeRefresh=()=>{};
  const unavailable=new Set();
  function warn(key){
    unavailable.add(key);
    const banner=document.getElementById('save-warning');
    banner.hidden=false;
    banner.textContent=[unavailable.has(RECORDS)?'战绩与备注不可用，本次进度不会保存。':'',
      unavailable.has(RESUME)?'续玩位置无法保存。':''].join('');
  }
  function isValidResume(v){
    return Boolean(v&&v.version===1&&Number.isInteger(v.chapter)&&typeof v.levelId==='string'&&v.levelId&&['primary','secondary','candidate'].includes(v.pool)&&catalog[v.chapter-1]?.[v.pool+'Count']);
  }
  function isPlainRecordMap(data){
    return Boolean(data&&typeof data==='object'&&!Array.isArray(data)&&!Object.values(data).some(x=>!x||typeof x!=='object'||Array.isArray(x)));
  }
  function readResume(){
    try{
      const raw=localStorage.getItem(RESUME);
      if(raw===null)return null;
      const v=JSON.parse(raw);
      if(isValidResume(v))return v;
      warn(RESUME);
    }catch{warn(RESUME)}
    return null;
  }
  try{
    const raw=localStorage.getItem(RECORDS);const data=raw===null?{}:JSON.parse(raw);
    if(!isPlainRecordMap(data))warn(RECORDS);else records=data;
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
  function difficultyOf(par){
    if(!Number.isFinite(par)||par<=0)return {key:'normal',label:''};
    if(par<=12)return {key:'easy',label:'入门'};
    if(par<=28)return {key:'medium',label:'进阶'};
    return {key:'challenge',label:'挑战'};
  }
  function encodeSave(payload){
    const bytes=new TextEncoder().encode(JSON.stringify(payload));
    let bin='';for(const b of bytes)bin+=String.fromCharCode(b);
    return 'MSAVE1:'+btoa(bin);
  }
  function parseSaveText(raw){
    const text=String(raw||'').trim();
    if(!text)throw Error('内容为空');
    let json=text;
    if(text.startsWith('MSAVE1:')){
      const bin=atob(text.slice(7).trim());
      const bytes=Uint8Array.from(bin,c=>c.charCodeAt(0));
      json=new TextDecoder().decode(bytes);
    }
    const parsed=JSON.parse(json);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||parsed.format!==SAVE_FORMAT||parsed.version!==1||!isPlainRecordMap(parsed.records)){
      throw Error('存档格式不正确');
    }
    if(parsed.resume!==null&&parsed.resume!==undefined&&!isValidResume(parsed.resume)){
      throw Error('存档中的续玩位置无效');
    }
    return parsed;
  }
  function mergeRecord(oldRec,newRec){
    if(!oldRec)return {...newRec};
    const merged={...oldRec};
    if(newRec.solved){
      const oldBest=oldRec.solved&&Number.isFinite(oldRec.steps);
      const takeNew=!oldBest||newRec.steps<oldRec.steps||(newRec.steps===oldRec.steps&&Number.isFinite(newRec.timeSec)&&(!Number.isFinite(oldRec.timeSec)||newRec.timeSec<oldRec.timeSec));
      if(takeNew){
        merged.solved=true;
        merged.steps=newRec.steps;
        if(Number.isFinite(newRec.timeSec))merged.timeSec=newRec.timeSec;
        if(newRec.optSteps!==undefined)merged.optSteps=newRec.optSteps;
        if(newRec.ratio!==undefined)merged.ratio=newRec.ratio;
        if(newRec.completedAt!==undefined)merged.completedAt=newRec.completedAt;
      }
    }
    if(typeof newRec.comment==='string'&&newRec.comment.trim()&&!String(oldRec.comment||'').trim()){
      merged.comment=newRec.comment;
    }
    if(merged.chapter===undefined&&newRec.chapter!==undefined)merged.chapter=newRec.chapter;
    return merged;
  }
  function applyImportedSave(parsed,mode){
    const nextRecords=mode==='replace'?{}:{...records};
    for(const [key,val] of Object.entries(parsed.records)){
      if(!key||key==='__proto__'||key==='constructor'||key==='prototype')continue;
      const clean={...val};
      nextRecords[key]=mode==='replace'?clean:mergeRecord(nextRecords[key],clean);
    }
    const nextResume=mode==='replace'?(parsed.resume||null):(saved||parsed.resume||null);
    if(!unavailable.has(RECORDS)){
      try{localStorage.setItem(RECORDS,JSON.stringify(nextRecords))}
      catch{warn(RECORDS);throw Error('浏览器拒绝写入战绩存档，原数据未改动')}
    }
    records=nextRecords;
    if(nextResume&&isValidResume(nextResume)){
      if(!unavailable.has(RESUME))save(RESUME,nextResume);
      saved=nextResume;
    }else if(mode==='replace'){
      try{localStorage.removeItem(RESUME)}catch{}
      saved=null;
    }
    resume.hidden=!saved;
    activeRefresh();
    return Object.keys(parsed.records).length;
  }
  function openSaveDialog(){
    let dialog=document.getElementById('save-dialog');
    if(!dialog){
      dialog=document.createElement('dialog');dialog.id='save-dialog';
      dialog.setAttribute('aria-label','存档导出与导入');
      node(dialog,'h2','','存档管理');
      node(dialog,'p','','所有战绩与备注仅保存在当前浏览器。可导出 JSON 文件或复制存档码备份到其他设备。');
      const actions=node(dialog,'div','save-actions');
      const status=node(dialog,'p','save-status');status.setAttribute('role','status');
      const setStatus=(msg,err=false)=>{status.textContent=msg;status.className=err?'save-status error':'save-status'};
      const snapshot=()=>({format:SAVE_FORMAT,version:1,exportedAt:new Date().toISOString(),records,resume:saved});
      const codeBox=node(dialog,'textarea');
      codeBox.placeholder='在此粘贴 JSON 存档或 MSAVE1:... 存档码';
      codeBox.setAttribute('aria-label','存档数据文本框');
      button(actions,'导出 JSON',()=>{
        const blob=new Blob([JSON.stringify(snapshot(),null,2)+'\n'],{type:'application/json'});
        const url=URL.createObjectURL(blob);
        const a=document.createElement('a');a.href=url;a.download=`mirror-sokoban-save-${new Date().toISOString().slice(0,10)}.json`;
        document.body.append(a);a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
        setStatus(`已导出 ${Object.keys(records).length} 条记录。`);
      },'primary');
      button(actions,'复制存档码',async()=>{
        const code=encodeSave(snapshot());
        codeBox.value=code;
        try{await navigator.clipboard.writeText(code);setStatus('存档码已复制到剪贴板。')}
        catch{codeBox.focus();codeBox.select();setStatus('未能自动复制，请手动复制文本框中的存档码。',true)}
      });
      const fileInput=document.createElement('input');fileInput.type='file';fileInput.accept='.json,application/json';fileInput.hidden=true;
      dialog.append(fileInput);
      const modeRow=node(dialog,'div');
      const mergeLabel=node(modeRow,'label','mode');const mergeRadio=document.createElement('input');mergeRadio.type='radio';mergeRadio.name='save-mode';mergeRadio.value='merge';mergeRadio.checked=true;mergeLabel.append(mergeRadio,'合并（保留更优成绩）');
      const replaceLabel=node(modeRow,'label','mode');const replaceRadio=document.createElement('input');replaceRadio.type='radio';replaceRadio.name='save-mode';replaceRadio.value='replace';replaceLabel.append(replaceRadio,'覆盖当前存档');
      const importActions=node(dialog,'div','save-actions');
      const runImport=(raw)=>{
        try{
          const parsed=parseSaveText(raw);
          const count=applyImportedSave(parsed,replaceRadio.checked?'replace':'merge');
          setStatus(`导入成功（共 ${count} 条记录，模式：${replaceRadio.checked?'覆盖':'合并'}）。`);
        }catch(e){setStatus('导入失败：'+e.message,true)}
      };
      button(importActions,'从文本框导入',()=>runImport(codeBox.value));
      button(importActions,'导入 JSON 文件',()=>fileInput.click());
      fileInput.onchange=async()=>{
        const file=fileInput.files?.[0];fileInput.value='';if(!file)return;
        runImport(await file.text());
      };
      const footer=node(dialog,'div','save-footer');
      button(footer,'关闭',()=>dialog.close(),'save-close');
      document.body.append(dialog);
    }
    if(typeof dialog.showModal==='function')dialog.showModal();
    else dialog.open=true;
  }
  function attachSwipe(container,onDir){
    let startX=0,startY=0,active=false;
    const onDown=e=>{
      if(e.pointerType!=='touch')return;
      active=true;startX=e.clientX;startY=e.clientY;
    };
    const onUp=e=>{
      if(!active||e.pointerType!=='touch')return;
      active=false;
      const dx=e.clientX-startX,dy=e.clientY-startY;
      if(Math.max(Math.abs(dx),Math.abs(dy))<28)return;
      if(Math.abs(dx)>Math.abs(dy)*1.3)onDir(dx>0?'R':'L');
      else if(Math.abs(dy)>Math.abs(dx)*1.3)onDir(dy>0?'D':'U');
    };
    const onCancel=()=>{active=false};
    container.addEventListener('pointerdown',onDown);
    container.addEventListener('pointerup',onUp);
    container.addEventListener('pointercancel',onCancel);
    return ()=>{
      container.removeEventListener('pointerdown',onDown);
      container.removeEventListener('pointerup',onUp);
      container.removeEventListener('pointercancel',onCancel);
    };
  }
  const route=(n,pool,levelId=null)=>`#chapter-${n}`+(pool==='primary'?'':`-${pool}`)+(levelId?`/${encodeURIComponent(levelId)}`:'');
  function createProgress(section,chapter,pool,levels){
    if(!chapter)return ()=>{};
    const levelMap=new Map(levels.map(l=>[l.id,l]));
    const bar=node(section,'div','progress-bar');
    const count=node(bar,'span','pool-progress');
    const best=node(bar,'span','best-result');
    const share=button(bar,'复制本关链接',async()=>{
      if(!currentLevelId)return;
      const url=new URL(route(chapter,pool,currentLevelId),location.href).href;
      try{await navigator.clipboard.writeText(url);shareStatus.textContent='链接已复制'}
      catch{shareStatus.textContent=url}
      setTimeout(()=>{if(shareStatus.textContent==='链接已复制')shareStatus.textContent=''},1800);
    },'share-link');
    share.setAttribute('aria-label','复制本关直达链接');
    const shareStatus=node(bar,'span','share-status');shareStatus.setAttribute('role','status');
    const notes=node(bar,'details','level-notes');
    const summary=node(notes,'summary');
    const label=node(notes,'label','','本关备注');
    const field=node(label,'textarea');
    field.rows=3;field.placeholder='记下思路或下次想试的路线';
    const status=node(notes,'small');status.setAttribute('role','status');
    let key=null,displayed=null,currentLevelId=null;
    field.addEventListener('input',()=>{
      if(!key)return;
      records[key]={solved:false,...records[key],chapter,comment:field.value};
      status.textContent=save(RECORDS,records)?'已保存到此浏览器':'仅本次游玩可见';
      summary.textContent=field.value?'查看备注':'写备注';
    });
    const render=(id,force=false)=>{
      currentLevelId=id;
      const next=scoreKey(pool,id),rec=records[next],meta=levelMap.get(id);
      if(!force&&key===next&&displayed===rec)return;
      if(key!==next){
        key=next;
        field.value=typeof rec?.comment==='string'?rec.comment:'';
        status.textContent=unavailable.has(RECORDS)?'仅本次游玩可见':'自动保存在此浏览器';
        summary.textContent=field.value?'查看备注':'写备注';
      }
      displayed=rec;
      const done=levels.filter(l=>records[scoreKey(pool,l.id)]?.solved===true).length;
      count.textContent=`本池已完成 ${done} / ${levels.length}`;
      const par=Number.isFinite(meta?.expectedSteps)&&meta.expectedSteps>0?meta.expectedSteps:null;
      best.replaceChildren();
      if(rec?.solved&&Number.isFinite(rec.steps)){
        best.append(document.createTextNode(par?`本关最佳 ${rec.steps} / ${par} 步 · ${formatTime(rec.timeSec)}`:`本关最佳 ${rec.steps} 步 · ${formatTime(rec.timeSec)}`));
        if(par){
          const cls=rec.steps<=par?'optimal':rec.steps<=Math.ceil(par*1.3)?'great':'cleared';
          const text=cls==='optimal'?'★ 最优':cls==='great'?'☆ 优秀':'✓ 通关';
          node(best,'span',`par-badge ${cls}`,text);
        }
      }else{
        best.textContent=par?`参考 ${par} 步 · 本关暂无成绩`:'本关暂无成绩';
      }
    };
    activeRefresh=()=>{if(currentLevelId)render(currentLevelId,true)};
    return render;
  }
  function leave(){++epoch;cleanup();cleanup=()=>{};send=()=>{};activeRefresh=()=>{};area.replaceChildren();return epoch}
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
  async function open(n=1,pool='primary',id=null,bookmark=false,selected=false,explicitDeepLink=false){
    if(!Number.isInteger(n)||!catalog[n-1])n=1;
    const ch=catalog[n-1];if(!['primary','secondary','candidate'].includes(pool)||!ch[pool+'Count'])pool='primary';
    const token=leave();current={n,pool};activate(n);
    if(!bookmark)history.replaceState(null,'',route(n,pool,explicitDeepLink?id:null));
    const abort=new AbortController();cleanup=()=>abort.abort();node(area,'p','notice','正在载入…');
    try{
      const response=await fetch(`./assets/levels/${n}-${pool}.json`,{signal:abort.signal});
      if(!response.ok)throw Error('题库暂时不可用');
      const levels=await response.json();if(token!==epoch)return;
      if(!Array.isArray(levels)||levels.length!==ch[pool+'Count']||levels.some(l=>typeof l?.id!=='string'||!l.id)||new Set(levels.map(l=>l.id)).size!==levels.length)throw Error('题库和章节清单不一致');
      const idx=id===null?0:levels.findIndex(l=>l.id===id);
      if(idx<0){
        if(explicitDeepLink)return open(n,pool,null,false,false,false);
        saved=null;resume.hidden=true;return open(1);
      }
      if(bookmark)history.replaceState(null,'',route(n,pool));
      area.replaceChildren();const embedded=ch.file&&pool!=='candidate';
      const section=node(area,'section',embedded?'integrated-chapter':'native-chapter');
      const strip=node(section,'div','level-strip');node(strip,'b','',ch.title);
      for(const [key,title] of [['primary','正式关卡'],['secondary','扩展池'],['candidate','候选池']]){
        const count=ch[key+'Count'];if(!count)continue;
        const b=button(strip,embedded?title:`${title} (${count})`,()=>{if(key!==pool)open(n,key,null,false,true)},key===pool?'active':'');
        b.dataset.pool=key;
        b.title=key==='secondary'?'扩展挑战池（可直接切换）':key==='candidate'?'候选池关卡':'本章主线正式关卡';
        b.setAttribute('aria-pressed',String(key===pool));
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
    const jump=button(hud,'定位棋盘',()=>{
      const doc=frame.contentDocument;
      const board=doc?.querySelector('.boards-container, .boards, #boards');
      if(!board)return;
      const bounds=board.getBoundingClientRect(),toolsHeight=bar.getBoundingClientRect().height;
      const free=innerHeight-toolsHeight-bounds.height;
      scrollTo({top:scrollY+frame.getBoundingClientRect().top+bounds.top-Math.max(8,free/2),behavior:'instant'});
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
    frame.onload=async()=>{
      if(token!==epoch)return;
      try{
        const doc=frame.contentDocument,child=frame.contentWindow;
        if(child.__mirrorChapterReady)await child.__mirrorChapterReady;
        if(token!==epoch)return;
        clearTimeout(timeout);
        api=child.mirrorChapter;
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
    mountNative(section,0,'primary',lessons,0,token);
  }
  function mountNative(section,n,pool,levels,idx,token){
    const progress=createProgress(section,n,pool,levels);
    const nav=node(section,'div','chapter-levels');
    const frame=node(section,'div','game-frame');
    const title=node(frame,'div','level-title');const heading=node(title,'h2');
    const hud=node(title,'span','hud');
    const premise=node(frame,'p','premise');
    const boards=node(frame,'div','boards');
    const hint=node(section,'p','hint');hint.setAttribute('role','status');
    let level,state,history,moves,timer,source,solved,started,undos,resets,preview=false;
    const {bar,undo}=tools(section,action);
    const arrows=button(bar,'方向预览',()=>{preview=!preview;arrows.setAttribute('aria-pressed',String(preview));hint.textContent=preview?'已开启预览：按方向键只看预期方向，不会移动。':''});
    arrows.hidden=n>1;arrows.setAttribute('aria-pressed','false');
    button(bar,'下一步提示',()=>{
      if(!level.solution){hint.textContent='本关暂无参考路线，试着用墙壁调整两侧相对位置。';return}
      const typed=moves.join('');
      if(source==='manual'&&level.solution.startsWith(typed)&&typed.length<level.solution.length)hint.textContent='试试 '+labels[level.solution[typed.length]];
      else hint.textContent='当前偏离参考路线，可撤销几步或重开再试。';
    });
    const demo=button(bar,'参考演示',()=>action('play'));
    const next=button(title,'下一关',()=>idx+1<levels.length?select(idx+1):open(n?n%17+1:1,'primary',null,false,!!n));next.id='next-lesson';
    const buttons=levels.map((row,i)=>{
      const b=button(nav,'',()=>select(i));
      const diff=difficultyOf(row.expectedSteps);
      if(diff.key!=='easy')b.dataset.difficulty=diff.key;
      return b;
    });
    function select(i){resets=0;load(i);if(n)remember(n,pool,level.id)}
    const stop=()=>{clearInterval(timer);timer=null};
    const found=()=>['reality','mirror','echo','fourth','reserve'].every(k=>!state[k]||rules.isSolved(state[k]));
    function render(frozen={}){
      const wasSolved=solved;solved=found();if(solved&&timer)stop();
      if(!wasSolved&&solved&&source==='manual'&&n&&moves.length)record(n,pool,level.id,moves.length,Math.floor((Date.now()-started)/1000),undos,resets,level.expectedSteps);
      const sides=['reality','mirror','echo','fourth','reserve'].filter(k=>state[k]);
      boards.className='boards '+(['','','','three','four','five'][sides.length]||'');
      ReactDOM.render(React.createElement(React.Fragment,null,...sides.map(kind=>React.createElement(rules.Board,{key:kind,kind,board:state[kind],frozen:frozen[kind],lenses:state.lenses||{},rail:state.rail}))),boards);
      buttons.forEach((b,i)=>{
        const l=levels[i],done=n&&records[scoreKey(pool,l.id)]?.solved;
        b.className=[i===idx?'active':'',done?'solved-chip':''].join(' ');
        b.textContent=(l.displayId||l.id)+(done?' ✓':'');
        const diff=difficultyOf(l.expectedSteps);
        const parts=[l.title||l.id];
        if(Number.isFinite(l.expectedSteps)&&l.expectedSteps>0)parts.push(`参考 ${l.expectedSteps} 步`);
        if(diff.label)parts.push(diff.label);
        b.title=parts.join(' · ');
      });
      progress(level.id,true);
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
        resets=0;load(idx,'replay');const routePath=level.solution;let cursor=0;
        timer=setInterval(()=>{if(cursor>=routePath.length){stop();render()}else action(routePath[cursor++],true)},280);render();return;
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
    const disposeSwipe=attachSwipe(boards,action);
    const pause=()=>{if(document.hidden&&timer){stop();render()}};
    document.addEventListener('visibilitychange',pause);
    send=action;cleanup=()=>{stop();disposeSwipe();document.removeEventListener('visibilitychange',pause);ReactDOM.unmountComponentAtNode(boards)};load(idx);
  }
  function fromHash(){
    if(location.hash==='#tutorial')return tutorial();
    const m=location.hash.match(/^#chapter-(\d+)(?:-(secondary|candidate))?(?:\/(.+))?$/);
    if(m){
      const levelId=m[3]?decodeURIComponent(m[3]):null;
      return open(Number(m[1]),m[2]||'primary',levelId,false,false,Boolean(levelId));
    }
    const legacy={'#color-bridge-embed':12,'#color-synth':9,'#pit-pillar':6};
    open(legacy[location.hash]||1,'primary');
  }
  for(const {chapter:n,title} of catalog){const tab=button(tabs,`第 ${n} 章`,()=>open(n,'primary',null,false,true));tab.dataset.id=n;tab.title=title}
  document.getElementById('learn').onclick=tutorial;
  document.getElementById('save-menu').onclick=openSaveDialog;
  resume.onclick=()=>{if(saved)open(saved.chapter,saved.pool,saved.levelId,true)};
  window.addEventListener('hashchange',fromHash);
  window.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.target?.closest?.('input,textarea,select,[contenteditable]'))return;
    if(e.code==='Space'&&e.target?.closest?.('button,a,summary'))return;
    const key=keyMap[e.code];if(!key||key==='E'&&current?.n!==3)return;
    e.preventDefault();if(!e.repeat||key.length===1)send(key);
  });
  if('serviceWorker' in navigator&&location.protocol.startsWith('http')){
    navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
  }
  fromHash();
})();
