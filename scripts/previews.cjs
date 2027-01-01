'use strict';
// Inlined in the standalone player. The helper uses the same bounded reader.
function previewLimit() { return 384*1024; }
function previewRange() { return 'bytes=0-'+(previewLimit()-1); }
async function previewBytes(response) {
  const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const limit=previewLimit();
  if (!response.ok || !/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|ogg|x-matroska))$/.test(type) ||
      Number(response.headers.get('content-length'))>limit) {
    await response.body?.cancel();
    throw Error('Unsupported or oversized preview');
  }
  const reader=response.body.getReader(), chunks=[];
  let size=0;
  for (;;) {
    const {value,done}=await reader.read();
    if (done) return new Blob(chunks,{type});
    size+=value.byteLength;
    if (size>limit) {
      await reader.cancel();
      throw Error('Oversized preview');
    }
    chunks.push(value);
  }
}

// Decode only a local, bounded blob. Never give the decoder a network video URL.
async function thumbnail(blob,video,signal) {
  if (signal.aborted || video!==blob.type.startsWith('video/')) throw Error();
  const el=video?document.createElement('video'):new Image();
  const url=URL.createObjectURL(blob);
  const loaded=video?'loadeddata':'load';
  try {
    await new Promise((resolve,reject)=>{
      el['on'+loaded]=resolve;
      el.onerror=reject;
      signal.addEventListener('abort',reject,{once:true});
      if (video) { el.muted=true; el.preload='auto'; el.playsInline=true; }
      el.src=url;
    });
    const w=video?el.videoWidth:el.naturalWidth, h=video?el.videoHeight:el.naturalHeight;
    if (signal.aborted || !w || !h || w*h>12000000) throw Error();
    const canvas=document.createElement('canvas'), scale=Math.min(1,640/w,480/h);
    canvas.width=Math.max(1,Math.round(w*scale));
    canvas.height=Math.max(1,Math.round(h*scale));
    canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height);
    const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.8));
    if (signal.aborted || !jpeg || jpeg.size>128*1024) throw Error();
    return jpeg;
  } finally {
    el.removeAttribute('src');
    if (video) el.load();
    URL.revokeObjectURL(url);
  }
}

function previewCache(maxBytes=2*1024*1024,maxCount=48) {
  const entries=new Map();
  let bytes=0;
  function drop(key) {
    const entry=entries.get(key);
    if (!entry) return;
    if (entry.url) URL.revokeObjectURL(entry.url);
    bytes-=entry.size;
    entries.delete(key);
  }
  return {
    get(key) {
      const entry=entries.get(key);
      if (!entry) return;
      if (entry.expires<=Date.now()) { drop(key); return; }
      entries.delete(key);
      entries.set(key,entry);
      return entry;
    },
    put(key,blob) {
      drop(key);
      const size=blob?.size||0;
      if (size>maxBytes) return;
      const url=blob?URL.createObjectURL(blob):'';
      entries.set(key,{url,size,expires:Date.now()+(blob?300000:30000)});
      bytes+=size;
      while (entries.size>maxCount || bytes>maxBytes) drop(entries.keys().next().value);
    }
  };
}

function libraryPreviews(ui) {
  const cache=previewCache(), handles=new Map();
  let rows=[], active, timer, selected, settled=false;
  function register(server,pairs) {
    for (const [url,token] of JSON.parse(pairs)) {
      const key=JSON.stringify([server,url]);
      handles.delete(key);
      handles.set(key,token);
      if (handles.size>128) handles.delete(handles.keys().next().value);
    }
  }
  async function load(row,art,signal) {
    const {src,poster,kind}=row.node.dataset;
    const url=art?poster:src;
    const token=row.helper && handles.get(JSON.stringify([row.server,url]));
    const options={signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'};
    const response=token?await fetch('/preview',{...options,method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({server:row.server,token})}):
      await fetch(url,art?options:{...options,headers:{Range:previewRange()}});
    return thumbnail(await previewBytes(response),!art && kind==='video',signal);
  }
  function paint(node,url) {
    if (!node) return;
    const old=node.querySelector('img');
    if (old?.src===url) return;
    old?.remove();
    const img=new Image();
    img.alt='';
    img.draggable=false;
    img.src=url;
    node.append(img);
  }
  // One decoder and request at a time. Row changes replace DOM nodes, so
  // only paint the current rows, never nodes captured by an async callback.
  function pump() {
    let job;
    for (const row of rows) {
      const {key,node}=row;
      const hit=cache.get(key);
      if (hit?.url) {
        paint(node,hit.url);
        if (row.selected) paint(ui.querySelector('.network-art'),hit.url);
        continue;
      }
      if (hit || job || active) continue;
      const art=node.dataset.poster && node.dataset.poster!==node.dataset.src && !cache.get('art'+key);
      if (art || (key===selected && settled)) job={row,art};
    }
    if (!job) return;
    const {row,art}=job;
    const controller=new AbortController();
    active={key:row.key,art,controller};
    const timeout=setTimeout(()=>controller.abort(),4500);
    load(row,art,controller.signal).then(blob=>{
      if (active?.controller===controller) cache.put(row.key,blob);
    }).catch(()=>{
      if (active?.controller===controller) cache.put((art?'art':'')+row.key,null);
    }).finally(()=>{
      clearTimeout(timeout);
      if (active?.controller===controller) { active=null; pump(); }
    });
  }
  function refresh() {
    const list=ui.querySelector('.listing');
    rows=Array.from(ui.querySelectorAll('.listing .preview'),node=>{
      const {source,server,mode,address}=list.dataset;
      const {id,kind,src,poster,revision}=node.dataset;
      return {node,server,helper:mode==='helper',key:JSON.stringify([source,server,mode,address,id,kind,src,poster,revision]),
        selected:node.closest('.entry').classList.contains('selected')};
    }).filter(row=>row.key.length<=8192);
    rows.sort((a,b)=>Number(b.selected)-Number(a.selected));
    const key=rows.find(row=>row.selected)?.key;
    if (key!==selected) {
      selected=key;
      settled=false;
      clearTimeout(timer);
      if (key) timer=setTimeout(()=>{ settled=true; pump(); },350);
    }
    if (active && !rows.some(row=>row.key===active.key && (active.art || row.selected))) {
      active.controller.abort();
      active=null;
    }
    pump();
  }
  return {register,refresh};
}
module.exports={previewLimit,previewRange,previewBytes,thumbnail,previewCache,libraryPreviews};
