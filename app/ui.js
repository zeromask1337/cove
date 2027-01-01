(function () {
'use strict';
const screen = document.getElementById('tv');
const status = document.getElementById('status');
const bytes = Uint8Array.from(atob(window.coveWasm),c=>c.charCodeAt(0));
const controls = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
if (controls.__wasm_call_ctors) controls.__wasm_call_ctors();

// Local examples. File data and timestamps are fictional. No network calls.
const videos = [
  ['bay','After Hours','mkv',2532,1028,'4K','3.8 GB',2025],
  ['summit','Above the Clouds','mp4',3107,0,'4K','4.1 GB',2026],
  ['dune','Desert Roads','mp4',1224,0,'1080p','980 MB',2024],
  ['surf','Pacific Break','mov',754,271,'4K','1.6 GB',2026],
  ['green','The Highlands','mkv',3701,0,'4K','5.2 GB',2025],
  ['night','Tokyo Lights','mp4',1120,0,'1080p','810 MB',2025]
].map(([id,title,ext,seconds,at,quality,size,year],rank)=>
  ({id,title,ext,seconds,at,quality,size,year,rank,video:true,filename:title+'.'+ext}));
const photos = [
  ['cliff','Across the lake',8,'5.6 MB'],['car','Pine forest',9,'4.1 MB'],
  ['hike','Along the ridge',10,'6.3 MB'],['ice','The jetty',11,'4.7 MB'],
  ['camper','Base camp',12,'3.6 MB'],['river','Last light',13,'4.2 MB']
].map(([id,title,day,size],rank)=>({id,title,day,size,rank,ext:'jpg',
  video:false,filename:'DSC_0'+(461+rank)+'.jpg',quality:'4032 × 3024',year:2026}));
const files = videos.concat(photos);
const file = id => files.find(x=>x.id===id);
const favorites = new Set(['green','cliff','river']);
const symbols = {
  drive:'<path d="M5 4h14l3 11v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-4zM2 14h20M6 17h1m3 0h1"/>',
  heart:'<path d="M12 21 3.2 12.1C-2 6.1 6.5-1.6 12 5.7 17.5-1.6 26 6.1 20.8 12.1Z"/>',
  play:'<path fill="currentColor" stroke="none" d="M5 3.4a1.1 1.1 0 0 1 1.7-.9l14 8.6a1.1 1.1 0 0 1 0 1.8l-14 8.6a1.1 1.1 0 0 1-1.7-.9Z"/>',
  pause:'<path stroke-width="4.4" d="M7.5 5v14m9-14v14"/>',
  next:'<path fill="currentColor" stroke="none" d="M4 3l13 9-13 9Z"/><path d="M19 4v16"/>',
  prev:'<path fill="currentColor" stroke="none" d="M20 3 7 12l13 9Z"/><path d="M5 4v16"/>',
  back:'<path d="m8 4-6 6 6 6M3 10h13a5 5 0 0 1 0 10h-3"/>',
  right:'<path d="m9 5 7 7-7 7"/>',
  left:'<path d="m15 5-7 7 7 7"/>',
  down:'<path d="m5 9 7 7 7-7"/>',
  photo:'<rect x="2" y="3" width="20" height="18" rx="3"/><circle cx="8" cy="9" r="2"/><path d="m6 20 10-10 6 6"/>',
  reset:'<path d="M3 4v6h6M3 10a9 9 0 1 1 1.5 7"/>',
  turn:'<path d="M21 4v6h-6m6 0a9 9 0 1 0-1.5 7"/>',
  zoom:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/>',
};
const icon=(key,fill=false)=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="${fill?'currentColor':'none'}" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${symbols[key]}</svg>`;
const logo=`<svg viewBox="0 0 44 38" class="mark" aria-hidden="true"><path fill="currentColor" d="M1 17C1 7 9 0 19 0h4c4 0 6 4 3 7L13 20c-4 4-12 4-12-3Z"/><path fill="currentColor" d="M3 28c6 0 10-2 14-6L31 8c2-2 5-2 7 0l4 4c2 2 1 5-1 6L23 34c-6 5-15 4-20-6Z"/></svg>Cove`;
const textTime=n=>[Math.floor(n/3600),Math.floor(n/60)%60,n%60].slice(n>=3600?0:1).map((x,i)=>i?String(x).padStart(2,'0'):x).join(':');
const img=(item,cls='')=>`<img draggable="false" alt="" class="${cls}" src="${window.coveImages?.[item.id] || 'media/'+(item.id)+'.webp'}">`;
const kind=t=>t.video?'video':'photo';
const position=t=>t.video?controls.resume_at(t.at,t.seconds):0;
const point=t=>Math.round(position(t)/t.seconds*1000)/10;
const progress=t=>`<div class="line"><i style="width:${point(t)}%"></i></div>`;
const specs=items=>`<div class="specs">${items.map(x=>`<span>${x}</span>`).join('')}</div>`;
const sectionItems = group => group === 'stars'
  ? files.filter(f => favorites.has(f.id))
  : group === 'photos' ? photos : videos;
const state = {group:'videos', picked:videos[0].id, focus:'open', back:null};
let viewer=null, timer=0, hideTools=0, rows=[], arrows={}, selection=[];

function button(id,content,cls='',label='',extra='') {
  return `<button type="button" data-action="${id}" class="${cls}${id===state.focus?' active':''}" ${label?'aria-label="'+label+'"':''} ${extra}>${content}</button>`;
}
const brand=()=>button('brand',logo,'brand','Cove home');
const fav=t=>button('fav',icon('heart',favorites.has(t.id)),'round'+(favorites.has(t.id)?' liked':''),favorites.has(t.id)?'Remove from favorites':'Add to favorites',`aria-pressed="${favorites.has(t.id)}"`);
const actionLabel=t=>position(t)?'Resume '+textTime(position(t)):t.video?'Play video':'View photo';
function actions(t){
  return button('open',icon(t.video?'play':'photo')+actionLabel(t),'primary')+
    (position(t)?button('restart',icon('reset')+'Start over','restart','Start over'):'')+fav(t);
}
const actionIds=t=>['open',...(position(t)?['restart']:[]),'fav'];
const source=()=>`<span class="source">${icon('drive')}Toshiba<span>via Keenetic · Demo</span></span>`;
const rowKeys=list=>list.map(t=>'file-'+t.id);
function tabs(groupList) {
  return `<nav>${groupList.map(g=>button('nav-'+g,g==='photos'?'Photos':g==='stars'?'Favorites':'Videos',g===state.group?'current':'')).join('')}</nav>`;
}
function buildCinema(list,t){
  const types=['videos','photos','stars'];
  const options=actionIds(t);
  const shelf=list.filter(item=>item!==t);
  const keys=rowKeys(shelf);
  rows=[['brand',...types.map(g=>'nav-'+g)],options,...(keys.length?[keys]:[])];
  for(const k of options) arrows[k]={down:keys[0]||k,up:'nav-'+state.group};
  for(const k of keys) arrows[k]={up:'open'};
  const detail=t.video?[t.year,t.quality,Math.round(t.seconds/60)+' min',...(position(t)?[Math.ceil((t.seconds-t.at)/60)+' min left']:[])]:['Alpine summer',t.day+' Aug 2026',t.quality];
  return `<div class="scene">${img(t)}</div><header>${brand()}${tabs(types)}<div class="spacer"></div>${source()}</header>
    <section class="hero"><div class="kicker"><i></i>${position(t)?'Continue watching':t.video?'From your library':'Featured photo'}</div>
    <h1>${t.title}</h1>${specs(detail)}<div class="actions">${actions(t)}</div></section>
    ${shelf.length?`<section class="shelf"><h2>${state.group==='stars'?'More favorites':state.group==='videos'?'More videos':'More photos'}</h2><div class="shelfrow">
    ${shelf.map(item=>button('file-'+item.id,`<div class="poster">${img(item)}${item.video?'<span class="timing">'+textTime(item.seconds)+'</span>':''}${position(item)?progress(item):''}</div><strong>${item.title}</strong>`,'tile',item.title)).join('')}</div></section>`:''}`;
}
function buildViewer(){
  const {item,sequence,playing,rotation,zoom}=viewer;
  const isVideo=item.video;
  const seq=sequence.length>1;
  const pager=(inc)=>button(inc?'next':'prev',icon(inc?'next':'prev'),'round',inc?'Next file':'Previous file');
  const keys=['leave',...(seq?['prev']:[]),'toggle',...(seq?['next']:[]),...(isVideo?['fromstart']:['rotate','zoom']),'fav'];
  rows=[keys];
  let central=button('toggle',icon(playing?'pause':'play')+(playing?'Pause':isVideo?'Play':'Slideshow'),'primary');
  if(isVideo) {
    central=button('jumpback','−10s','skip','Back ten seconds')+central+button('jumpforward','+10s','skip','Forward ten seconds');
    keys.splice(keys.indexOf('toggle'),1,'jumpback','toggle','jumpforward');
  }
  if(viewer.quick) {
    rows=[['quick'],['more']];
    const quickKeys=isVideo?['jumpback','jumpforward']:['prev','next'];
    central=button(quickKeys[0],icon('left')+(isVideo?'10 s':'Previous'),'ghost')+
      button('quick',icon(playing?'pause':'play')+(playing?'Pause':isVideo?'Play':'Slideshow'),'primary')+
      button(quickKeys[1],(isVideo?'10 s':'Next')+icon('right'),'ghost');
    central=button('leave',icon('back'),'round','Back to library')+central+button('more',icon('down')+'Controls','ghost');
  }
  return `<div class="viewpicture ${isVideo?'film':''}" style="--angle:${rotation}deg;--zoom:${zoom*(rotation%180?0.57:1)}">${img(item)}</div>
    <div class="viewerinfo"><div><div class="kicker">${isVideo?'Video preview · Still frame':item.filename}</div><h1>${item.title}</h1></div>
      <span>${sequence.indexOf(item)+1} / ${sequence.length}</span></div>
    <section class="transport">
      ${isVideo?`<div class="timebar"><span id="elapsed">${textTime(item.at)}</span><div class="line"><i style="width:${item.at*100/item.seconds}%"></i></div><span>${textTime(item.seconds)}</span></div>`:''}
      <div class="actions">${viewer.quick?central:
        button('leave',icon('back'),'round','Back to library')+(seq?pager(false):'')+central+(seq?pager(true):'')+
        (isVideo?button('fromstart',icon('reset'),'round','Start over'):button('rotate',icon('turn'),'round','Rotate clockwise')+button('zoom',icon('zoom'),'round','Change magnification'))+
        fav(item)}</div>
    </section>`;
}
function empty(){
  rows=[['all']];
  return `<div class="empty">${icon('heart')}<h1>No favorites yet</h1><p>Choose the heart on a video or photo to find it here.</p>${button('all',icon('back')+'Back to library','primary')}</div>`;
}
function draw(){
  rows=[]; arrows={};
  selection=sectionItems(state.group);
  const picked=selection.find(t=>t.id===state.picked)||selection[0];
  const page=Math.max(0,Math.floor(selection.indexOf(picked)/6));
  const list=selection.slice(page*6,page*6+6);
  if(picked) state.picked=picked.id;
  screen.className='cinema'+(viewer?' viewer':'');
  if(viewer?.quick && viewer.playing && !viewer.item.video) screen.classList.add('sliding');
  let body=viewer?buildViewer():!picked?empty():buildCinema(list,picked);
  if(!viewer && selection.length>6) {
    const more=page?'Previous 6':'More favorites';
    body+=button('page',more+icon(page?'left':'right'),'morepage');
    rows[0].push('page');
  }
  const valid=rows.flat();
  if(!valid.includes(state.focus)) {
    const key='file-'+state.picked;
    state.focus=valid.includes(key)?key:valid.includes('open')?'open':valid[0];
  }
  screen.innerHTML=body;
  for(const b of screen.querySelectorAll('[data-action]')) {
    b.classList.toggle('active',b.dataset.action===state.focus);
  }
  screen.querySelector('.active')?.focus({preventScroll:true});
}
function focus(key){
  if (!key || key===state.focus) return;
  const target=Array.from(screen.querySelectorAll('button:not(:disabled)')).find(b=>b.dataset.action===key);
  if(!target) return;
  state.focus=key;
  screen.querySelector('.active')?.classList.remove('active');
  target.classList.add('active');
  target.focus({preventScroll:true});
}
function navigate(dir){
  if(viewer && viewer.quick){
    if(dir==='down'){ viewer.quick=false;state.focus='toggle';return draw(); }
    if(dir==='up')return;
    if(viewer.item.video) return updateTime(dir==='left'?-10:10);
    return adjacent(dir==='left'?-1:1);
  }
  if(viewer && dir==='up'){
    viewer.quick=true;state.focus='quick';return draw();
  }
  const at=state.focus;
  if(arrows[at]?.[dir]) return focus(arrows[at][dir]);
  const row=rows.findIndex(r=>r.includes(at));
  if(row<0) return;
  const col=rows[row].indexOf(at);
  if(dir==='left'||dir==='right'){
    const next=controls.step(col,dir==='left'?-1:1,rows[row].length,0);
    focus(rows[row][next]);
  }else{
    const next=controls.step(row,dir==='up'?-1:1,rows.length,0);
    focus(rows[next][Math.min(col,rows[next].length-1)]);
  }
}
function stopTimer(){ clearInterval(timer); timer=0; }
function updateTime(delta){
  const t=viewer.item;
  t.at=controls.seek(t.at,delta,t.seconds);
  if(t.at===t.seconds) { viewer.playing=false; stopTimer(); draw(); return; }
  screen.querySelector('#elapsed').textContent=textTime(t.at);
  screen.querySelector('.timebar i').style.width=t.at/t.seconds*100+'%';
}
function syncTimer(){
  stopTimer();
  if(viewer?.playing){
    if(viewer.item.video) timer=setInterval(()=>updateTime(1),1000);
    else timer=setInterval(()=>adjacent(1),4000);
  }
}
function adjacent(delta){
  const seq=viewer.sequence;
  const i=seq.indexOf(viewer.item);
  viewer.item=seq[controls.step(i,delta,seq.length,1)];
  viewer.rotation=0;viewer.zoom=1;
  if(viewer.item.video) viewer.item.at=position(viewer.item);
  draw();syncTimer();
}
function viewItem(t,fromStart=false){
  if(t.video) t.at=fromStart?0:position(t);
  const sequence=selection.filter(f=>kind(f)===kind(t));
  viewer={item:t,sequence,rotation:0,zoom:1,quick:true,playing:t.video,returnTo:state.focus,origin:t.id};
  state.focus='quick';draw();syncTimer();
}
function go(group,chosen){
  if(group==='stars' && state.group!=='stars') state.back={group:state.group,picked:state.picked,focus:'open'};
  state.group=group;
  state.picked=chosen||sectionItems(group)[0]?.id||'';
  state.focus='open';
  draw();
}
function back(){
  if(viewer){
    stopTimer();const {item,origin,returnTo}=viewer;viewer=null;
    if(returnTo==='open'||returnTo==='restart') state.picked=item.id;
    state.focus=item.id===origin?returnTo:'open';
    return draw();
  }
  if(state.group==='stars' && state.back){
    Object.assign(state,state.back);state.back=null;return draw();
  }
  if(state.group!=='videos') return go('videos');
  focus('open');
}
function activate(id){
  state.focus=id;
  if(id==='fav'){
    const t=viewer?viewer.item:file(state.picked);
    if(favorites.has(t.id)) favorites.delete(t.id);else favorites.add(t.id);
    status.textContent=t.title+(favorites.has(t.id)?' added to favorites':' removed from favorites');
    return draw();
  }
  if(viewer){
    if(id==='leave') return back();
    if(id==='more'){viewer.quick=false;state.focus='toggle';return draw();}
    if(viewer.quick) state.focus='quick';
    if(id==='next'||id==='prev') return adjacent(id==='next'?1:-1);
    if(id==='toggle'||id==='quick'){
      if(viewer.item.video && viewer.item.at===viewer.item.seconds) viewer.item.at=0;
      viewer.playing=!viewer.playing;
    }
    if(id==='fromstart'){viewer.item.at=0;viewer.playing=true;}
    if(id==='jumpback'||id==='jumpforward') updateTime(id==='jumpback'?-10:10);
    if(id==='rotate') {viewer.rotation=(viewer.rotation+90)%360;viewer.playing=false;}
    if(id==='zoom') {viewer.zoom=viewer.zoom===1?1.5:viewer.zoom===1.5?2:1;viewer.playing=false;}
    draw();syncTimer();return;
  }
  if(id==='brand')return go('videos');
  if(id==='all')return back();
  if(id==='page')return go('stars',selection[selection.indexOf(file(state.picked))>=6?0:6].id);
  if(id.startsWith('nav-'))return go(id.slice(4));
  const chosen=selection.find(x=>x.id===state.picked);
  if(id==='open'||id==='restart')return viewItem(chosen,id==='restart');
  if(id.startsWith('file-')){
    const t=selection.find(i=>i.id===id.slice(5));
    return viewItem(t);
  }
}
screen.addEventListener('pointermove',()=>{
  if(!viewer || !screen.classList.contains('sliding'))return;
  screen.classList.add('show-tools');
  clearTimeout(hideTools);
  hideTools=setTimeout(()=>screen.classList.remove('show-tools'),2100);
});
screen.addEventListener('click',e=>{
  const b=e.target.closest('[data-action]');
  if(b && !b.disabled) activate(b.dataset.action);
});
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey) return;
  if(e.key==='Tab') return;
  const isBack=e.key==='Escape'||e.key==='Backspace'||e.keyCode===461||e.key==='GoBack';
  if(isBack){e.preventDefault();if(!e.repeat)back();return;}
  if(e.key.startsWith('Arrow')){
    e.preventDefault();
    navigate(e.key.slice(5).toLowerCase());return;
  }
  if(e.key==='Enter'||e.key===' '||e.keyCode===13){
    e.preventDefault();
    if(!e.repeat)activate(e.target.closest?.('[data-action]')?.dataset.action || state.focus);
  }
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&viewer?.playing){viewer.playing=false;stopTimer();draw();}
});
draw();
})();
