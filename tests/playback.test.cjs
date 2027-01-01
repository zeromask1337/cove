'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

// Chromium exercises the real decoder in cinema.cjs. Here we control exactly
// when metadata, seek ranges and play promises become available.
const window = {};
const document = {createElement:()=>new Media()};
for (const script of ['controls','playback']) {
  vm.runInNewContext(fs.readFileSync('app/'+script+'.js','utf8'),{window,document});
}
const moduleBytes = Buffer.from(window.coveWasm,'base64');
const controls = new WebAssembly.Instance(new WebAssembly.Module(moduleBytes)).exports;
controls.__wasm_call_ctors?.();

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

function create(at=8) {
  const item = {at,seconds:36,src:'sample.webm'};
  const changes = [];
  const player = new window.CovePlayback(item,controls,()=>changes.push('state'),()=>changes.push('time'));
  const open = (fromStart=false)=>player.open({prepend(){}},fromStart,true);
  return {player,video:player.video,item,changes,open};
}

test('resume waits for seek ranges and respects a pause during loading',()=>{
  const {player,video,item,open}=create();
  open();
  video.readyState=1;
  video.send('loadedmetadata');
  video.send('timeupdate');
  assert.equal(item.at,8);
  assert.ok(video.paused);
  player.toggle();
  player.jump(1);
  video.seekable={length:1,start:()=>0,end:()=>video.duration};
  video.readyState=3;
  video.send('canplay');
  assert.ok(video.paused);
  assert.equal(video.currentTime,18);
  video.send('seeked');
  assert.equal(item.at,18);
});

test('a stream without seeking keeps the timestamp and permits a fresh start',()=>{
  const {player,video,item,open}=create();
  open();
  video.readyState=3;
  video.send('canplay');
  assert.match(player.error,/seek/);
  assert.ok(player.canRestart && video.paused);
  player.close();
  assert.equal(item.at,8);

  const fresh=create(item.at);
  fresh.open(true);
  fresh.video.readyState=3;
  fresh.video.send('canplay');
  assert.equal(fresh.player.error,'');
  assert.ok(fresh.player.playing);
  assert.equal(fresh.item.at,0);
});

test('a rejected play request offers recovery without moving the playhead',async()=>{
  const {player,video,open}=create(0);
  video.play=()=>Promise.reject({name:'NotAllowedError'});
  open();
  await Promise.resolve();
  assert.match(player.error,/blocked/);
  assert.ok(!player.playing);
  assert.equal(video.currentTime,0);
});

test('late events and play rejection after Back cannot change the viewer',async()=>{
  const {player,video,changes,open}=create(0);
  let reject;
  video.play=()=>new Promise((_,fail)=>{reject=fail;});
  open();
  player.close();
  video.send('error');
  video.send('playing');
  reject(new Error('interrupted'));
  await Promise.resolve();
  assert.deepEqual(changes,[]);
  assert.equal(player.error,'');
});
