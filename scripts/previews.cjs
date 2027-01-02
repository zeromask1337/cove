'use strict';
// Inlined in the standalone player. The helper uses the same bounded reader.
function previewLimit() { return 8*1024*1024; }
function previewRange(video=true) { return 'bytes=0-'+((video?2*1024*1024:previewLimit())-1); }
async function previewBytes(response,limit=previewLimit()) {
  const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || !/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|ogg|x-matroska|x-ms-wmv))$/.test(type) ||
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

// An MP4 with moov after mdat is not decodable from its prefix. Follow the
// declared box boundary, never scan the intervening media. Shorten only the
// local mdat box so the original offsets of the early samples remain valid.
async function previewSample(url,options,video=true) {
  const read=Range=>fetch(url,{...options,headers:{Range}});
  const response=await read(previewRange(video));
  // Some DLNA servers reject a range that extends even one byte past EOF.
  if (response.status===416) {
    await response.body?.cancel();
    return previewBytes(await fetch(url,options));
  }
  const head=await previewBytes(response);
  if (response.status!==206 || head.type!=='video/mp4') return head;
  const bytes=new DataView(await head.arrayBuffer());
  for (let at=0;at+8<=bytes.byteLength;) {
    const tag=bytes.getUint32(at+4);
    if (tag===0x6d6f6f76) return head; // moov
    const extended=bytes.getUint32(at)===1;
    const size=extended?Number(bytes.getBigUint64(at+8)):bytes.getUint32(at);
    const end=at+size;
    if (size<(extended?16:8) || !Number.isSafeInteger(end+previewLimit())) break;
    if (tag===0x6d646174 && end>=head.size) { // mdat
      const range=response.headers.get('content-range');
      const total=range && Number(range.split('/')[1]);
      if (total && (end>=total || total-end>previewLimit())) break;
      const res=await read('bytes='+end+'-'+(total?total-1:end+previewLimit()-1));
      const actual=res.headers.get('content-range');
      if (res.status!==206 || (actual && !actual.startsWith('bytes '+end+'-'))) {
        await res.body?.cancel();
        throw Error('Incorrect MP4 range');
      }
      const tail=await previewBytes(res);
      if (tail.type!==head.type) throw Error();
      if (extended) bytes.setBigUint64(at+8,BigInt(head.size-at));
      else bytes.setUint32(at,head.size-at);
      return new Blob([bytes,tail],{type:head.type});
    }
    at=end;
  }
  return head;
}

// Decode only local, bounded blobs. Skip blank artwork and black lead-ins.
async function thumbnail(blob,signal) {
  if (signal.aborted) throw Error();
  const video=blob.type.startsWith('video/');
  const el=video?document.createElement('video'):new Image();
  const url=URL.createObjectURL(blob);
  function wait(event,start) {
    return new Promise((resolve,reject)=>{
      el['on'+event]=resolve;
      el.onerror=reject;
      signal.addEventListener('abort',reject,{once:true});
      start();
    });
  }
  try {
    if (video) { el.muted=true; el.preload='auto'; el.playsInline=true; }
    await wait(video?'loadeddata':'load',()=>{el.src=url;});
    const w=video?el.videoWidth:el.naturalWidth, h=video?el.videoHeight:el.naturalHeight;
    if (signal.aborted || !w || !h || w*h>24000000) throw Error();
    const canvas=document.createElement('canvas'), scale=Math.min(1,640/w,480/h);
    canvas.width=Math.max(1,Math.round(w*scale));
    canvas.height=Math.max(1,Math.round(h*scale));
    const ctx=canvas.getContext('2d');
    for (const time of [0,0.5,1.5,3]) {
      if (time) {
        if (!video || time>=el.duration) break;
        await wait('seeked',()=>{el.currentTime=time;});
      }
      ctx.drawImage(el,0,0,canvas.width,canvas.height);
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      let lit=0;
      for (let i=0;i<pixels.length;i+=4) if (pixels[i]+pixels[i+1]+pixels[i+2]>48) lit++;
      if (lit<pixels.length/400) continue;
      const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.8));
      if (signal.aborted || !jpeg || jpeg.size>128*1024) throw Error();
      return jpeg;
    }
    throw Error('Blank preview');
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
  const cache=previewCache();
  let rows=[], active;
  async function load(row,art,signal) {
    const {src,poster,streamToken,artToken}=row.node.dataset;
    const token=art?artToken:streamToken;
    const video=!art && row.node.dataset.kind==='video';
    const options={signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'};
    if (token) {
      const response=await fetch('/preview',{...options,method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({server:row.server,token,video})});
      const blob=await previewBytes(response,2*previewLimit());
      // Helper JPEGs have already been checked and scaled. Avoid a second
      // canvas pass on TVs that cannot copy hardware-decoded frames.
      if (response.headers.get('X-Cove-Thumbnail')==='1' && blob.type==='image/jpeg' && blob.size<=128*1024) return blob;
      return thumbnail(blob,signal);
    }
    return thumbnail(await previewSample(art?poster:src,options,video),signal);
  }
  function paint(node,url,folder) {
    if (!node) return;
    const old=folder?node.previousElementSibling:node.querySelector('img');
    if (old?.src===url) return;
    if (old?.tagName==='IMG') old.remove();
    const img=new Image();
    img.alt='';
    img.draggable=false;
    img.src=url;
    if (folder) {
      node.before(img);
      folder.classList.add('stack');
    } else node.append(img);
  }
  // One decoder and request at a time. Row changes replace DOM nodes, so
  // only paint the current rows, never nodes captured by an async callback.
  function pump() {
    let job, pile;
    for (const row of rows) {
      const {key,node,folder}=row;
      // A full screen of stacks can outlive an entry in the byte LRU.
      // Do not fetch a visible image again just because it was evicted.
      if (row.painted) continue;
      const hit=cache.get(key);
      if (hit?.url) {
        if (folder || node.tagName!=='TEMPLATE') paint(node,hit.url,folder);
        if (row.selected && folder) pile=folder;
        else if (row.selected) paint(ui.querySelector('.network-art'),hit.url);
        row.painted=true;
        continue;
      }
      if (hit || job || active) continue;
      const art=node.dataset.poster && node.dataset.poster!==node.dataset.src && !cache.get('art'+key);
      job={row,art};
    }
    if (pile) {
      // Cached back layers may arrive first. Match the tile's current order,
      // sharing its blob URLs and skipping missing images.
      const art=ui.querySelector('.prints');
      const prints=art.querySelectorAll('img');
      pile.querySelectorAll('img').forEach((img,i)=>{
        if (!prints[i]) art.append(img.cloneNode());
        else if (prints[i].src!==img.src) prints[i].src=img.src;
      });
    }
    if (!job) return;
    const {row,art}=job;
    const controller=new AbortController();
    active={key:row.key,controller};
    const timeout=setTimeout(()=>controller.abort(),20000);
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
    rows=Array.from(ui.querySelectorAll('.listing [data-kind]'),node=>{
      const {source,server,mode,address}=list.dataset;
      const {id,kind,src,poster,revision}=node.dataset;
      const folder=node.closest('.folder-icon');
      const selected=node.closest('.entry')?.classList.contains('selected')||false;
      const layer=folder?Array.from(folder.querySelectorAll('template')).indexOf(node):0;
      // Fill the selected pile first, then visible files and front covers.
      const priority=selected?0:layer?3+layer:folder?2:node.tagName==='TEMPLATE'?3:1;
      return {node,server,folder,selected,priority,key:JSON.stringify([source,server,mode,address,id,kind,src,poster,revision])};
    }).filter(row=>row.key.length<=8192);
    rows.sort((a,b)=>a.priority-b.priority);
    if (active && !rows.some(row=>row.key===active.key)) {
      active.controller.abort();
      active=null;
    }
    pump();
  }
  return {refresh};
}
module.exports={previewLimit,previewRange,previewBytes,previewSample,thumbnail,previewCache,libraryPreviews};
