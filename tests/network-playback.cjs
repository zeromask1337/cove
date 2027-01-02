'use strict';
const assert = require('assert').strict;

// Run against the same exported app and range server as the folder checks.
module.exports = async ({evaluate,key,check,click,displayed,wait}) => {
  const seconds = stamp=>stamp.split(':').reduce((n,c)=>60*n+Number(c),0);
  // Record the position at the call boundary. Even the native play event
  // can arrive seconds late during decoder startup. Always run Chromium's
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
    // The first decoder startup and metadata events can be slow.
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
    await key(direction,'Enter');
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
    if(await evaluate('!!document.querySelector(".movie.show-tools .watch")')) await key('Back');
    await key('Back');
    await check(action);
    await until('video removed',v=>!v.count && !v.alert);
    assert.ok(await evaluate('window.cinemaTestVideo.paused'),'Detached video still playing');
    await evaluate('delete window.cinemaTestVideo');
  }
  await key('Enter');
  await playing(0);
  await check('quick');
  assert.equal(seconds(await displayed('.timebar span:last-child')),36);
  const from=await pause();
  await key('ArrowDown','ArrowUp');
  assert.ok(await evaluate('!!document.querySelector(".movie:not(.show-tools) video")'));
  await jump('ArrowRight',from+10);
  await jump('ArrowLeft',from);
  await jump('ArrowLeft',0);
  await jump('ArrowRight',10);
  await key('ArrowDown'); await check('toggle');
  assert.ok((await media()).same);
  await key('Enter');
  const resumed=await until('transport play',v=>v.same && !v.paused && v.time>10.2);
  await click('fav'); await check('fav');
  assert.equal(await evaluate('document.querySelector("[data-action=fav]").getAttribute("aria-pressed")'),'true');
  await until('uninterrupted favorite redraw',v=>v.count===1 && v.same && !v.paused && v.time>resumed.time+0.2);
  await key('ArrowUp');
  assert.ok(await evaluate('!!document.querySelector(".movie:not(.show-tools) video")'));
  assert.ok(!(await media()).paused);
  const saved=await pause();
  await leaveVideo('row-0');
  assert.match(await displayed('[data-action=open]'),/Resume/);
  await key('Enter');
  await playing(saved);
  await leaveVideo('row-0');
  await key('ArrowLeft','ArrowRight'); await check('restart');
  await key('Enter'); await playing(0);
  // Let Chromium deliver the natural ended event without waiting out the clip.
  await evaluate('window.cinemaTestVideo.currentTime=window.cinemaTestVideo.duration-0.7');
  await until('end of clip',v=>v.ended && v.paused && v.focus==='next');
  await key('Back'); await check('quick');
  await key('Enter'); await playing(0);
  const at=await pause();
  for(let target=at+10;target<36;target+=10) await jump('ArrowRight',target);
  await jump('ArrowRight',36);
  assert.equal((await media()).focus,'quick');
  await click('fromstart');
  await playing(0);
  await failMedia();
  await key('Enter'); await playing();
  await failMedia();
  await leaveVideo('open');
  await key('ArrowRight','ArrowRight');
  await check('row-0');
  console.log('Range playback, pause, seek, resume, restart, end and retry passed.');
};
