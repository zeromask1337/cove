'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {previewCache,previewBytes,previewLimit,previewRange}=require('../scripts/previews.cjs');
const {createTV}=require('../scripts/tv.cjs');
const {fixture,listen}=require('./dlna-fixture.cjs');

test('thumbnail LRU bounds bytes and entries, revokes URLs and expires failures sooner',async t=>{
  let now=0;
  t.mock.method(Date,'now',()=>now);
  const cache=previewCache(10,3);
  const blob=n=>new Blob([new Uint8Array(n)]);
  cache.put('first',blob(4));
  cache.put('second',blob(4));
  const second=cache.get('second').url;
  const first=cache.get('first').url;
  cache.put('third',blob(4));
  assert.equal(cache.get('first').url,first);
  assert.equal(cache.get('second'),undefined);
  await assert.rejects(fetch(second));
  cache.put('missing',null);
  cache.put('fourth',blob(1));
  assert.equal(cache.get('third'),undefined);
  assert.equal(cache.get('missing').url,'');
  cache.put('oversized',blob(11));
  assert.equal(cache.get('oversized'),undefined);
  now=30001;
  assert.equal(cache.get('missing'),undefined);
  assert.equal(cache.get('first').url,first);
  now=300001;
  assert.equal(cache.get('first'),undefined);
  assert.equal(cache.get('fourth'),undefined);
  await assert.rejects(fetch(first));
});

test('preview reader rejects unwanted types, ignored ranges and oversized chunked bodies',async()=>{
  for (const headers of [{'Content-Type':'text/html'},{'Content-Type':'image/svg+xml'},
      {'Content-Type':'image/jpeg','Content-Length':previewLimit()+1},{'Content-Type':'video/mp4'}]) {
    let cancelled=false;
    const body=new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(65536)); },
      cancel() { cancelled=true; }
    });
    await assert.rejects(previewBytes(new Response(body,{headers})));
    assert.ok(cancelled);
  }
});

test('only current servers can supply bounded preview bytes from their own catalog',async t=>{
  const {server,media}=fixture();
  const upstream=await listen(t,server);
  const host='127.0.0.1';
  const base=upstream+'/upnp/';
  let available=true;
  const findServers=async()=>available?['a','b'].map(udn=>({udn,base,name:udn,control:base+'ctl/ContentDir',version:2})):[];
  const origin=await listen(t,createTV({host,peer:host,control:null,findServers}));
  const post=(path,payload={},from=origin)=>fetch(origin+path,{method:'POST',
    headers:{origin:from,'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const xml=await (await post('/discover')).text();
  const [a,b]=Array.from(xml.matchAll(/<server id="([^"]+)"/g),m=>m[1]);
  const browse=await post('/browse',{server:a,objectId:'trips',start:0});
  const handles=new Map(JSON.parse(browse.headers.get('x-cove-previews')));
  const url='/media/sunset.webm?id=first&part=1';
  const token=handles.get(upstream+url);
  assert.ok(token && handles.has(upstream+'/media/lake.webp?cover'));
  assert.ok(!handles.has(upstream+'/captions.vtt'));
  assert.equal((await post('/preview',{server:b,token})).status,404);
  assert.equal((await post('/preview',{server:a,token:upstream+url})).status,404);
  assert.equal((await post('/preview',{server:a,token},upstream)).status,403);
  assert.deepEqual(media,[]);
  const result=await post('/preview',{server:a,token,url:upstream+'/media/trees.webp'});
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.equal((await result.arrayBuffer()).byteLength,previewLimit());
  assert.deepEqual(media,[{url,range:previewRange()}]);
  available=false;
  await post('/discover');
  assert.equal((await post('/preview',{server:a,token})).status,404);
  assert.equal(media.length,1);
});
