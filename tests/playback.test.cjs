'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Run the generated browser adapter with controlled seek ranges and promises.
// The renderer suite separately exercises Chromium's decoder and real timers.
class Media extends EventTarget {
  currentTime = 0;
  duration = 36;
  readyState = 0;
  paused = true;
  seekable = {length:0};
  setAttribute() {}
  removeAttribute() {}
  remove() {}
  load() {}
  pause() { this.paused=true; }
  play() { this.paused=false; return Promise.resolve(); }
  send(event) { this.dispatchEvent(new Event(event)); }
}
async function create() {
  const ui={innerHTML:'',querySelectorAll:()=>[],querySelector:s=>s.startsWith('.active')||s.startsWith('.feature')?null:{style:{}}};
  const screen=Object.assign(new EventTarget(),{classList:{toggle(){}},prepend(){}});
  const window=new EventTarget();
  const video=new Media();
  const document=Object.assign(new EventTarget(),{
    createElement:()=>video,querySelector:()=>null,getElementById:id=>id==='tv'?screen:ui
  });
  let loaded;
  const ready=new Promise(resolve=>{loaded=resolve;});
  const wasm={instantiate:async(...args)=>{
    const instance=await WebAssembly.instantiate(...args);
    setImmediate(loaded);
    return instance;
  }};
  vm.runInNewContext(fs.readFileSync('app/bridge.js','utf8'),{
    document,window,location:{protocol:'file:'},HTMLVideoElement:Media,HTMLImageElement:class {},
    TextDecoder,TextEncoder,atob,WebAssembly:wasm,setTimeout:()=>0,clearTimeout,console
  });
  await ready;
  const click=id=>{
    const button=Object.assign(new EventTarget(),{closest:()=>({dataset:{action:id}})});
    const event=new Event('click');
    Object.defineProperty(event,'target',{value:button});
    screen.dispatchEvent(event);
  };
  return {ui,video,click};
}

test('resume waits for seek ranges and respects a pause during loading',async()=>{
  const {video,ui,click}=await create();
  click('open');
  video.readyState=1;
  video.send('loadedmetadata');
  video.send('timeupdate');
  assert.ok(video.paused);
  click('quick');
  click('jumpforward');
  click('confirm-seek');
  video.seekable={length:1,start:()=>0,end:()=>video.duration};
  video.readyState=3;
  video.send('canplay');
  assert.ok(video.paused);
  assert.equal(video.currentTime,18);
  video.send('seeked');
  click('leave');
  assert.match(ui.innerHTML,/Resume 0:18/);
});

test('a seek during loading resumes only if the decoded video continues past the target',async()=>{
  for (const duration of [35.5,36,36.5]) {
    const {video,click}=await create();
    click('open');
    // From 8s, three steps reach the advertised end of 36s.
    for (let i=0;i<3;i++) { click('jumpforward'); click('confirm-seek'); }
    video.duration=duration;
    video.seekable={length:1,start:()=>0,end:()=>duration};
    video.readyState=3;
    video.send('canplay');
    assert.equal(video.currentTime,Math.min(36,duration));
    assert.equal(video.paused,duration<=36);
  }
});

test('a stream without seeking keeps the timestamp and permits a fresh start',async()=>{
  const {video,ui,click}=await create();
  click('open');
  video.readyState=3;
  video.send('canplay');
  assert.match(ui.innerHTML,/cannot seek/);
  assert.match(ui.innerHTML,/Start over/);
  assert.ok(video.paused);
  click('leave');
  assert.match(ui.innerHTML,/Resume 0:08/);
  click('restart');
  video.send('canplay');
  assert.doesNotMatch(ui.innerHTML,/cannot seek/);
  assert.ok(!video.paused);
  assert.equal(video.currentTime,0);
});

test('a rejected play request offers recovery without moving the playhead',async()=>{
  const {video,ui,click}=await create();
  video.play=()=>Promise.reject({name:'NotAllowedError'});
  click('restart');
  await Promise.resolve();
  assert.match(ui.innerHTML,/blocked/);
  assert.ok(video.paused);
  assert.equal(video.currentTime,0);
});

test('late events and play rejection after Back cannot change the viewer',async()=>{
  const {video,ui,click}=await create();
  let reject;
  video.play=()=>new Promise((_,fail)=>{reject=fail;});
  click('restart');
  click('leave');
  const html=ui.innerHTML;
  video.send('error');
  video.send('playing');
  reject(new Error('interrupted'));
  await Promise.resolve();
  assert.equal(ui.innerHTML,html);
  assert.match(html,/After Hours/);
});
