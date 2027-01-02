'use strict';
const {libraryPreviews}=require('./previews.cjs');
// Browser primitives shared by the generated bindings and the optional HTTP host.
// The generator inlines these functions. Keep all state transitions in Blood.
async function readText(response,limit=2097152) {
  if (!response.body) return '';
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let size=0, text='';
  for (;;) {
    const {value,done}=await reader.read();
    if (done) return text+decoder.decode();
    size+=value.byteLength;
    if (size>limit) {
      reader.cancel().catch(()=>{});
      throw new RangeError('The server returned too much data for one page.');
    }
    text+=decoder.decode(value,{stream:true});
  }
}

function address(path,base) {
  const url=new URL(path,base||undefined);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.hash ||
      (base && url.origin!==new URL(base).origin)) throw Error('Invalid HTTP address');
  return url.href;
}

function options(body,mime,header,value) {
  if (!body) return {};
  const headers={'Content-Type':mime};
  if (header) headers[header]=value;
  return {method:'POST',headers,body};
}

function primitives(screen,ui,send) {
  let media, request, playId=0;
  const previews=ui && libraryPreviews(ui);
  const handles=new Map();
  const subtitles=new Map();
  function tracks(kind) {
    if (kind==='audio') return Array.from(media.audioTracks||[]);
    return Array.from(media.textTracks||[]).filter(t=>t.kind==='captions'||t.kind==='subtitles');
  }
  // Download only on selection. A separate CORS request keeps the video
  // playable even when the server does not allow access to subtitle text.
  async function loadSubtitle(el,entry) {
    const controller=entry.request=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try {
      const response=await fetch(entry.src,{credentials:'omit',redirect:'error',signal:controller.signal});
      if (!response.ok) throw Error();
      const text=await readText(response);
      if (el!==media || entry.request!==controller) return;
      if (!/^WEBVTT(?:\s|$)/.test(text)) throw Error();
      entry.node.src=entry.blob=URL.createObjectURL(new Blob([text],{type:'text/vtt'}));
      entry.node.track.mode='showing';
    } catch (_) {
      if (el===media && entry.request===controller) {
        entry.node.track.mode='disabled';
        send('media','subtitle-error');
      }
    } finally { clearTimeout(timeout); if (entry.request===controller) entry.request=null; }
  }
  const timers=new Map();
  const nodes=[null];
  const store=node=>node ? nodes.push(node)-1 : 0;
  function fit(el) {
    if (!el || el.scrollHeight<=el.clientHeight+1) return;
    const name=Array.from(el.textContent);
    el.setAttribute('aria-label',el.textContent);
    let lo=1, hi=Math.min(name.length-1,120);
    function shorten(n) {
      const tail=Math.ceil(n/3);
      el.textContent=name.slice(0,n-tail).join('')+'…'+name.slice(-tail).join('');
    }
    while (lo<hi) {
      const n=Math.ceil((lo+hi)/2);
      shorten(n);
      if (el.scrollHeight>el.clientHeight+1) hi=n-1;
      else lo=n;
    }
    shorten(lo);
  }
  // Suppress synchronous focus events during Blood updates to avoid re-entering Wasm.
  let settingFocus=false;
  screen?.addEventListener('focusin',e=>{
    if (settingFocus) return;
    const id=e.target.closest?.('[data-action]')?.dataset.action;
    if (id) send('focus',id);
  });
  function focus(key) {
    for (const b of ui.querySelectorAll('[data-action]')) {
      b.classList.toggle('active',b.dataset.action===key);
    }
    screen.classList.toggle('reading',key==='description');
    const active=ui.querySelector('.active');
    if (key==='description' && active) {
      // Fit the player above the actual text, even for a single line.
      screen.style.setProperty('--description-height',100*active.offsetHeight/innerWidth+'vw');
    }
    settingFocus=true;
    try { active?.focus({preventScroll:true}); }
    finally { settingFocus=false; }
    if (active?.closest('.panel')) active.scrollIntoView({block:'nearest'});
  }
  const details='.description-copy';
  return {
    focus,
    countdown(seconds) {
      // Keep the pressed Cancel/Play now button mounted across timer ticks.
      const label=ui.querySelector('.upnext .kicker span');
      if (label) label.textContent=seconds;
    },
    scroll_details(direction) {
      const body=ui.querySelector(details);
      if (!body) return false;
      const top=body.scrollTop;
      body.scrollTop+=direction*Math.floor(body.clientHeight*0.8);
      return body.scrollTop!==top;
    },
    render(css,html,key,back) {
      const top=ui.querySelector(details)?.scrollTop;
      screen.className=css;
      ui.innerHTML=html;
      previews.refresh();
      fit(ui.querySelector('.feature h1,.viewerinfo h1'));
      if (media instanceof HTMLImageElement) ui.querySelector('.viewpicture')?.append(media);
      focus(key);
      if (top && key==='description') ui.querySelector(details)?.scrollTo(0,top);
      if (back && location.protocol.startsWith('http') && !history.state?.cove) history.pushState({cove:true},'');
    },
    status(text) { document.getElementById('status').textContent=text; },
    progress(elapsed,duration,fraction) {
      (ui.querySelector('#preview-time') || ui.querySelector('#elapsed')).textContent=elapsed;
      ui.querySelector('#duration').textContent=duration;
      const slider=ui.querySelector('.timeline');
      slider.style.setProperty('--position',fraction/10+'%');
      slider.setAttribute?.('aria-valuenow',fraction/10);
      slider.setAttribute?.('aria-valuetext',elapsed+' / '+duration);
      const ranges=media.buffered;
      let buffered=0;
      for(let i=0;i<ranges?.length;i++) {
        if (ranges.start(i)<=media.currentTime && ranges.end(i)>=media.currentTime)
          buffered=ranges.end(i)/media.duration;
      }
      ui.querySelector('.timebar b').style.width=(buffered||0)*100+'%';
    },
    tools(show) { screen.classList.toggle('show-tools',!!show); },
    timer(name,ms) {
      clearTimeout(timers.get(name));
      if (ms) timers.set(name,setTimeout(()=>send(name),ms));
    },
    mount(kind,src,poster,title) {
      const video=kind==='video';
      const el=media=video?document.createElement('video'):new Image();
      const events=video?['loadedmetadata','canplay','durationchange','timeupdate','seeked','play',
        'playing','waiting','pause','ended','error']:['load','error'];
      for (const name of events) el.addEventListener(name,()=>{
        if (el===media) send('media',name);
      });
      if (video) {
        for (const list of [el.textTracks,el.audioTracks]) {
          for (const event of ['addtrack','removetrack','change']) {
            list?.addEventListener(event,()=>{ if (media===el) send('media','tracks'); });
          }
        }
        el.playsInline=true;
        el.preload='auto';
        if (poster) el.poster=poster;
        el.setAttribute('aria-label',title);
        screen.prepend(el);
      } else {
        el.draggable=false;
        el.alt=title;
      }
      el.src=src;
    },
    release() {
      const el=media;
      media=null;
      ++playId;
      for (const entry of subtitles.values()) {
        entry.request?.abort();
        if (entry.blob) URL.revokeObjectURL(entry.blob);
      }
      subtitles.clear();
      if (!el) return;
      if (el instanceof HTMLVideoElement) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      el.remove();
    },
    play() {
      const id=++playId;
      media.play().catch(error=>{
        if (id===playId) send('media',error.name==='NotAllowedError'?'blocked':'rejected');
      });
    },
    pause() { ++playId; media.pause(); },
    subtitle(src) {
      const el=media, node=document.createElement('track');
      node.kind='subtitles';
      node.label='WebVTT '+(subtitles.size+1);
      const entry={node,src};
      node.onerror=()=>{
        if (media!==el) return;
        URL.revokeObjectURL(entry.blob);
        entry.blob=null;
        if (node.track.mode==='showing') {
          node.track.mode='disabled';
          send('media','subtitle-error');
        }
      };
      el.appendChild(node);
      subtitles.set(node.track,entry);
    },
    track(kind,index) {
      const t=tracks(kind)[index];
      return t?.label || t?.language || 'Track '+(index+1);
    },
    setting(kind,value) {
      try {
        if (kind==='speed') {
          media.playbackRate=value/100;
          return media.playbackRate===value/100;
        }
        if (kind==='style') { media.dataset.style=value; return true; }
        const list=tracks(kind);
        if (kind==='audio') {
          list[value].enabled=true;
          if (!list[value].enabled) return false;
          list.forEach((t,i)=>{ if (i!==value) t.enabled=false; });
        } else {
          const entry=subtitles.get(list[value-1]);
          for (const other of subtitles.values()) {
            if (other!==entry && other.request) {
              other.request.abort();
              other.request=null;
            }
          }
          list.forEach((t,i)=>{ t.mode=i===value-1 && (!entry || entry.blob)?'showing':'disabled'; });
          if (entry && !entry.request && !entry.blob) loadSubtitle(media,entry);
        }
        return true;
      } catch (_) { return false; }
    },
    media(key) {
      if (key==='hidden') return !!document.hidden;
      if (key==='speed') return Math.round(media.playbackRate*100);
      if (key==='style') return Number(media.dataset.style)||0;
      if (key==='audio' || key==='captions') return tracks(key).length;
      if (key==='audioIndex') return tracks('audio').findIndex(t=>t.enabled);
      if (key==='captionIndex') return tracks('captions').findIndex(t=>t.mode==='showing');
      if (key==='error') return media.error?.code || 0;
      if (key==='poster') return !!media.poster;
      if (key==='seekable') return media.seekable.length;
      if (key==='currentTime' || key==='duration') return Math.min(2147483647,Math.round(media[key]*1000)) || 0;
      return media[key];
    },
    seek(ms) {
      // A duration rounded down to whole milliseconds must still reach EOF.
      const t=ms>=Math.round(media.duration*1000)?media.duration:ms/1000;
      const ranges=media.seekable;
      for (let i=0;i<ranges.length;i++) {
        if (t<ranges.start(i) || t>ranges.end(i)) continue;
        try { media.currentTime=t; return true; } catch (_) { return false; }
      }
      return false;
    },
    remove_poster() { media.removeAttribute('poster'); },
    url(path,base) { try { return address(path,base); } catch (_) { return ''; } },
    parse(text) {
      if (/<!DOCTYPE/i.test(text)) return 0;
      const doc=new DOMParser().parseFromString(text.trim(),'application/xml');
      return doc.getElementsByTagNameNS('*','parsererror').length?0:store(doc.documentElement);
    },
    node(parent,tag,index) {
      const node=nodes[parent];
      return node && store((tag?node.getElementsByTagNameNS('*',tag):node.children)[index]) || 0;
    },
    field(id,key) {
      const node=nodes[id];
      if (!node) return '';
      return key==='#'?node.localName:key?node.getAttribute(key)||'':node.textContent.trim();
    },
    handle(url) { return handles.get(url)||''; },
    scanning(active) { ui.toggleAttribute?.('data-scanning',!!active); },
    covers(row,cards) {
      const tile=ui.querySelector('[data-action="'+row+'"] .folder-icon');
      if (!tile || tile.querySelector('template')) return;
      tile.insertAdjacentHTML('beforeend',cards);
      previews.refresh();
    },
    abort() { request?.abort(); request=null; },
    async request(url,body,mime,header,value,limit,ms) {
      const controller=request=new AbortController();
      const timer=setTimeout(()=>controller.abort(),ms);
      let status, pairs, text='';
      try {
        const res=await fetch(url,{...options(body,mime,header,value),signal:controller.signal,
          credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
        const inline=url==='/browse' && res.headers.get('X-Cove-Previews')==='inline';
        text=await readText(res,inline?limit+655360:limit);
        if (inline) {
          const newline=text.indexOf('\n');
          pairs=text.slice(0,newline);
          text=text.slice(newline+1);
          if (newline<0 || text.length>limit) throw new RangeError();
        }
        status=res.status;
      } catch (error) {
        status=controller.signal.aborted?-1:error instanceof RangeError?-2:0;
      } finally { clearTimeout(timer); }
      if (request!==controller) return;
      request=null;
      if (pairs) {
        try { for (const [url,token] of JSON.parse(pairs)) handles.set(url,token); }
        catch { /* Missing preview handles do not affect the catalog. */ }
      }
      try { send('response',text,status); } finally { nodes.length=1; handles.clear(); }
    }
  };
}

async function browser(bind) {
  const screen=document.getElementById('tv'), ui=document.getElementById('ui');
  const api=await bind(primitives(screen,ui,(...args)=>api.dispatch(...args)));
  const send=api.dispatch;
  const action=e=>e.target.closest?.('[data-action]')?.dataset.action || '';
  // Chromium 87 drops pointer capture when the original control is
  // replaced during a pause redraw. Track the drag on the window.
  let drag;
  function position(e,phase) {
    const ratio=(e.clientX-drag.left)/drag.width;
    send('scrub',phase,Math.round(Math.max(0,Math.min(1,ratio))*1000000));
  }
  screen.addEventListener('pointerdown',e=>{
    const bar=e.target.closest('.timeline');
    if (!bar || e.button!==0 || drag) return;
    e.preventDefault();
    const {left,width}=bar.getBoundingClientRect();
    drag={left,width,id:e.pointerId};
    position(e,'start');
  });
  window.addEventListener('pointermove',e=>{
    if (!drag) send('pointermove');
    else if (e.pointerId===drag.id) position(e,'preview');
  });
  for (const type of ['pointerup','pointercancel']) {
    window.addEventListener(type,e=>{
      if (!drag || drag.id!==e.pointerId) return;
      position(e,type==='pointerup'?'commit':'cancel');
      drag=null;
    });
  }
  window.addEventListener('blur',()=>{
    if (drag) send('scrub','cancel');
    drag=null;
  });
  screen.addEventListener('input',e=>send('input',e.target.value));
  screen.addEventListener('error',e=>{ if (e.target.closest?.('.network-art,.preview')) e.target.remove(); },true);
  screen.addEventListener('wheel',e=>{
    if (!e.deltaY || !e.target.closest?.('.listing')) return;
    e.preventDefault();
    send('wheel','',Math.sign(e.deltaY));
  },{passive:false});
  screen.addEventListener('click',e=>{
    const id=action(e);
    if (id) send('click',id);
    else if (e.target instanceof HTMLVideoElement) send('surface');
  });
  document.addEventListener('keydown',e=>{
    if (!e.metaKey && !e.altKey && !e.ctrlKey && api.keydown(e.key,action(e),e.keyCode+(e.repeat?65536:0))) {
      drag=null;
      e.preventDefault();
    }
  });
  window.addEventListener('popstate',()=>{ if (!history.state?.cove) { drag=null; send('back'); } });
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) { drag=null; send('hidden'); } });
  send('start',document.querySelector('meta[name=cove-control]')?.content || '',
    document.querySelector('meta[name=cove-discovery]') ? 1 : 0);
}

module.exports={browser,primitives,options,address,readText};
