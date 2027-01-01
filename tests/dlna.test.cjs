'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const {address,browse,readText,pageSize} = require('../app/dlna.js');
const {createTV} = require('../scripts/tv.cjs');
const {fixture,listen,rootFolder} = require('./dlna-fixture.cjs');
const host='127.0.0.1';

test('only bounded BrowseDirectChildren requests can be constructed',async()=>{
  for (const bad of ['','/path','ftp://example.invalid','file:///path','http://name:pass@localhost']) {
    assert.throws(()=>address(bad));
  }
  for(const start of [-1,0.5,'100',Infinity,2**32]) assert.throws(()=>browse('0',start));
  assert.throws(()=>browse('',0));
  const options=browse('a&b<42>',5);
  assert.match(options.body,/<ObjectID>a&amp;b&lt;42&gt;<\/ObjectID>/);
  assert.match(options.body,/<BrowseFlag>BrowseDirectChildren<\/BrowseFlag>/);
  assert.equal(options.headers.SOAPAction,'"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"');
  await assert.rejects(readText(new Response('x'.repeat(2*1024*1024+1))),/too much data/);
});

test('the helper serves one peer and a fixed upstream, rejects unsolicited writes and never relays media',async t=>{
  const {server,requests,actions}=fixture();
  const upstream=await listen(t,server);
  const control=upstream+'/ctl/ContentDir';
  assert.throws(()=>createTV({host,peer:host,control:'http://example.invalid/ctl'}));
  const denied=await listen(t,createTV({host,peer:'127.0.0.2',control}));
  assert.equal((await fetch(denied)).status,403);
  const base=await listen(t,createTV({host,peer:host,control}));
  const index=await (await fetch(base)).text();
  assert.ok(index.includes('name="cove-control" content="'+control+'"'));
  assert.ok(!index.includes('<script src='));
  assert.deepEqual(requests,[]);
  const post=(payload,origin=base)=>fetch(base+'/browse',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await fetch(base+'/media/sunset.webm')).status,404);
  assert.equal((await fetch(base+'/browse',{method:'PUT'})).status,404);
  assert.equal((await post({objectId:'0',start:0},'http://other.invalid')).status,403);
  assert.equal((await post({objectId:'0',start:-1})).status,400);
  assert.equal((await post({objectId:'0'.repeat(17000),start:0})).status,413);
  assert.deepEqual(requests,[]);
  const result=await post({objectId:rootFolder,start:3,url:upstream+'/other',action:'DestroyObject'});
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.match(await result.text(),/Trips &amp;amp; family/);
  assert.deepEqual(requests,[{id:rootFolder,start:3,count:6,path:'/ctl/ContentDir'}]);
  assert.deepEqual(actions,['"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"']);
  const fault=await post({objectId:'missing',start:0});
  assert.equal(fault.status,500);
  assert.match(await fault.text(),/<errorCode>701/);
});

function folders(source) {
  const window={CoveDLNA:{pageSize}};
  for(const file of ['controls','folders']) {
    vm.runInNewContext(fs.readFileSync('app/'+file+'.js','utf8'),{window,setTimeout,clearTimeout,AbortController});
  }
  const controls=new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(window.coveWasm,'base64'))).exports;
  controls.__wasm_call_ctors?.();
  return new window.CoveFolders(source,controls,()=>{});
}

test('Back cancels a late child or page, and retry retains the server cursor',async()=>{
  const listing={start:0,returned:2,total:5,next:2,items:[
    {type:'folder',title:'A',id:'a',objectId:'one'},{type:'folder',title:'B',id:'b',objectId:'two'}]};
  const calls=[];
  const browser=folders({rootId:'0',list:(id,start,signal)=>new Promise((resolve,reject)=>{
    calls.push({id,start,signal,resolve,reject});
  })});
  const first=browser.load();
  calls[0].resolve(listing);
  await first;
  browser.select(1);
  const pending=browser.enter(browser.items[1]);
  assert.equal(calls[1].id,'two');
  assert.ok(browser.back());
  assert.ok(calls[1].signal.aborted);
  calls[1].resolve({items:[]});
  await pending;
  assert.equal(browser.current.picked,'b');
  const next=browser.turn(true);
  calls[2].reject(Error('connection interrupted'));
  await next;
  assert.match(browser.pending.error,/interrupted/);
  const retry=browser.retry();
  assert.equal(calls[3].start,2);
  assert.ok(browser.back());
  calls[3].resolve({items:[]});
  await retry;
  assert.equal(browser.current.picked,'b');
  assert.equal(browser.current.page.start,0);
  assert.equal(browser.pending,null);
});

test('favorite pages restore the nearest surviving row without a server fetch',()=>{
  const browser=folders({});
  for(let i=0;i<8;i++) browser.favorite({type:'video',id:String(i)});
  browser.filter('stars');
  assert.equal(browser.items.length,6);
  browser.turn(true);
  browser.select(1);
  browser.favorite(browser.items[1]);
  assert.equal(browser.current.picked,'6');
  browser.favorite(browser.items[0]);
  assert.equal(browser.current.page.start,0);
  assert.equal(browser.items.length,6);
});
