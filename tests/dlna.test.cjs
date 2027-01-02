'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {address,readText} = require('../scripts/browser-host.cjs');
const {createTV,browse} = require('../scripts/tv.cjs');
const {fixture,listen,rootFolder} = require('./dlna-fixture.cjs');
const host='127.0.0.1';

test('the loopback video fixture returns the requested byte range',async t=>{
  const base=await listen(t,fixture().server);
  const url=base+'/media/sunset.webm';
  const file=Buffer.from(await (await fetch(url)).arrayBuffer());
  const part=await fetch(url,{headers:{Range:'bytes=1024-2047'}});
  assert.equal(part.status,206);
  assert.equal(part.headers.get('content-range'),'bytes 1024-2047/'+file.length);
  assert.equal(part.headers.get('content-type'),'video/webm');
  assert.deepEqual(Buffer.from(await part.arrayBuffer()),file.subarray(1024,2048));
});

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

test('the helper serves one peer and a fixed upstream, rejects unsolicited writes and has no arbitrary media route',async t=>{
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
  assert.deepEqual(requests,[{id:rootFolder,start:3,count:32,path:'/ctl/ContentDir'}]);
  assert.deepEqual(actions,['"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"']);
  const fault=await post({objectId:'missing',start:0});
  assert.equal(fault.status,500);
  assert.match(await fault.text(),/<errorCode>701/);
});
