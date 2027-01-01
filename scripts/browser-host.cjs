'use strict';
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

function primitives(screen,ui,assets,send) {
  const mediaURL=src=>src.startsWith('media/') && assets[src.slice(6)] || src;
  let media, request, playId=0;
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
    const id=e.target.dataset.action;
    if (id && !settingFocus) send('focus',id);
  });
  function focus(key) {
    for (const b of ui.querySelectorAll('[data-action]')) {
      b.classList.toggle('active',b.dataset.action===key);
    }
    settingFocus=true;
    try { ui.querySelector('.active')?.focus({preventScroll:true}); }
    finally { settingFocus=false; }
  }
  return {
    focus,
    render(css,html,key,back) {
      screen.className=css;
      ui.innerHTML=html.replace(/src='(media\/[\w.-]+)'/g,(_,src)=>"src='"+mediaURL(src)+"'");
      fit(ui.querySelector('.feature h1,.viewerinfo h1'));
      if (media instanceof HTMLImageElement) ui.querySelector('.viewpicture')?.append(media);
      focus(key);
      if (back && location.protocol.startsWith('http') && !history.state?.cove) history.pushState({cove:true},'');
    },
    status(text) { document.getElementById('status').textContent=text; },
    progress(elapsed,duration,fraction) {
      ui.querySelector('#elapsed').textContent=elapsed;
      ui.querySelector('#duration').textContent=duration;
      ui.querySelector('.timebar i').style.width=fraction/10+'%';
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
        el.playsInline=true;
        el.preload='auto';
        if (poster) el.poster=mediaURL(poster);
        el.setAttribute('aria-label',title);
        screen.prepend(el);
      } else {
        el.draggable=false;
        el.alt=title;
      }
      el.src=mediaURL(src);
    },
    release() {
      const el=media;
      media=null;
      ++playId;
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
    media(key) {
      if (key==='error') return media.error?.code || 0;
      if (key==='poster') return !!media.poster;
      if (key==='seekable') return media.seekable.length;
      if (key==='currentTime' || key==='duration') return Math.min(2147483647,Math.round(media[key]*1000)) || 0;
      return media[key];
    },
    seek(ms) {
      const t=Math.min(ms/1000,media.duration);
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
    abort() { request?.abort(); request=null; },
    async request(url,body,mime,header,value,limit,ms) {
      const controller=request=new AbortController();
      const timer=setTimeout(()=>controller.abort(),ms);
      let status, text='';
      try {
        const res=await fetch(url,{...options(body,mime,header,value),signal:controller.signal,
          credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
        text=await readText(res,limit);
        status=res.status;
      } catch (error) {
        status=controller.signal.aborted?-1:error instanceof RangeError?-2:0;
      } finally { clearTimeout(timer); }
      if (request!==controller) return;
      request=null;
      try { send('response',text,status); } finally { nodes.length=1; }
    }
  };
}

async function browser(bind,assets) {
  const screen=document.getElementById('tv'), ui=document.getElementById('ui');
  const api=await bind(primitives(screen,ui,assets,(...args)=>api.dispatch(...args)));
  const send=api.dispatch;
  const action=e=>e.target.closest?.('[data-action]')?.dataset.action || '';
  screen.addEventListener('pointermove',()=>send('pointermove'));
  screen.addEventListener('input',e=>send('input',e.target.value));
  screen.addEventListener('error',e=>{ if (e.target.closest?.('.network-art')) e.target.remove(); },true);
  screen.addEventListener('click',e=>{ const id=action(e); if (id) send('click',id); });
  document.addEventListener('keydown',e=>{
    if (!e.metaKey && !e.altKey && !e.ctrlKey && api.keydown(e.key,action(e),e.keyCode+(e.repeat?65536:0))) e.preventDefault();
  });
  window.addEventListener('popstate',()=>{ if (!history.state?.cove) send('back'); });
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) send('hidden'); });
  send('start',document.querySelector('meta[name=cove-control]')?.content || '');
}

module.exports={browser,primitives,options,address,readText};
