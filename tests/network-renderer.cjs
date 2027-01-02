'use strict';
const {app,BrowserWindow} = require('electron');
const {strict:assert} = require('assert');
const fs = require('fs');
const checkFocus = require('./focus.cjs');
const path = require('path');
const [direct,helper,server]=process.argv.slice(2);
const origins=[direct,helper,server];
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const dir=path.join(__dirname,'../.local');
fs.mkdirSync(dir,{recursive:true});
app.setPath('userData',path.join(dir,'network-test'));
app.enableSandbox();
if(app.dock) app.dock.hide();

async function run(){
  assert.ok(origins.every(origin=>/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)));
  const win=new BrowserWindow({show:false,width:1920,height:1080,useContentSize:true,
    webPreferences:{nodeIntegration:false,contextIsolation:true,enableRemoteModule:false,
      sandbox:true,webSecurity:true,backgroundThrottling:false,partition:'network-test'}});
  const wc=win.webContents;
  const outside=[];
  wc.session.webRequest.onBeforeRequest((req,done)=>{
    const allowed=origins.includes(new URL(req.url).origin) || req.url.startsWith('data:');
    if(!allowed) outside.push(req.url.slice(0,100));
    done({cancel:!allowed});
  });
  wc.session.setPermissionRequestHandler((wc,p,done)=>done(false));
  wc.on('will-navigate',e=>e.preventDefault());
  wc.on('new-window',e=>e.preventDefault());
  wc.on('console-message',(_,level,message)=>{
    if(level>=3 && !/CORS|Failed to load resource/.test(message)) console.error(message);
  });
  wc.debugger.attach('1.3');
  const js=code=>wc.executeJavaScript(code,true);
  await win.loadURL('about:blank');
  const viewport=(width,height)=>wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{
    width,height,screenWidth:width,screenHeight:height,mobile:false,deviceScaleFactor:1});
  await viewport(1920,1080);
  async function key(...keys){
    for(const k of keys) {
      const evt=k==='Back'?{keyCode:461}:typeof k==='number'?{keyCode:k}:typeof k==='string'?{key:k}:k;
      await js('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,cancelable:true,...'+JSON.stringify(evt)+'}))');
    }
  }
  const click=id=>js('document.querySelector("[data-action='+id+']").click()');
  const active='document.activeElement.dataset.action';
  const text=sel=>js('document.querySelector('+JSON.stringify(sel)+')?.textContent');
  const contents=()=>js('document.body.innerText');
  async function until(code){
    const limit=Date.now()+12000;
    do{
      if(await js(code)) return;
      await wait(50);
    }while(Date.now()<limit);
    throw Error('Timed out waiting for '+code+'\nFocus '+await js(active)+'\n'+await contents());
  }
  async function check(id) {
    await until(active+'==='+JSON.stringify(id));
    assert.deepEqual(await js('[...document.querySelectorAll(".active")].map(el=>el.dataset.action)'),[id]);
    await checkFocus(js,id);
  }
  async function shot(id) {
    await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
    await wait(160);
    const overflow=await js(`[...document.querySelectorAll('button,input,h1')].filter(el=>{
      const r=el.getBoundingClientRect();
      return r.x<24 || r.y<24 || r.right>innerWidth-24 || r.bottom>innerHeight-24 || el.scrollWidth>el.clientWidth+3;
    }).map(el=>[el.dataset.action,el.innerText,el.scrollWidth,el.clientWidth])`);
    const captured=await wc.capturePage();
    fs.writeFileSync(path.join(dir,'cove-network-'+id+'.png'),captured.toPNG());
    assert.deepEqual(overflow,[],id+' overflows '+JSON.stringify(overflow));
  }
  const enterAddress=async url=>{
    await js('document.querySelector("input").value='+JSON.stringify(url)+'; document.querySelector("input").dispatchEvent(new Event("input",{bubbles:true}))');
    await key('Enter');
  };
  async function root(){
    await check('row-1');
    assert.equal(await text('.feature h1'),'Browse Folders');
    await key('Enter');
    await check('row-0');
    assert.equal(await text('.feature h1'),'Empty');
    assert.equal(await text('.directory-path span'),'1 of 4');
  }
  async function trips(){
    await key('ArrowDown','ArrowDown');
    await check('row-2');
    assert.equal(await text('.feature h1'),'Retry here');
    await key('ArrowDown','Enter');
    await check('row-0');
    assert.equal(await text('.feature h1'),'Twin <clip> & "waves"');
    assert.equal(await js('document.querySelectorAll(".entry").length'),6);
    assert.match(await text('.feature .specs'),/0:36/);
    await key('ArrowDown');
    assert.match(await text('.feature .specs'),/1600 × 1080/);
    await key('ArrowUp');
    assert.equal(await js('!!document.querySelector("clip")'),false);
  }
  async function previews(viaHelper) {
    assert.equal(await js('document.querySelectorAll(".prints").length'),0);
    const row=i=>'document.querySelector("[data-action=row-'+i+'] .preview img")';
    const hero='document.querySelector(".network-art img")';
    await until(row(0)+'?.naturalWidth===640 && '+row(1)+'?.naturalWidth>0 && '+row(3)+'?.naturalWidth>0');
    const frame=await js(row(0)+'.src');
    assert.match(frame,/^blob:/);
    assert.equal(await js(hero+'.src'),frame);
    assert.notEqual(await js(row(3)+'.src'),frame);
    await until(row(2)+'?.naturalWidth>0'); // Unselected original, no artwork.
    await shot('previews');
    await key('ArrowDown','ArrowDown');
    await until(row(2)+'?.naturalWidth>0');
    assert.ok(await js(row(2)+'.naturalWidth<=640 && '+row(2)+'.naturalHeight<=480'));
    assert.equal(await js(hero+'.src'),await js(row(2)+'.src'));
    await key('ArrowUp','ArrowUp');
    assert.equal(await js(hero+'.src'),frame);
    await click('nav-videos');
    assert.equal(await js(row(0)+'.src'),frame);
    await click('nav-folders');
    await check('row-0');
    assert.equal(await js(hero+'.src'),frame);
    if (viaHelper) assert.ok(await js("performance.getEntriesByName(location.origin+'/preview').length>0"));
    console.log('Reused image and video previews with '+(viaHelper?'helper':'manual')+' access.');
    return frame;
  }
  async function play(id) {
    await key('Enter');
    await check('quick');
    await until(`(()=>{const v=document.querySelector('video');return v && v.readyState>=2 && v.videoWidth===640 &&
      !v.paused && v.currentTime>0.15 && v.webkitDecodedFrameCount>0;})()`);
    assert.equal(await js('document.querySelector("video").src'),server+'/media/sunset.webm?id='+id+'&part=1');
    await key('Enter');
    await until('document.querySelector("video").paused');
    const before=await js('document.querySelector("video").currentTime');
    await key('ArrowRight');
    await until('!!document.querySelector("#preview-time")');
    await key('ArrowDown','ArrowUp');
    await check('quick');
    assert.deepEqual(await js('[...document.querySelectorAll(".watch button")].map(b=>b.dataset.action)'),['quick']);
    assert.equal(await js('document.querySelector("video").currentTime'),before);
    await key('Back');
    assert.equal(await js('document.querySelector("video").currentTime'),before);
    await key('ArrowRight','Enter');
    await until('!document.querySelector("video").seeking && Math.abs(document.querySelector("video").currentTime-'+(before+10)+')<0.1');
    await key('Back');
    assert.ok(await js('!!document.querySelector("#tv.movie:not(.show-tools) video")'));
    await key('Back');
    assert.ok(!await js('document.querySelector("video")'));
  }

  async function watchControls(){
    const video='document.querySelector("video")';
    const mouse=(type,x,y,buttons=0)=>wc.debugger.sendCommand('Input.dispatchMouseEvent',{
      type,x,y,button:type==='mouseMoved'?'none':'left',buttons,clickCount:1});
    await key('Enter');
    await until(video+'?.currentTime>0.1');
    await until('!document.querySelector("#tv").classList.contains("show-tools")');
    await key('ArrowUp');
    await check('toggle');
    const hidden='!!document.querySelector("#tv.movie:not(.show-tools) video")';
    const running=await js(video+'.currentTime');
    const heldUp={key:'ArrowUp',repeat:true};
    await key('ArrowUp');
    assert.ok(await js(hidden));
    await key(heldUp);
    assert.ok(await js(hidden));
    await until('!'+video+'.paused && '+video+'.currentTime>'+running);
    await key('ArrowUp',heldUp);
    await check('toggle');
    await key('ArrowDown');
    await check('description');
    await wait(4200);
    assert.ok(await js('!!document.querySelector(".movie.reading.show-tools") && !'+video+'.paused'));
    await key('Back');
    await check('toggle');
    await key('Back');
    await mouse('mouseMoved',900,500);
    await until('!!document.querySelector(".movie.show-tools")');
    await mouse('mousePressed',900,500,1);
    await mouse('mouseReleased',900,500);
    await until(video+'.paused');
    const before=await js(video+'.currentTime');
    const elapsed=await text('#elapsed');
    const {x,y,width}=await js('document.querySelector(".timeline").getBoundingClientRect().toJSON()');
    await mouse('mousePressed',x+width/4,y+12,1);
    await js('history.back()');
    await until('!document.querySelector("#preview-time")');
    await mouse('mouseReleased',x+width/4,y+12);
    assert.equal(await js(video+'.currentTime'),before);
    await mouse('mousePressed',x+width/4,y+12,1);
    await mouse('mouseMoved',x+width/2,y+12,1);
    await until('!!document.querySelector("#preview-time")');
    assert.equal(await js(video+'.currentTime'),before);
    assert.equal(await text('#preview-time'),'0:18');
    assert.equal(await text('#elapsed'),elapsed);
    await shot('scrub');
    await mouse('mouseReleased',x+width/2,y+12);
    await until(video+'.paused && !'+video+'.seeking && Math.abs('+video+'.currentTime-18)<0.1');
    await key(415);
    await until('!'+video+'.paused');
    await key(412);
    await until(video+'.paused');
    await key('Back');
    await until('!'+video+'.paused && '+video+'.currentTime>=18');
    await key(19,'ArrowDown');
    await check('toggle');
    await shot('controls');
    // The pointer is still over the track after dragging. Only Play has remote focus.
    assert.equal(await js('getComputedStyle(document.querySelector(".timeline i"),"::after").width'),'0px');
    assert.ok(await js('Math.abs(document.activeElement.getBoundingClientRect().x+document.activeElement.offsetWidth/2-innerWidth/2)<1'));
    assert.deepEqual(await js('[...document.querySelectorAll(".transport-keys button")].map(b=>b.dataset.action)'),['toggle','next']);
    const pausedAt=await js(video+'.currentTime');
    const row=['leave','queue','fromstart','toggle','next','fav','captions','settings'];
    for (const [i,action] of row.entries()) {
      const offset=i-row.indexOf('toggle');
      await key(...Array(Math.abs(offset)).fill(offset<0?'ArrowLeft':'ArrowRight'));
      await check(action);
      await key(38);
      assert.ok(await js(hidden),'Up should hide controls from '+action);
      assert.ok(await js(video+'.paused'));
      assert.equal(await js(video+'.currentTime'),pausedAt);
      await key('ArrowDown');
      await check('toggle');
    }
    await key('ArrowUp','ArrowLeft');
    await until('!!document.querySelector(".movie.show-tools #preview-time")');
    await key('Back');
    await check('quick');
    assert.equal(await js(video+'.currentTime'),pausedAt);
    await key('ArrowDown');
    const copy='document.querySelector(".description-copy")';
    const bounds='document.querySelector(".description").getBoundingClientRect()';
    const collapsed=await js(bounds+'.top');
    await key('ArrowDown');
    await check('description');
    await wait(250);
    await shot('description');
    assert.ok(await js(bounds+'.top<'+collapsed+' && '+bounds+'.top>='+video+'.getBoundingClientRect().bottom-1'));
    assert.match(await text('.description-copy'),/^Waves & sky\n.*<end>$/);
    assert.match(await contents(),/640 × 360/);
    await key('ArrowDown');
    assert.ok(await js(copy+'.scrollTop>0'));
    await key('ArrowUp');
    await check('description');
    assert.equal(await js(copy+'.scrollTop'),0);
    await key('ArrowUp');
    await check('toggle');
    await key('ArrowDown','ArrowDown');
    const page=await js(copy+'.scrollTop');
    await js(video+'.dispatchEvent(new Event("canplay"))');
    assert.equal(await js(copy+'.scrollTop'),page);
    await key('Back');
    await check('toggle');
    await key('ArrowRight'); await check('next');
    await key('ArrowRight','ArrowRight','ArrowRight','Enter');
    await check('speed');
    await key('ArrowUp'); await check('panel-back');
    await key('ArrowDown'); await check('speed');
    await shot('settings');
    await key('Enter');
    await check('rate-100');
    await key('ArrowDown',' ');
    assert.equal(await js(video+'.playbackRate'),1.25);
    await key('Back','ArrowDown','Enter');
    await check('cc-0');
    await key('ArrowDown','Enter');
    await until(video+'.textTracks[0].activeCues?.[0]?.text==="Waves on the shore"');
    await click('caption-style');
    assert.equal(await js(video+'.dataset.style'),'1');
    await click('cc-0');
    assert.equal(await js(video+'.textTracks[0].mode'),'disabled');
    await key('Back','Back');
    await check('settings');
    // Chromium 87 has no native AudioTrackList in this build. Exercise the
    // real Settings route with a track list limited to this fixture element.
    await js('Object.defineProperty('+video+',"audioTracks",{value:[{label:"English",enabled:true},{language:"fr",enabled:false}]});true');
    await key('Enter');
    await click('audio');
    await check('sound-0');
    await key('ArrowDown','Enter');
    assert.deepEqual(await js(video+'.audioTracks.map(t=>t.enabled)'),[false,true]);
    await key('Back','Back');
    await key('ArrowUp','ArrowDown','ArrowLeft'); await check('fromstart');
    await key('ArrowLeft'); await check('queue');
    await key('Enter');
    await check('watch-1');
    await key('Enter');
    await until(video+'.src.includes("id=second") && !'+video+'.paused && '+video+'.currentTime>0.1');
    await key('ArrowDown','ArrowDown'); await check('description');
    assert.equal(await text('.description-copy'),'No description available.');
    await wait(250);
    await shot('missing-description');
    await key('ArrowUp'); await check('toggle');
    await key('ArrowLeft'); await check('prev');
    await key('ArrowUp');
    assert.ok(await js(hidden));
    await key('MediaTrackPrevious');
    await until(video+'.src.includes("id=first") && '+video+'.currentTime>=18');
    const end=async()=>{
      await js(video+'.currentTime='+video+'.duration-0.25');
      await until(video+'.ended');
    };
    await click('settings');
    await click('repeat');
    await key('Back');
    await js(video+'.currentTime='+video+'.duration-0.25');
    await until(video+'.currentTime<4 && !'+video+'.paused');
    await click('settings');
    await click('repeat');
    await key('Back');
    await end();
    await check('next');
    await shot('up-next');
    const cancel=await js('document.querySelector("[data-action=cancel-next]").getBoundingClientRect().toJSON()');
    await mouse('mousePressed',cancel.x+25,cancel.y+25,1);
    await wait(1100); // Keep Cancel pressed across a countdown tick.
    await mouse('mouseReleased',cancel.x+25,cancel.y+25);
    await check('quick');
    await click('settings');
    await click('autoplay');
    await key('Back','ArrowUp','Enter');
    await until(video+'.currentTime<4 && !'+video+'.paused');
    await end();
    await check('quick');
    assert.equal(await js('!!document.querySelector(".upnext")'),false);
    await click('settings');
    await click('autoplay');
    await key('Back','ArrowUp','Enter');
    await until(video+'.currentTime<4 && !'+video+'.paused');
    await end();
    await check('next');
    await until(video+'.src.includes("id=second") && !'+video+'.paused && '+video+'.currentTime>0.1');
    await end();
    await check('quick');
    await key(413);
    await check('row-3');
    await key('ArrowUp','ArrowUp','ArrowUp');
    await check('row-0');
    console.log('TV overlay, pointer drag, media keys, track cues, speed, queue, cancellation and autoplay passed.');
  }

  await win.loadURL(direct);
  await js(`['indexedDB','localStorage','sessionStorage'].forEach(name=>
    Object.defineProperty(window,name,{get(){throw new DOMException('Unavailable','QuotaExceededError');}}))`);
  assert.ok(await js('navigator.userAgent.includes("Chrome/87.") && typeof require==="undefined"'));
  assert.deepEqual(await js('[innerWidth,innerHeight]'),[1920,1080]);
  await check('network');
  await until('document.querySelector(".discovery")?.innerText.includes("No servers found")');
  await key('ArrowRight','Enter');
  await until('!!document.querySelector(".discovery [role=alert]")');
  await click('refresh');
  await check('server-0');
  assert.match(await text('.choice strong'),/^<clip> & Long name/);
  assert.equal(await js('!!document.querySelector("clip")'),false);
  // The actual NanoCell browser is slightly shorter than the full 16:9 panel.
  await viewport(1536,856);
  assert.deepEqual(await js('[document.documentElement.scrollWidth,document.documentElement.scrollHeight]'),[1536,856]);
  await shot('discovery');
  await viewport(1920,1080);
  await key('ArrowDown','ArrowDown','ArrowDown','ArrowRight','ArrowRight','Enter');
  await check('server-3');
  assert.equal(await text('.choice strong'),'Keenetic & TV');
  await key('Enter');
  await check('row-1');
  assert.match(await text('.directory-path strong'),/Keenetic & TV/);
  assert.equal(await js('getComputedStyle(document.querySelector(".source .scan")).animationName'),'scan');
  await click('source');
  await check('server-3');
  await shot('current');
  await click('more-servers');
  await key('Back');
  await click('source');
  await check('server-3');
  // A missed reply revokes Browse. Rediscovery should retry the same folder.
  await click('refresh');
  await until('document.querySelector(".discovery")?.innerText.includes("No servers found")');
  await key('Back');
  await click('row-1');
  await check('browse-retry');
  assert.match(await text('[role=alert]'),/Change source.*Refresh/);
  await click('source');
  await click('refresh');
  await check('server-0');
  await click('more-servers');
  await key('Enter');
  await check('row-0');
  assert.equal(await text('.feature h1'),'Empty');
  // A background response can decorate Trips without remounting Empty.
  await js('window.emptyRow=document.activeElement; true');
  const cards='[...document.querySelectorAll("[data-action=row-3] .stack img")]';
  await until(cards+'.filter(img=>img.naturalWidth>0).length===3');
  assert.ok(await js('window.emptyRow===document.activeElement && !window.emptyRow.querySelector("img")'));
  assert.equal(await js('new Set('+cards+'.map(img=>getComputedStyle(img).transform)).size'),3);
  const cover=await js(cards+'[0].src');
  await trips();
  const discoveredFrame=await previews(true);
  assert.equal(discoveredFrame,cover);
  await key('Back','Back');
  await check('row-1');
  await until('!document.querySelector("#ui[data-scanning]")');
  // Browse Folders has no files of its own. Its front cover comes from Trips.
  await until('document.querySelector(".entry.selected .stack img")?.naturalWidth>0');
  assert.equal(await js('document.querySelector(".network-art img").src'),cover);
  assert.equal(await js('document.querySelector(".entry.selected .stack img").src'),cover);
  const prints='[...document.querySelectorAll(".prints img")]';
  await until(prints+'.filter(img=>img.naturalWidth>0).length===3');
  assert.deepEqual(await js(prints+'.map(img=>img.src)'),
    await js('[...document.querySelectorAll(".entry.selected .stack img")].map(img=>img.src)'));
  assert.equal(await js('new Set('+prints+'.map(img=>getComputedStyle(img).transform)).size'),3);
  assert.ok(await js(`${prints}.every(img=>{
    const r=img.getBoundingClientRect();
    return r.left>0 && r.width>innerWidth*.1 &&
      r.top>document.querySelector('.directory-path').getBoundingClientRect().bottom &&
      r.right<document.querySelector('.listing').getBoundingClientRect().left &&
      r.bottom<document.querySelector('.feature h1').getBoundingClientRect().top;
  })`));
  await shot('folder-prints');
  // The unvisited branch is complete, including a cycle and a short final
  // response. No Browse (even a background request) during cached navigation.
  const browses=()=>js("performance.getEntriesByName(location.origin+'/browse').length");
  const count=await browses();
  await click('row-2');
  await check('row-0');
  assert.equal(await text('.directory-path span'),'1 of 25');
  assert.equal(await js('document.querySelectorAll(".entry").length'),7);
  assert.ok(await js('!document.querySelector(".pages,[data-action=nextpage],[data-action=prevpage]")'));
  await js('document.querySelector(".listing").dispatchEvent(new WheelEvent("wheel",{bubbles:true,deltaY:1}))');
  await check('row-1');
  await key(...Array(4).fill('ArrowDown'),'Enter');
  await until('document.querySelector("video")?.readyState>=2');
  await click('next');
  await until('document.querySelector("video")?.src.includes("clip7")');
  await click('leave');
  await check('row-7');
  await click('nav-videos');
  await check('row-1');
  await click('nav-folders');
  await check('row-7');
  await key('ArrowUp','Enter','ArrowRight','Back');
  await check('row-8');
  await key(...Array(16).fill('ArrowDown'));
  await check('row-24');
  await shot('continuous');
  await key('Enter');
  await check('row-0');
  assert.equal(await text('.feature h1'),'Cycle');
  await key('Back');
  await check('row-24');
  assert.equal(await browses(),count);
  await key('Back','Back');
  await check('server-3');
  await key('ArrowDown');
  await check('network');
  await shot('sources');
  await key('Enter');
  await check('address');
  await shot('address');
  await key('ArrowDown'); await check('connect');
  await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  const point=await js(`(()=>{
    const r=document.querySelector('input').getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  })()`);
  const mouse=type=>wc.debugger.sendCommand('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  await mouse('mouseMoved');
  await checkFocus(js,'address',true);
  await checkFocus(js,'connect');
  await mouse('mousePressed'); await mouse('mouseReleased');
  await wc.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});
  await check('address');
  // Tab changes native focus. The remote must continue from that control.
  for(const type of ['keyDown','keyUp']){
    await wc.debugger.sendCommand('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  }
  await check('connect');
  await key('ArrowRight'); await check('mode');
  await key('ArrowUp'); await check('address');
  await enterAddress('file:///not-a-server');
  assert.match(await text('[role=alert]'),/HTTP/);
  // Delay the second batch to prove the first three objects are never
  // published as a partial folder. The same request can be promoted in flight.
  await js(`(()=>{
    const fetch=window.fetch;
    window.fetch=(url,options)=>{
      if (!options.body?.includes('<StartingIndex>3</StartingIndex>')) return fetch(url,options);
      window.fetch=fetch;
      return new Promise(resolve=>{window.finishBatch=()=>resolve(fetch(url,options));});
    };
  })()`);
  await enterAddress(server+'/device.xml');
  await check('row-1');
  await until('!!window.finishBatch');
  await key('Enter');
  await check('up');
  assert.equal(await js('document.querySelectorAll(".entry").length'),0);
  await js('window.finishBatch()');
  await check('row-0');
  assert.equal(await text('.directory-path span'),'1 of 4');
  assert.match(await text('.directory-path strong'),/Keenetic & TV/);
  await key('Enter');
  await until('document.querySelector("h1[role=status]").innerText.includes("empty")');
  await key('Back','ArrowDown','Enter');
  assert.match(await contents(),/Loading folder/);
  await key('Back');
  await check('row-1');
  await wait(960);
  assert.equal(await text('.feature h1'),'Slow');

  // The scanner skips a failed branch. A foreground failure can be retried
  // and Back aborts that request even if the late response ignores the signal.
  await until('!document.querySelector("#ui[data-scanning]")');
  await js(`(()=>{
    const fetch=window.fetch;
    window.offsets=[];
    window.fetch=(url,options)=>{
      window.offsets.push(new DOMParser().parseFromString(options.body,'application/xml')
        .querySelector('StartingIndex').textContent);
      if (window.offsets.length===1) return Promise.reject(new TypeError('interrupted'));
      window.fetch=fetch;
      window.retrySignal=options.signal;
      return new Promise(resolve=>{window.finishRetry=()=>resolve(new Response('invalid'));});
    };
  })()`);
  await key('Back','ArrowUp','Enter');
  await check('browse-retry');
  await shot('error');
  await key('Enter');
  await check('up');
  await key('Back');
  assert.deepEqual(await js('window.offsets'),['0','0']);
  assert.ok(await js('window.retrySignal.aborted'));
  await js('window.finishRetry()');
  await check('row-0');
  await key('Enter');
  await check('browse-retry');
  assert.match(await text('[role=alert]'),/no longer/);
  await key('Back','ArrowDown','Enter');
  await check('row-0');
  await trips();
  const manualFrame=await previews(false);
  assert.notEqual(manualFrame,discoveredFrame); // Same object and URLs, different source.
  await key('Back','Enter');
  await check('row-0');
  assert.equal(await js('document.querySelector(".network-art img").src'),manualFrame);
  // Reload the root with a new UpdateID and hold a photo past a filter change.
  await key('Back');
  await js(`(()=>{
    const fetch=window.fetch;
    window.fetch=async (url,options)=>{
      if (options.method==='POST') {
        const response=await fetch(url,options);
        return new Response((await response.text()).replace('<UpdateID>11','<UpdateID>12'));
      }
      if (url.endsWith('/trees.webp')) {
        window.fetch=fetch;
        const response=await fetch(url,options);
        const blob=await response.blob();
        window.photoSignal=options.signal;
        return new Promise(resolve=>{window.finishPhoto=()=>resolve(new Response(blob));});
      }
      return fetch(url,options);
    };
  })()`);
  await click('brand');
  await root();
  await trips();
  await until('document.querySelector(".network-art img")?.naturalWidth===640');
  const updatedFrame=await js('document.querySelector(".network-art img").src');
  assert.notEqual(updatedFrame,manualFrame);
  await key('ArrowDown','ArrowDown');
  await until('!!window.finishPhoto');
  await key('ArrowUp','ArrowUp');
  await click('nav-videos');
  assert.ok(await js('window.photoSignal.aborted'));
  await js('window.finishPhoto()');
  await shot('trips');
  assert.equal(await js('document.querySelector(".network-art img").src'),updatedFrame);
  await click('nav-folders');
  await js('document.querySelector("[data-action=row-5]").focus()');
  await key('ArrowDown'); await check('row-5');
  await key('ArrowLeft'); await check('open');
  assert.equal(await js('document.querySelector(".entry.selected").dataset.action'),'row-0');
  await key('ArrowRight','ArrowRight'); await check('row-0');
  await play('first');
  await check('row-0');
  assert.match(await text('[data-action=open]'),/Resume/);
  await key('ArrowLeft','ArrowRight','ArrowRight','Enter');
  await check('fav');
  assert.equal(await js('document.querySelector("[data-action=fav]").getAttribute("aria-pressed")'),'true');
  await key('ArrowRight','ArrowDown','ArrowDown','ArrowDown');
  await check('row-3');
  assert.equal(await text('[data-action=open]'),'Play video');
  await play('second');
  await check('row-3');
  await key('ArrowDown');
  await until(prints+'.length===1 && '+prints+'[0].naturalWidth>0');
  await shot('long-title');
  assert.match(await text('.feature h1'),/….*#37$/);
  await key('Enter');
  await check('row-0');
  await key('Enter','ArrowDown','ArrowDown');
  await check('description');
  assert.equal(await text('.description-copy'),'Waves & sky');
  assert.equal(await js('!!document.querySelector("[data-action=queue]")'),false);
  await key('ArrowUp'); await check('toggle');
  await key('Back','Back');
  await check('row-0');
  await js('history.back()');
  await check('row-4');
  await key('ArrowDown','Enter');
  await check('retry');
  await key('Enter');
  await until('document.querySelector(".viewpicture img")?.naturalWidth>0');
  await key('Back');
  await check('row-5');
  await click('row-1');
  await until('document.querySelector(".viewpicture img")?.naturalWidth>0');
  assert.equal(await js('document.querySelector(".viewpicture img").src'),server+'/media/lake.webp');
  await key('ArrowRight');
  await until('document.querySelector(".viewpicture img")?.naturalWidth>0');
  assert.equal(await js('document.querySelector(".viewpicture img").src'),server+'/media/trees.webp');
  await key('Back');
  await check('row-2');
  await click('nav-stars');
  await check('row-0');
  assert.match(await text('[data-action=open]'),/Resume/);
  await key('Enter');
  await until('document.querySelector("video")?.currentTime>=10 && !document.querySelector("video").paused');
  assert.match(await js('document.querySelector("video").src'),/id=first&/);
  await key('Back','Back','Back');
  await check('row-2');
  await click('nav-videos');
  assert.equal(await js('document.querySelectorAll(".entry").length'),3);
  await click('nav-folders');
  await key('Back');
  await check('row-3');
  assert.equal(await text('.feature h1'),'Trips & family');
  assert.equal(await text('.directory-path span'),'4 of 4');
  await key('Back');
  await check('row-1');
  await click('source');
  await check('network');
  await key('Back');
  await check('source');
  await key('Back');
  await check('network');
  assert.equal(await text('h1'),'Choose a source');
  console.log('Direct SOAP, nested folders, Back, scrolling, photo retry, duplicate titles and HTTP video passed.');

  // Check parsing through the real source picker and Blood's rendered state.
  for (const [path,message] of [['/upnp/invalid',/invalid XML/],['/upnp/other',/No ContentDirectory/]]) {
    await check('network');
    await key('Enter');
    await enterAddress(server+path);
    await check('browse-retry');
    assert.match(await text('[role=alert]'),message);
    await key('Back');
  }
  await check('network');
  await key('Enter');
  await enterAddress(server+'/device.xml');
  await check('row-1');
  await click('row-3');
  await check('row-0');
  assert.equal(await text('.directory-path span'),'1 of 1');
  assert.ok(await js('!document.querySelector("[data-action=nextpage]")'));
  await key('Back','Back');
  await check('network');
  await key('Enter');
  await click('mode');
  await enterAddress(server+'/ctl/ContentDir');
  await check('browse-retry');
  assert.match(await text('[role=alert]'),/helper/);
  await win.loadURL(helper);
  await check('network');
  await shot('helper');
  await key('ArrowDown','Enter');
  await check('address');
  await key('Back');
  await check('manual');
  await key('ArrowUp');
  await check('network');
  await key('Enter');
  await root();
  await trips();
  await previews(true);
  await watchControls();
  await require('./network-playback.cjs')({evaluate:js,key,check,click,displayed:text,wait});
  await key('ArrowDown','Enter');
  await until('document.querySelector(".viewpicture img")?.naturalWidth>0');
  await key('Enter');
  await js('document.querySelector("[data-action=leave]").focus()');
  // Check between the hide timer and the slide change, then after the redraw.
  await wait(3100);
  const opacity=()=>js('getComputedStyle(document.querySelector(".transport")).opacity');
  assert.equal(await opacity(),'1');
  await until('document.querySelector(".viewpicture img")?.src.endsWith("/trees.webp") && document.querySelector(".viewpicture img").naturalWidth>0');
  await check('leave');
  assert.equal(await opacity(),'1');
  await key('ArrowUp','Enter','ArrowDown','ArrowRight','ArrowRight','Enter');
  await check('rotate');
  assert.equal(await js('document.querySelector(".viewpicture").style.getPropertyValue("--angle")'),'90deg');
  await click('fav');
  await key('Back');
  await check('row-2');
  await click('nav-stars');
  assert.equal(await js('document.querySelectorAll(".entry").length'),2);
  await key('Back','Back');
  await check('row-3');
  assert.deepEqual(outside,[]);
  console.log('CORS-blocked control endpoint works via the fixed helper. Media reached the player directly.');
}
function fail(error){console.error(error.stack || error);app.exit(1);}
setTimeout(()=>fail(Error('Network suite timeout')),90000);
app.whenReady().then(run).then(()=>app.quit()).catch(fail);
