'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const {pack} = require('../scripts/pack.cjs');
const bind = require('../app/bridge.js');
const {address} = require('../scripts/browser-host.cjs');

test('startup and Back stay on the chooser until a server is selected',()=>{
  let html, focus, history;
  const requests=[];
  const {dispatch,keydown}=bind({
    render:(_,markup,key,back)=>{html=markup; focus=key; history=!!back;},
    url:address,abort(){},request:(...args)=>requests.push(args)
  });
  dispatch('start');
  assert.match(html,/Choose a source/);
  assert.match(html,/Connect manually/);
  assert.equal(focus,'network');
  assert.equal(history,false);
  assert.doesNotMatch(html,/<img|<video|data-action='(?:cancel|demo|open)'/);
  keydown('GoBack','network',461);
  assert.equal(focus,'network');
  keydown('Enter',focus);
  assert.equal(focus,'address');
  assert.equal(history,true);
  dispatch('input','http://localhost/device.xml');
  dispatch('back');
  assert.equal(focus,'network');
  assert.deepEqual(requests,[]);
  dispatch('click','network');
  assert.match(html,/value='http:\/\/localhost\/device.xml'/);
  dispatch('click','connect');
  assert.equal(requests.length,1);
  assert.equal(requests[0][0],'http://localhost/device.xml');
  dispatch('back');
  assert.equal(focus,'network');
  assert.equal(history,false);
});

test('one generated bridge runs locally and packs without library content',()=>{
  assert.deepEqual(fs.readdirSync('app').filter(name=>name.endsWith('.js')),['bridge.js']);
  assert.ok(!fs.existsSync('app/media'));
  const html=pack(fs.readFileSync('app/index.html','utf8'));
  assert.doesNotMatch(html,/<script src=|<link rel="stylesheet"|coveMedia|data:(?:video|image)\//);
  assert.ok(html.includes(fs.readFileSync('app/bridge.js','utf8')));
  const wasm=Buffer.from(html.match(/atob\('([^']+)'\)/)[1],'base64');
  assert.doesNotMatch(wasm.toString('utf8'),/After Hours|Offline demo|media\/sunset|Toshiba via Keenetic/);
});
