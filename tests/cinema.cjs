'use strict';
const fs = require('fs');
const checkFocus = require('./focus.cjs');
const path = require('path');
const assert = require('assert').strict;
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
module.exports = async ({win,evaluate,data}) => {
  const active = () => evaluate('document.querySelector("#tv .active")?.dataset.action');
  const displayed = sel=>evaluate('document.querySelector('+JSON.stringify(sel)+')?.innerText');
  const click = key => evaluate('document.querySelector("[data-action='+key+']").click()');
  async function check(key){
    assert.equal(await active(),key);
    await checkFocus(evaluate,key);
  }
  async function key(...keys){
    for(const k of keys) {
      const evt = k==='Back'?{key:'GoBack',keyCode:461}:{key:k};
      await evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,...'+JSON.stringify(evt)+'}))');
    }
  }
  const seconds = stamp=>stamp.split(':').reduce((n,c)=>60*n+Number(c),0);
  // Record the position at the call boundary. Even the native play event
  // can arrive seconds late on the throttled renderer. Always run Chromium's
  // implementation, then check the actual playhead and decoded frames below.
  await evaluate(`(()=>{
    window.cinemaStarts=new WeakMap();
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      window.cinemaStarts.set(this,this.currentTime);
      return play.call(this);
    };
  })()`);
  const media = () => evaluate(`(()=>{
    const v=document.querySelector('#tv video');
    return {
      count:document.querySelectorAll('video').length,
      alert:!!document.querySelector('#tv [role=alert]'),
      focus:document.activeElement.dataset.action,
      elapsed:document.querySelector('#elapsed')?.innerText,
      ...(v && {
        start:window.cinemaStarts.get(v), time:v.currentTime, duration:v.duration, width:v.videoWidth, height:v.videoHeight,
        ready:v.readyState, seeking:v.seeking, paused:v.paused, ended:v.ended,
        frames:v.webkitDecodedFrameCount ?? v.getVideoPlaybackQuality().totalVideoFrames,
        error:v.error?.code, same:v===window.cinemaTestVideo
      })
    };
  })()`);
  async function until(label,accept,timeout=8000) {
    const deadline=Date.now()+timeout;
    let state;
    do {
      state=await media();
      if(accept(state)) return state;
      await wait(60);
    } while(Date.now()<deadline);
    throw Error('Timed out waiting for '+label+' '+JSON.stringify(state));
  }
  async function playing(start) {
    // The first decoder startup and metadata events can be slow under CPU throttling.
    const first=await until(start===undefined?'retry playback':'playback at '+start,v=>v.ready>=2 && !v.seeking && !v.paused &&
      !v.alert && v.start!==undefined,25000);
    if(start!==undefined) {
      assert.ok(Math.abs(first.start-start)<0.01,'Expected play at '+start+', got '+first.start);
      assert.ok(first.time>=start-0.1,'Playback did not reach '+start);
    }
    assert.equal(first.count,1);
    assert.deepEqual([first.width,first.height],[640,360]);
    assert.ok(Math.abs(first.duration-36)<0.1);
    await evaluate('window.cinemaTestVideo=document.querySelector("#tv video"); true');
    await until('advancing video frames',v=>v.count===1 && v.same && !v.paused && !v.seeking &&
      v.time>=first.time+0.25 && v.frames>first.frames);
  }
  async function pause() {
    await key('Enter');
    const stopped=await until('pause',v=>v.same && v.paused && !v.seeking);
    await wait(350);
    const after=await media();
    assert.ok(after.same && after.paused && Math.abs(after.time-stopped.time)<0.02,'Pause drifted');
    return after.time;
  }
  async function jump(direction,target) {
    await key(direction);
    await until('paused seek to '+target,v=>v.same && v.paused && !v.seeking &&
      Math.abs(v.time-target)<0.08 && v.elapsed && seconds(v.elapsed)===Math.floor(v.time));
  }
  async function failMedia() {
    await evaluate(`(()=>{
      const v=document.querySelector('#tv video');
      v.src='data:video/webm;base64,AAAA';
      v.load();
    })()`);
    await until('focused Retry after media failure',v=>v.alert && v.focus==='retry');
    await check('retry');
  }
  async function leaveVideo(action) {
    await key('Back');
    await check(action);
    await until('video removed',v=>!v.count && !v.alert);
    assert.ok(await evaluate('window.cinemaTestVideo.paused'),'Detached video still playing');
    await evaluate('delete window.cinemaTestVideo');
  }
  async function shot(id) {
    await evaluate('Promise.all([...document.images].map(img=>img.decode())).then(()=>true)');
    await wait(350);
    const rects = await evaluate(`(()=>{
      const tv=document.querySelector('#tv');
      const elements=[...document.querySelectorAll('#tv button:not(:disabled),#tv h1')];
      const out=elements.filter(el=>{
        const r=el.getBoundingClientRect();
        return r.left<19 || r.right>innerWidth-19 || r.top<19 || r.bottom>innerHeight-19 ||
          el.scrollWidth>el.clientWidth+3;
      }).map(el=>[el.dataset.action,el.innerText,el.scrollWidth,el.clientWidth]);
      if(document.documentElement.scrollHeight>innerHeight || document.documentElement.scrollWidth>innerWidth) out.push('scrollbars');
      if(tv.clientHeight!==innerHeight) out.push([tv.clientHeight,innerHeight]);
      return out;
    })()`);
    assert.deepEqual(rects,[],id+' overflows '+JSON.stringify(rects));
    const capture=await win.webContents.capturePage();
    fs.writeFileSync(path.join(data,'cove-'+id+'.png'),capture.toPNG());
    console.log(id,await active());
  }
  assert.equal(await evaluate('typeof require'),'undefined');
  assert.equal(await evaluate('typeof desktop'),'undefined');
  assert.equal(await evaluate('navigator.userAgent.includes("Chrome/87.")'),true);
  // Chromium 87 instantiates modules over 4 KiB asynchronously.
  await until('Blood startup',v=>v.focus==='open');
  assert.equal(await evaluate('document.getElementById("tv").className'),'cinema');
  assert.equal(await evaluate('!!document.querySelector("#variants")'), false);
  assert.equal(await displayed('.hero h1'),'After Hours');
  assert.match(await displayed('.hero .primary'),/^Resume\s+0+:08$/);
  assert.equal(await displayed('[data-action=restart]'),'Start over');
  assert.equal((await media()).count,0);
  await check('open');
  await shot('cinema');
  await key('ArrowUp'); await check('nav-videos');
  await key('ArrowRight'); await check('nav-photos');
  assert.equal(await evaluate('document.querySelector("nav .current").dataset.action'),'nav-videos');
  await key('ArrowLeft','ArrowLeft'); await check('brand');
  await key('ArrowDown'); await check('open');
  await key('Enter');
  await playing(8);
  await check('quick');
  assert.equal(seconds(await displayed('.timebar span:last-child')),36);
  const from=await pause();
  await jump('ArrowRight',from+10);
  await shot('video');
  await jump('ArrowLeft',from);
  if(from>10) await jump('ArrowLeft',from-10);
  await jump('ArrowLeft',0);
  await jump('ArrowRight',10);
  await key('ArrowDown'); await check('toggle');
  assert.ok((await media()).same);
  await shot('transport');
  await key('Enter');
  const resumed=await until('transport play',v=>v.same && !v.paused && v.time>10.2);
  await click('fav'); await check('fav');
  assert.equal(await evaluate('document.querySelector("[data-action=fav]").getAttribute("aria-pressed")'),'true');
  await until('uninterrupted favorite redraw',v=>v.count===1 && v.same && !v.paused && v.time>resumed.time+0.2);
  await key('ArrowUp'); await check('quick');
  assert.ok((await media()).same);
  await leaveVideo('open');
  assert.ok((await displayed('.hero .primary')).startsWith('Resume'));
  await key('ArrowRight'); await check('restart');
  await key('Enter'); await playing(0);
  await leaveVideo('open');

  // The covers share a clip, but their saved positions are independent.
  await key('ArrowDown','ArrowRight','Enter'); await check('quick');
  assert.equal(await displayed('.viewerinfo h1'),'Desert Roads');
  await playing(0);
  const saved=(await pause())+10;
  await jump('ArrowRight',saved);
  await leaveVideo('file-dune');
  await key('ArrowRight','Enter');
  assert.equal(await displayed('.viewerinfo h1'),'Pacific Break');
  await playing(12);
  // Let Chromium deliver the natural ended event without waiting out the clip.
  await evaluate('window.cinemaTestVideo.currentTime=window.cinemaTestVideo.duration-0.7');
  await until('end of clip',v=>v.ended && v.paused && v.elapsed && seconds(v.elapsed)===36);
  await key('Enter'); await playing(0);
  await leaveVideo('file-surf');

  await key('ArrowLeft','Enter');
  await playing(saved);
  const at=await pause();
  await jump('ArrowRight',at+10);
  await jump('ArrowRight',at+20);
  await jump('ArrowRight',36);
  await click('more'); await click('fromstart');
  await playing(0);
  await failMedia();
  await shot('error');
  await key('Enter'); await playing();
  await failMedia();
  await leaveVideo('file-dune');
  await key('ArrowUp','ArrowUp','ArrowRight','Enter');
  await check('open');
  assert.equal(await displayed('.hero h1'),'Across the lake');
  await shot('photos');
  await key('Enter','ArrowRight'); await check('quick');
  assert.equal((await media()).count,0);
  assert.equal(await displayed('.viewerinfo h1'),'Pine forest');
  await shot('photo');
  await key('ArrowDown','ArrowRight','ArrowRight','Enter'); await check('rotate');
  assert.equal(await evaluate('document.querySelector(".viewpicture").style.getPropertyValue("--angle")'),'90deg');
  await click('fav'); await key('Back'); await check('open');
  await click('nav-stars');
  assert.ok(await evaluate('!!document.querySelector("[data-action=file-car]")'));
  assert.equal(await displayed('.hero h1'),'After Hours');
  await key('Back'); await check('open');
  assert.equal(await displayed('.hero h1'),'Pine forest');
  await key('Enter','Enter');
  const title=await displayed('.viewerinfo h1');
  await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  await evaluate('document.querySelector("[data-action=leave]").focus()');
  await check('leave');
  await wait(4350);
  assert.notEqual(await displayed('.viewerinfo h1'),title);
  await check('leave');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".transport")).opacity'),'1');
  await key('ArrowUp','Enter','Back','Back');
  await check('open');
  assert.equal(await displayed('.hero h1'),'After Hours');
  assert.equal(await evaluate('document.querySelector("#tv").className'),'cinema');
  console.log('Cinema playback, navigation, controls, slideshow and focus checks passed.');
};
