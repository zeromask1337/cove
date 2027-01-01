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
      const evt=k==='Back'?{keyCode:461}:typeof k==='number'?{keyCode:k}:{key:k};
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
    assert.equal(await js('document.querySelectorAll(".active").length'),1);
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
    assert.match(await text('.directory-path span'),/1–3 of 9/);
  }
  async function trips(){
    await key('ArrowRight','Enter');
    await check('row-0');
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
    await until('!document.querySelector("video").seeking && Math.abs(document.querySelector("video").currentTime-'+(before+10)+')<0.1');
    await key('Back');
    assert.ok(!await js('document.querySelector("video")'));
  }

  await win.loadURL(direct);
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
  assert.equal(await js('getComputedStyle(document.activeElement).outlineStyle'),'none');
  assert.equal(await js('getComputedStyle(document.activeElement).boxShadow'),'none');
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
  await click('source');
  await check('server-3');
  await shot('current');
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
  await checkFocus(js,'address');
  await enterAddress('file:///not-a-server');
  assert.match(await text('[role=alert]'),/HTTP/);
  await enterAddress(server+'/device.xml');
  await root();
  assert.match(await text('.directory-path strong'),/Keenetic & TV/);
  await key('Enter');
  await until('document.querySelector("[role=status]").innerText.includes("empty")');
  await key('Back','ArrowDown','Enter');
  assert.match(await contents(),/Loading folder/);
  await key('Back');
  await check('row-1');
  await wait(960);
  assert.equal(await text('.feature h1'),'Slow');

  // Fail a page request, then hold the retry until after Back. Both requests
  // must use the server's offset of three and the old row must survive.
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
  await key('ArrowRight','Enter');
  await check('browse-retry');
  await key('Enter');
  await check('up');
  await key('Back');
  assert.deepEqual(await js('window.offsets'),['3','3']);
  assert.ok(await js('window.retrySignal.aborted'));
  await js('window.finishRetry()');
  await check('row-1');
  assert.equal(await text('.feature h1'),'Slow');
  await key('ArrowRight','Enter');
  await check('row-0');
  await key('Enter');
  await check('browse-retry');
  assert.match(await text('[role=alert]'),/no longer/);
  await shot('error');
  await key('Enter');
  await until('document.querySelector("[role=status]").innerText.includes("empty")');
  await key('Back','ArrowRight','Enter');
  await until('document.querySelector("[role=status]").innerText.includes("No videos")');
  await click('prevpage');
  await check('row-0');
  await key('ArrowDown','Enter');
  await check('row-0');
  assert.equal(await text('.feature h1'),'Twin <clip> & "waves"');
  await shot('trips');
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
  await shot('long-title');
  assert.match(await text('.feature h1'),/….*#37$/);
  await key('Enter');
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
  await key('Back');
  await key('Back');
  await check('row-2');
  await click('nav-videos');
  assert.equal(await js('document.querySelectorAll(".entry").length'),3);
  await click('nav-folders');
  await key('Back');
  await check('row-1');
  assert.equal(await text('.feature h1'),'Trips & family');
  assert.match(await text('.directory-path span'),/4–6 of 9/);
  await key('Back');
  await check('row-1');
  await click('source');
  await check('network');
  await key('Back');
  await check('source');
  await key('Back');
  await check('network');
  assert.equal(await text('h1'),'Choose a source');
  console.log('Direct SOAP, nested folders, Back, paging, photo retry, duplicate titles and HTTP video passed.');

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
  assert.equal(await text('.directory-path span'),'1–1');
  assert.ok(await js('!!document.querySelector("[data-action=nextpage]")'));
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
  await require('./network-playback.cjs')({evaluate:js,key,check,click,displayed:text,wait});
  await check('row-0');
  await key('ArrowDown','Enter');
  await until('document.querySelector(".viewpicture img")?.naturalWidth>0');
  await key('Enter');
  await until('document.querySelector(".viewpicture img")?.src.endsWith("/trees.webp")');
  await key('Enter','ArrowDown','ArrowRight','ArrowRight','Enter');
  await check('rotate');
  assert.equal(await js('document.querySelector(".viewpicture").style.getPropertyValue("--angle")'),'90deg');
  await click('fav');
  await key('Back');
  await check('row-2');
  await click('nav-stars');
  assert.equal(await js('document.querySelectorAll(".entry").length'),2);
  await key('Back','Back');
  await check('row-1');
  assert.deepEqual(outside,[]);
  console.log('CORS-blocked control endpoint works via the fixed helper. Media reached the player directly.');
}
function fail(error){console.error(error.stack || error);app.exit(1);}
setTimeout(()=>fail(Error('Network suite timeout')),90000);
app.whenReady().then(run).then(()=>app.quit()).catch(fail);
