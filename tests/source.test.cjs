'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const {pack} = require('../scripts/pack.cjs');

function localSource(){
  const window = {};
  vm.runInNewContext(fs.readFileSync('app/source.js','utf8'),{window});
  return window.coveSource;
}

test('demo folders preserve the shelf order and independent resume positions',()=>{
  const {rootId,folders,list,favorites} = localSource();
  const root = list(rootId);
  assert.ok(root.every(item=>item.type==='folder' && item.parentId===rootId));
  assert.deepEqual(Array.from(root,item=>item.id),[folders.videos,folders.photos]);
  const videos = list(folders.videos);
  const photos = list(folders.photos);
  for(const item of [...videos,...photos]){
    assert.equal(item.poster,'media/'+item.id+'.webp');
    assert.equal(item.parentId,item.type==='video'?folders.videos:folders.photos);
  }
  assert.deepEqual(Array.from(videos,v=>v.id),['bay','summit','dune','surf','green','night']);
  assert.deepEqual(Array.from(videos,v=>v.at),[8,0,0,12,0,0]);
  assert.ok(videos.every(v=>v.type==='video' && v.src==='media/sunset.webm' && v.seconds===36));
  assert.deepEqual(Array.from(photos,p=>p.id),['cliff','car','hike','ice','camper','river']);
  assert.ok(photos.every((p,i)=>p.type==='photo' && p.src===p.poster && p.day===8+i));
  assert.deepEqual(Array.from(favorites),['green','cliff','river']);
  assert.equal(list('bay').length,0);
  videos[0].at = 20;
  assert.equal(list(folders.videos)[0].at,20);
  assert.equal(list(folders.videos)[3].at,12);
});

test('offline scripts resolve each local asset to one embedded copy',()=>{
  const html = pack('<script src="controls.js"></script><script src="source.js"></script>');
  assert.doesNotMatch(html,/<script src=/);
  assert.equal(html.match(/data:video\/webm;base64,/g).length,1);
  assert.equal(html.match(/data:image\/webp;base64,/g).length,12);
  const window = {};
  const context = vm.createContext({window});
  for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    vm.runInContext(script,context);
  }
  assert.ok(window.coveWasm);
  const local = localSource();
  const packed = window.coveSource;
  for(const folder of local.list(local.rootId)){
    const items = packed.list(folder.id);
    local.list(folder.id).forEach(({src,poster},i)=>{
      for(const [key,file] of Object.entries({src,poster})){
        const url = items[i][key];
        assert.ok(url.startsWith(file.endsWith('.webm')?'data:video/webm;base64,':'data:image/webp;base64,'));
        assert.ok(Buffer.from(url.split(',')[1],'base64').equals(fs.readFileSync('app/'+file)),file);
      }
    });
  }
});
