'use strict';
// Run separately from the offline TV Lab. These origins exist only for the
// lifetime of the test and are bound exclusively to IPv4 loopback.
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {join} = require('node:path');
const {realpathSync} = require('node:fs');
const assert = require('node:assert/strict');
const test = require('node:test');
const {createTV} = require('../scripts/tv.cjs');
const {previewRange} = require('../scripts/previews.cjs');
const {describe} = require('../scripts/discovery.cjs');
const {fixture,listen,rootFolder} = require('./dlna-fixture.cjs');

test('Chromium 87 • direct DLNA and optional helper, nested navigation, video and photos',async t=>{
  const {server,requests,media}=fixture();
  const upstream=await listen(t,server);
  let searches=0;
  async function findServers(){
    searches++;
    if (searches===1 || searches===4) return [];
    if (searches===2) throw Error('Simulated multicast error');
    const device=await describe({url:upstream+'/device.xml',udn:'uuid:fixture'});
    return ['<clip> & '+('Long name '.repeat(11)),'Bedroom','Kitchen'].map((name,i)=>
      ({...device,name,control:upstream+'/unused/'+i})).concat(device);
  }
  const app=await listen(t,createTV({host:'127.0.0.1',peer:'127.0.0.1',control:null,findServers}));
  const helper=await listen(t,createTV({host:'127.0.0.1',peer:'127.0.0.1',control:upstream+'/ctl/ContentDir'}));
  const runtime=realpathSync(join(__dirname,'../.tools/desktop/Electron.app/Contents/MacOS/Electron'));
  const env={...process.env};
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  const child=spawn(runtime,[join(__dirname,'network-renderer.cjs'),app,helper,upstream],{stdio:'inherit',env});
  t.after(()=>{if(child.exitCode===null) child.kill();});
  const [code]=await once(child,'exit');
  assert.equal(code,0);
  assert.equal(searches,5);
  assert.ok(requests.some(r=>r.path==='/ctl/ContentDir' && r.id==='trips'));
  assert.ok(requests.some(r=>r.path==='/upnp/ctl/ContentDir' && r.id==='trips'));
  assert.ok(requests.some(r=>r.id===rootFolder && r.start===6));
  assert.ok(requests.some(r=>r.id==='nested'));
  assert.ok(requests.some(r=>r.id==='unknown' && r.start===1));
  assert.ok(requests.some(r=>r.id==='video' && r.start===24));
  const probes=media.filter(m=>m.range===previewRange());
  assert.ok(probes.some(m=>m.url==='/media/sunset.webm?id=first&part=1'));
  assert.ok(!probes.some(m=>/id=second/.test(m.url)));
  assert.ok(media.some(m=>m.url==='/media/sunset.webm?id=first&part=1' && m.range && m.range!==previewRange()));
  assert.ok(media.some(m=>m.url==='/media/sunset.webm?id=second&part=1'));
  assert.ok(media.some(m=>m.url==='/media/lake.webp'));
  assert.ok(media.some(m=>m.url==='/media/trees.webp'));
});
