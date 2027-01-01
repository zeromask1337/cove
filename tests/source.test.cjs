'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const {pack} = require('../scripts/pack.cjs');
const bind = require('../app/bridge.js');

test('Blood renders the demo shelves in order and resolves each local media file',()=>{
  let html, mounted;
  const {dispatch}=bind({
    render:(_,markup)=>{html=markup;},mount:(...args)=>{mounted=args;},
    release(){},timer(){},media:()=>0,play(){},progress(){},tools(){}
  });
  dispatch('start');
  for(const [group,ids] of [['videos',['bay','summit','dune','surf','green','night']],
                           ['photos',['cliff','car','hike','ice','camper','river']]]) {
    dispatch('click','nav-'+group);
    assert.deepEqual([...html.matchAll(/src='media\/(\w+)\.webp'/g)].map(m=>m[1]),ids);
    for(const [index,id] of ids.entries()) {
      dispatch('click',index?'file-'+id:'open');
      const poster='media/'+id+'.webp';
      assert.deepEqual(mounted.slice(0,3),group==='videos'?['video','media/sunset.webm',poster]:['photo',poster,poster]);
      dispatch('click','leave');
    }
  }
});

test('one generated bridge runs locally and packs one copy of every asset',()=>{
  assert.deepEqual(fs.readdirSync('app').filter(name=>name.endsWith('.js')),['bridge.js']);
  const html=pack(fs.readFileSync('app/index.html','utf8'));
  assert.doesNotMatch(html,/<script src=/);
  assert.equal(html.match(/data:video\/webm;base64,/g).length,1);
  assert.equal(html.match(/data:image\/webp;base64,/g).length,12);
  const assets=JSON.parse(html.match(/window.coveMedia=(.*);\n/)[1]);
  for(const name of fs.readdirSync('app/media').filter(f=>/\.web[mp]$/.test(f))) {
    assert.ok(Buffer.from(assets[name].split(',')[1],'base64').equals(fs.readFileSync('app/media/'+name)),name);
  }
  assert.ok(html.includes(fs.readFileSync('app/bridge.js','utf8')));
});
