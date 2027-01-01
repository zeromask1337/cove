(function () {
'use strict';
const screen = document.getElementById('tv');
const ui = document.getElementById('ui');
const status = document.getElementById('status');
const bytes = Uint8Array.from(atob(window.coveWasm),c=>c.charCodeAt(0));
const controls = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
if (controls.__wasm_call_ctors) controls.__wasm_call_ctors();

const library = window.coveSource;
const videos = library.list(library.folders.videos).filter(t=>t.type==='video');
const photos = library.list(library.folders.photos).filter(t=>t.type==='photo');
const files = videos.concat(photos);
const file = id => files.find(x=>x.id===id);
const favorites = new Set(library.favorites);
const helper = document.querySelector('meta[name=cove-control]')?.content;
let network=null, lastNetwork=null, picker=null;
let address='', mode='description';
const symbols = {
  folder:'<path d="M2 7V5a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1zM2 9h20"/>',
  video:'<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m10 9 5 3-5 3z"/>',
  network:'<rect x="7" y="2" width="10" height="6" rx="1"/><path d="M12 8v4M5 16v-4h14v4"/><rect x="1" y="16" width="8" height="6" rx="1"/><rect x="15" y="16" width="8" height="6" rx="1"/>',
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
const textTime=n=>[Math.floor(n/3600),Math.floor(n/60)%60,Math.floor(n%60)].slice(n>=3600?0:1).map((x,i)=>i?String(x).padStart(2,'0'):x).join(':');
const duration=n=>n<60?Math.ceil(n)+' sec':Math.ceil(n/60)+' min';
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const img=url=>url?`<img draggable="false" alt="" src="${escape(url)}">`:'';
const position=t=>t.type==='video'?window.CovePlayback.start(controls,t):0;
const point=t=>Math.round(position(t)/t.seconds*1000)/10;
const progress=t=>`<div class="line"><i style="width:${point(t)}%"></i></div>`;
const specs=items=>`<div class="specs">${items.map(x=>`<span>${escape(x)}</span>`).join('')}</div>`;
const sectionItems = group => group === 'stars'
  ? files.filter(f => favorites.has(f.id))
  : group === 'photos' ? photos : videos;
const state = {group:'videos', picked:videos[0].id, focus:'open', back:null};
let viewer=null, slideshow=0, hideTools=0, rows=[], arrows={}, selection=[];

function button(id,content,cls='',label='',extra='') {
  return `<button type="button" data-action="${escape(id)}" class="${cls}${id===state.focus?' active':''}" ${label?'aria-label="'+escape(label)+'"':''} ${extra}>${content}</button>`;
}
const brand=()=>button('brand',logo,'brand','Cove home');
const liked=t=>(network?network.favorites:favorites).has(t.id);
const fav=t=>button('fav',icon('heart',liked(t)),'round'+(liked(t)?' liked':''),liked(t)?'Remove from favorites':'Add to favorites',`aria-pressed="${liked(t)}"`);
const actionLabel=t=>position(t)?'Resume '+textTime(position(t)):t.type==='video'?'Play video':'View photo';
function actions(t){
  if(t.type==='folder') return button('open',icon('folder')+'Open folder','primary');
  return button('open',icon(t.type==='video'?'play':'photo')+actionLabel(t),'primary')+
    (position(t)?button('restart',icon('reset')+'Start over','restart','Start over'):'')+fav(t);
}
const actionIds=t=>t.type==='folder'?['open']:['open',...(position(t)?['restart']:[]),'fav'];
const source=()=>button('source',icon(network?'network':'drive')+escape(library.name)+
  '<span>'+(network?'via Keenetic · DLNA':escape(library.detail))+'</span>'+icon('down'),'source','Change source');
const rowKeys=list=>list.map(t=>'file-'+t.id);
function tabs(groupList,group=state.group) {
  const labels={folders:'Folders',photos:'Photos',videos:'Videos',stars:'Favorites'};
  return `<nav>${groupList.map(g=>button('nav-'+g,labels[g],g===group?'current':'')).join('')}</nav>`;
}
function buildCinema(list,t){
  const types=['videos','photos','stars'];
  const options=actionIds(t);
  const shelf=list.filter(item=>item!==t);
  const keys=rowKeys(shelf);
  rows=[['brand',...types.map(g=>'nav-'+g),'source'],options,...(keys.length?[keys]:[])];
  for(const k of options) arrows[k]={down:keys[0]||k,up:'nav-'+state.group};
  for(const k of keys) arrows[k]={up:'open'};
  const detail=t.type==='video'?[t.year,t.quality,duration(t.seconds),...(position(t)?[duration(t.seconds-t.at)+' left']:[]),t.description]:['Alpine summer',t.day+' Aug '+t.year,t.quality];
  return `<div class="scene">${img(t.poster)}</div><header>${brand()}${tabs(types)}<div class="spacer"></div>${source()}</header>
    <section class="hero"><div class="kicker"><i></i>${position(t)?'Continue watching':t.type==='video'?'From your library':'Featured photo'}</div>
    <h1>${escape(t.title)}</h1>${specs(detail.filter(Boolean))}<div class="actions">${actions(t)}</div></section>
    ${shelf.length?`<section class="shelf"><h2>${state.group==='stars'?'More favorites':state.group==='videos'?'More videos':'More photos'}</h2><div class="shelfrow">
    ${shelf.map(item=>button('file-'+item.id,`<div class="poster">${img(item.poster)}${item.type==='video'?'<span class="timing">'+textTime(item.seconds)+'</span>':''}${position(item)?progress(item):''}</div><strong>${escape(item.title)}</strong>`,'tile',item.title)).join('')}</div></section>`:''}`;
}
function buildPicker(){
  const scene = '<div class="scene">'+img(videos[0].poster)+'</div>';
  if(picker.edit) {
    rows=[['address'],['connect','mode','cancel']];
    const description=mode==='description';
    return scene+`<section class="chooser"><div class="kicker"><i></i>Toshiba via Keenetic</div>
      <h1>Connect to DLNA</h1>
      <label for="server">${description?'Device description URL':'ContentDirectory control URL · version 1'}</label>
      <input id="server" data-action="address" type="url" autocomplete="off" spellcheck="false"
        placeholder="http://server:port/${description?'rootDesc.xml':'ctl/ContentDir'}" value="${escape(address)}">
      <p${picker.error?' role="alert"':''}>${escape(picker.error || (description?
        'Use the media server’s UPnP location. No login is needed.':
        'Use the full controlURL from the server’s ContentDirectory service.'))}</p>
      <div class="actions">${button('connect',icon('network')+'Connect','primary')}
        ${button('mode',description?'Use control URL':'Use description URL','ghost')}
        ${button('cancel','Back','ghost')}</div></section>`;
  }
  rows=[['network'],['demo'],['cancel']];
  const choice=(key,symbol,title,detail,selected)=>button(key,icon(symbol)+
    `<span><strong>${title}</strong><small>${detail}</small></span>`+
    (selected?'<em>Current</em>':'')+icon('right'),'choice');
  return scene+`<section class="chooser"><div class="kicker"><i></i>Cove</div>
    <h1>Choose a source</h1>
    ${choice('network','network','Toshiba via Keenetic',helper?'Home network · Cove helper':'Home network · DLNA',network)}
    ${choice('demo','drive','Offline demo','Sample videos and photos',!network)}
    <div class="actions">${button('cancel',icon('back')+'Back','ghost')}</div></section>`;
}

function folderFocus(){
  if(!network || picker || viewer) return;
  const {pending,current}=network;
  state.focus=pending?(pending.error?'browse-retry':'up'):
    current.index>=0?'row-'+current.index:current.page.next!=null?'nextpage':'up';
  draw();
}

function buildFolders(){
  const {pending,current:f}=network;
  const path=network.path;
  const crumb=path.slice(-3).map(escape).join(' / ');
  const up=button('up',icon('back')+'Back','up');
  if(pending){
    rows=[['up',...(pending.error?['browse-retry','source']:[])]];
    return `<section class="empty directory-note">
      <div class="kicker">${escape(path[path.length-1])}</div>
      <h1 role="status">${pending.error?'Couldn’t open this folder':'Loading folder…'}</h1>
      ${pending.error?'<p role="alert">'+escape(pending.error)+'</p>':''}
      <div class="actions">${up}${pending.error?button('browse-retry',icon('reset')+'Retry','primary')+
        button('source','Change source','ghost'):''}</div></section>`;
  }
  const {page,group,index}=f;
  const types=['folders','videos','photos','stars'];
  const header=['brand',...types.map(g=>'nav-'+g),'source'];
  const pages=[];
  let paging='';
  if(page.start) {
    pages.push('prevpage');
    paging+=button('prevpage',icon('left')+'Previous','page-link');
  }
  if(page.next!=null) {
    pages.push('nextpage');
    paging+=button('nextpage','Next page'+icon('right'),'page-link');
  }
  const range=page.returned?(page.start+1)+'–'+(page.start+page.returned)+(page.total?' of '+page.total:''):'';
  const filtering=group==='videos'||group==='photos';
  const title=`<header>${brand()}${tabs(types,group)}<div class="spacer"></div>${source()}</header>
    <div class="directory-path">${up}<strong dir="auto">${escape(path.length>3?'… / ':'')}${crumb}</strong>
      <span>${filtering?'Filtered page · ':''}${range}</span></div>`;
  const footer=`<div class="pages">${paging}</div>`;
  rows=[header,['up']];
  arrows.up={up:'nav-'+group};
  if(!selection.length){
    const reset=filtering || network.inFavorites;
    const message=network.inFavorites?'No network favorites yet':!page.returned?
      (page.start?'End of this folder':'This folder is empty'):filtering?'No '+group+' on this page':'No videos, photos or folders on this page';
    if(reset) rows.push(['show-all']);
    if(pages.length) rows.push(pages);
    return title+`<section class="empty directory-note"><div>${icon(network.inFavorites?'heart':'folder')}</div>
      <h1 role="status">${escape(message)}</h1>
      ${reset?button('show-all',icon('folder')+'Show folders','primary'):''}</section>`+footer;
  }
  const t=selection[index];
  const options=actionIds(t);
  const keys=selection.map((_,i)=>'row-'+i);
  const picked=keys[index];
  rows.push(...keys.map(k=>[k]),options);
  if(pages.length) rows.push(pages);
  arrows.up.down=picked;
  for(const key of keys) arrows[key]={left:'open',right:pages[pages.length-1]||key};
  const last=keys[keys.length-1];
  arrows[last].down=pages[0]||last;
  for(const key of options) arrows[key]={up:'up',down:pages[0]||picked};
  arrows[options[options.length-1]].right=picked;
  for(const key of pages) arrows[key]={up:picked};
  const info=item=>item.type==='folder'?(item.count==null?'Folder':item.count+' item'+(item.count===1?'':'s')):
    item.type==='photo'?'Photo':item.seconds?textTime(item.seconds):'Video';
  const detail=[info(t),t.quality,position(t)?duration(t.seconds-t.at)+' left':''].filter(Boolean);
  return `<div class="scene network-art">${img(t.poster)}</div>${title}
    <section class="feature"><div class="kicker">${icon(t.type)}${t.type==='folder'?'Folder':position(t)?'Continue watching':t.type}</div>
      <h1 dir="auto">${escape(t.title)}</h1>${specs(detail)}
      <div class="actions">${actions(t)}</div></section>
    <section class="listing" aria-label="Folder contents">${selection.map((item,i)=>button(keys[i],
      icon(item.type)+'<strong dir="auto">'+escape(item.title)+'</strong><span>'+info(item)+'</span>',
      'entry'+(i===index?' selected':''),item.title)).join('')}</section>${footer}`;
}

function failure(item,player){
  rows=[['retry',...(player.canRestart?['fromstart']:[]),'leave']];
  return `<div class="scene">${img(item.poster)}</div>
    <div class="empty failure"><div class="kicker">Playback stopped</div>
      <h1>${escape(item.title)}</h1><p role="alert">${escape(player.error)}</p>
      <div class="actions">
        ${button('retry',icon('reset')+'Retry','primary')}
        ${player.canRestart?button('fromstart','Start over','ghost'):''}
        ${button('leave',icon('back')+'Back to library','ghost')}
      </div>
    </div>`;
}
function playLabel(){
  const {player,sliding}=viewer;
  if(!player && viewer.sequence.length===1) return icon('zoom')+'Zoom';
  if(player?.playing || sliding) return icon('pause')+'Pause';
  return icon('play')+(player?'Play':'Slideshow');
}
function buildViewer(){
  const {item,sequence,player,rotation,zoom}=viewer;
  if(player?.error) return failure(item,player);
  if(viewer.error) return failure(item,viewer);
  const isVideo=!!player;
  const seq=sequence.length>1;
  const pager=(inc)=>button(inc?'next':'prev',icon(inc?'next':'prev'),'round',inc?'Next file':'Previous file');
  const keys=['leave',...(seq?['prev']:[]),'toggle',...(seq?['next']:[]),...(isVideo?['fromstart']:seq?['rotate','zoom']:['rotate']),'fav'];
  rows=[keys];
  let central=button('toggle',playLabel(),'primary');
  if(isVideo) {
    central=button('jumpback','−10s','skip','Back ten seconds')+central+button('jumpforward','+10s','skip','Forward ten seconds');
    keys.splice(keys.indexOf('toggle'),1,'jumpback','toggle','jumpforward');
  }
  if(viewer.quick) {
    rows=[['quick'],['more']];
    const quickKeys=isVideo?['jumpback','jumpforward']:['prev','next'];
    central=!seq && !isVideo?button('quick',playLabel(),'primary'):
      button(quickKeys[0],icon('left')+(isVideo?'10 s':'Previous'),'ghost')+
      button('quick',playLabel(),'primary')+
      button(quickKeys[1],(isVideo?'10 s':'Next')+icon('right'),'ghost');
    central=button('leave',icon('back'),'round','Back to library')+central+button('more',icon('down')+'Controls','ghost');
  }
  const info=[item.description,item.filename].filter(Boolean).join(' · ');
  return `<div class="viewpicture" style="--angle:${rotation}deg;--zoom:${zoom*(rotation%180?0.57:1)}"></div>
    <div class="viewerinfo"><div><div class="kicker">${escape(info)}</div><h1>${escape(item.title)}</h1></div>
      <span>${sequence.indexOf(item)+1} / ${sequence.length}</span></div>
    <section class="transport">
      ${isVideo?`<p class="notice" role="status">${player.notice}</p>
        <div class="timebar"><span id="elapsed"></span><div class="line"><i></i></div><span id="duration"></span></div>`:
        '<p class="notice" role="status">'+(viewer.loading?'Loading photo…':'')+'</p>'}
      <div class="actions">${viewer.quick?central:
        button('leave',icon('back'),'round','Back to library')+(seq?pager(false):'')+central+(seq?pager(true):'')+
        (isVideo?button('fromstart',icon('reset'),'round','Start over'):button('rotate',icon('turn'),'round','Rotate clockwise')+(seq?button('zoom',icon('zoom'),'round','Change magnification'):''))+
        fav(item)}</div>
    </section>`;
}
function empty(){
  rows=[['all']];
  return `<div class="empty">${icon('heart')}<h1>No favorites yet</h1><p>Choose the heart on a video or photo to find it here.</p>${button('all',icon('back')+'Back to library','primary')}</div>`;
}
function demo(){
  const picked=selection.find(t=>t.id===state.picked)||selection[0];
  const page=Math.max(0,Math.floor(selection.indexOf(picked)/6));
  const list=selection.slice(page*6,page*6+6);
  if(picked) state.picked=picked.id;
  let body=!picked?empty():buildCinema(list,picked);
  if(selection.length>6) {
    const more=page?'Previous 6':'More favorites';
    body+=button('page',more+icon(page?'left':'right'),'morepage');
    rows[0].push('page');
  }
  return body;
}
// Keep distinguishing suffixes (an episode number or extension) on screen.
// The list's accessible label and the original media record retain the name.
function fitTitle(heading){
  if(!heading || heading.scrollHeight<=heading.clientHeight+1) return;
  const name=Array.from(heading.textContent);
  heading.setAttribute('aria-label',heading.textContent);
  let low=1, high=Math.min(name.length-1,120);
  function shorten(n){
    const tail=Math.ceil(n/3);
    heading.textContent=name.slice(0,n-tail).join('')+'…'+name.slice(-tail).join('');
  }
  while(low<high){
    const size=Math.ceil((low+high)/2);
    shorten(size);
    if(heading.scrollHeight>heading.clientHeight+1) high=size-1;
    else low=size;
  }
  shorten(low);
}
function draw(){
  rows=[]; arrows={};
  selection=network?network.items:sectionItems(state.group);
  screen.className='cinema'+(viewer?' viewer':network && !picker?' directory':'');
  if(viewer?.quick && viewer.sliding && !viewer.loading) screen.classList.add('sliding');
  const body=viewer?buildViewer():picker?buildPicker():network?buildFolders():demo();
  const valid=rows.flat();
  if(!valid.includes(state.focus)) {
    const key='file-'+state.picked;
    state.focus=valid.includes(key)?key:valid.includes('open')?'open':valid[0];
  }
  // Only replace the overlay. The active video and decoder stay mounted.
  ui.innerHTML=body;
  if(network) fitTitle(ui.querySelector('.feature h1,.viewerinfo h1'));
  if(viewer?.image && !viewer.error) ui.querySelector('.viewpicture').append(viewer.image);
  for(const b of screen.querySelectorAll('[data-action]')) {
    b.classList.toggle('active',b.dataset.action===state.focus);
  }
  screen.querySelector('.active')?.focus({preventScroll:true});
  if(viewer?.player && !viewer.player.error) refreshVideo();
  // The TV browser can send a history traversal instead of key code 461.
  // Keep a single Back target. Catalog IDs and titles stay out of history.
  if(location.protocol.startsWith('http') && !history.state?.cove &&
     (picker || network || viewer || state.group!=='videos')) history.pushState({cove:true},'');
}
function focus(key){
  if (!key || key===state.focus) return;
  const target=Array.from(screen.querySelectorAll('[data-action]:not(:disabled)')).find(b=>b.dataset.action===key);
  if(!target) return;
  state.focus=key;
  if(key.startsWith('row-')) {
    network.select(Number(key.slice(4)));
    return draw();
  }
  screen.querySelector('.active')?.classList.remove('active');
  target.classList.add('active');
  target.focus({preventScroll:true});
}
function navigate(dir){
  if(viewer && viewer.quick){
    if(dir==='down'){ viewer.quick=false;state.focus='toggle';return draw(); }
    if(dir==='up')return;
    if(viewer.player) return viewer.player.jump(dir==='left'?-1:1);
    return adjacent(dir==='left'?-1:1);
  }
  if(viewer && !viewer.player?.error && !viewer.error && dir==='up'){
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
function updateTime(){
  const {player,item}=viewer;
  if(player.error) return;
  const at=player.elapsed;
  ui.querySelector('#elapsed').textContent=textTime(at);
  ui.querySelector('#duration').textContent=item.seconds?textTime(item.seconds):'–:––';
  ui.querySelector('.timebar i').style.width=(item.seconds?at/item.seconds*100:0)+'%';
}
function refreshVideo(){
  const {player,quick}=viewer;
  if(player.error){
    viewer.quick=false;
    state.focus='retry';
    return draw();
  }
  ui.querySelector('.transport .primary').innerHTML=playLabel();
  ui.querySelector('.notice').textContent=player.notice;
  screen.classList.toggle('sliding',quick && player.playing && !player.notice);
  revealControls();
  updateTime();
}
function syncSlideshow(){
  clearInterval(slideshow);
  if(viewer.sliding && !viewer.loading) slideshow=setInterval(()=>adjacent(1),4000);
}
function loadVideo(fromStart,autoplay){
  viewer.player?.close();
  network?.remember(viewer.item);
  viewer.player=new window.CovePlayback(viewer.item,controls,refreshVideo,updateTime);
  viewer.player.open(screen,fromStart,autoplay);
}
function loadPhoto(){
  const image=viewer.image=new Image();
  image.draggable=false;
  image.alt=viewer.item.title;
  viewer.error='';
  viewer.loading=true;
  syncSlideshow();
  image.onload=()=>{
    if(viewer?.image!==image) return;
    viewer.loading=false;
    ui.querySelector('.notice').textContent='';
    screen.classList.toggle('sliding',viewer.quick && viewer.sliding);
    syncSlideshow();
  };
  image.onerror=()=>{
    if(viewer?.image!==image) return;
    viewer.sliding=viewer.quick=viewer.loading=false;
    viewer.error='The photo is unavailable or its format is unsupported.';
    state.focus='retry';
    syncSlideshow();
    draw();
  };
  image.src=viewer.item.src;
}
function adjacent(delta){
  const seq=viewer.sequence;
  if(seq.length<2) return;
  const i=seq.indexOf(viewer.item);
  const autoplay=viewer.player?.playing;
  viewer.item=seq[controls.step(i,delta,seq.length,1)];
  viewer.rotation=0;viewer.zoom=1;
  if(viewer.player) loadVideo(false,autoplay);
  else loadPhoto();
  draw();
}
function viewItem(t,fromStart=false){
  const sequence=selection.filter(f=>f.type===t.type);
  viewer={item:t,sequence,rotation:0,zoom:1,quick:true,sliding:false,returnTo:state.focus};
  if(t.type==='video') loadVideo(fromStart,true);
  else loadPhoto();
  state.focus='quick';draw();
}
function go(group,chosen){
  if(group==='stars' && state.group!=='stars') state.back={group:state.group,picked:state.picked,focus:'open'};
  state.group=group;
  state.picked=chosen||sectionItems(group)[0]?.id||'';
  state.focus='open';
  draw();
}
function chooseSource(){
  picker={edit:false,error:''};
  state.focus='network';
  draw();
}
function choose(id){
  if(id==='cancel') return back();
  if(id==='address') return focus('address');
  if(id==='demo') {
    picker=null;
    network?.cancel();
    network=null;
    state.focus='open';
    return draw();
  }
  if(id==='mode'){
    mode=mode==='description'?'control':'description';
    picker.error='';
    state.focus='address';
    return draw();
  }
  if(id==='network' && !helper) {
    picker.edit=true;
    state.focus=address?'connect':'address';
    return draw();
  }
  let source;
  try { source=new window.CoveDLNA.Source(helper || address.trim(),helper?'helper':mode); }
  catch(error) {
    picker.error=error.message;
    state.focus='address';
    return draw();
  }
  picker=null;
  network?.cancel();
  if(lastNetwork?.source.url===source.url && lastNetwork.source.mode===source.mode &&
      lastNetwork.current.page) {
    network=lastNetwork;
    return network.restore();
  }
  network=lastNetwork=new window.CoveFolders(source,controls,folderFocus);
  network.load();
}
function activateFolder(id){
  if(id==='up') return back();
  if(id==='brand') return network.home();
  if(id==='browse-retry') return network.retry();
  if(id==='prevpage' || id==='nextpage') return network.turn(id==='nextpage');
  if(id==='show-all') return network.filter('folders');
  if(id.startsWith('nav-')) return network.filter(id.slice(4));
  if(id.startsWith('row-')) network.select(Number(id.slice(4)));
  const item=selection[network.current.index];
  if(item.type==='folder') return network.enter(item);
  viewItem(item,id==='restart');
}
function back(){
  if(viewer){
    clearInterval(slideshow);
    clearTimeout(hideTools);
    const {item,returnTo,player}=viewer;
    player?.close();
    viewer=null;
    if(network){
      const index=network.items.findIndex(t=>t.id===item.id);
      if(index>=0) network.select(index);
      if(returnTo.startsWith('row-') || network.current.index<0) return folderFocus();
      state.focus=returnTo;
      return draw();
    }
    if(returnTo==='open'||returnTo==='restart') state.picked=item.id;
    state.focus=returnTo;
    return draw();
  }
  if(picker) {
    if(picker.edit) return chooseSource();
    picker=null;
    state.focus='source';
    return draw();
  }
  if(network) {
    if(network.back()) return;
    network=null;
    return chooseSource();
  }
  if(state.group==='stars' && state.back){
    Object.assign(state,state.back);state.back=null;return draw();
  }
  if(state.group!=='videos') return go('videos');
  focus('open');
}
function activate(id){
  if(picker) return choose(id);
  state.focus=id;
  if(id==='fav'){
    const t=viewer?viewer.item:network?selection[network.current.index]:file(state.picked);
    if(network) network.favorite(t);
    else if(favorites.has(t.id)) favorites.delete(t.id);else favorites.add(t.id);
    status.textContent=t.title+(liked(t)?' added to favorites':' removed from favorites');
    return draw();
  }
  if(viewer){
    if(id==='leave') return back();
    if(id==='more'){viewer.quick=false;state.focus='toggle';return draw();}
    if(viewer.quick) state.focus='quick';
    if(id==='next'||id==='prev') return adjacent(id==='next'?1:-1);
    const {player}=viewer;
    if(player){
      if(player.error){
        viewer.quick=true;
        state.focus='quick';
        loadVideo(id==='fromstart',true);
      }else if(id==='toggle'||id==='quick') player.toggle();
      else if(id==='fromstart') player.restart();
      else if(id==='jumpback'||id==='jumpforward') player.jump(id==='jumpback'?-1:1);
      return draw();
    }
    if(id==='retry'){
      viewer.quick=true;
      state.focus='quick';
      loadPhoto();
    }
    if(id==='toggle'||id==='quick') {
      if(viewer.sequence.length===1) id='zoom';
      else viewer.sliding=!viewer.sliding;
    }
    if(id==='rotate') {viewer.rotation=(viewer.rotation+90)%360;viewer.sliding=false;}
    if(id==='zoom') {viewer.zoom=viewer.zoom===1?1.5:viewer.zoom===1.5?2:1;viewer.sliding=false;}
    draw();syncSlideshow();return;
  }
  if(id==='source') return chooseSource();
  if(network) return activateFolder(id);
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
function revealControls(){
  if(!viewer || !screen.classList.contains('sliding'))return;
  screen.classList.add('show-tools');
  clearTimeout(hideTools);
  hideTools=setTimeout(()=>screen.classList.remove('show-tools'),2600);
}
screen.addEventListener('pointermove',revealControls);
screen.addEventListener('input',e=>{
  if(e.target.id==='server') address=e.target.value;
});
screen.addEventListener('error',e=>{
  if(e.target.closest?.('.network-art')) e.target.remove();
},true);
screen.addEventListener('click',e=>{
  const b=e.target.closest('[data-action]');
  if(b && !b.disabled) activate(b.dataset.action);
});
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey) return;
  if(e.key==='Tab') return;
  revealControls();
  if(e.target.id==='server'){
    if(e.key==='Enter'||e.keyCode===13){
      e.preventDefault();
      if(!e.repeat) choose('connect');
      return;
    }
    if(e.key!=='ArrowDown' && e.keyCode!==40 && e.key!=='Escape' && e.keyCode!==461 && e.key!=='GoBack') return;
  }
  const isBack=e.key==='Escape'||e.key==='Backspace'||e.keyCode===461||e.key==='GoBack';
  if(isBack){e.preventDefault();if(!e.repeat)back();return;}
  const dir=({37:'left',38:'up',39:'right',40:'down'})[e.keyCode] ||
    (e.key.startsWith('Arrow') && e.key.slice(5).toLowerCase());
  if(dir){
    e.preventDefault();
    navigate(dir);return;
  }
  if(e.key==='Enter'||e.key===' '||e.keyCode===13){
    e.preventDefault();
    if(!e.repeat)activate(e.target.closest?.('[data-action]')?.dataset.action || state.focus);
  }
});
window.addEventListener('popstate',()=>{ if(!history.state?.cove) back(); });
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden || !viewer) return;
  if(viewer.player) viewer.player.pause();
  if(viewer.sliding){viewer.sliding=false;syncSlideshow();draw();}
});
draw();
})();
