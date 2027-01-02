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
  assert.match(result.headers.get('content-type'),/^image\/jpeg/);
  assert.ok((await result.arrayBuffer()).byteLength<=128*1024);
  assert.deepEqual(media,[{url,range:previewRange()}]);
  available=false;
  await post('/discover');
  assert.equal((await post('/preview',{server:a,token})).status,404);
  assert.equal(media.length,1);
});

test('a WMV fade-in produces a bright cover from a bounded ASF prefix',async t=>{
  const {execFileSync}=require('node:child_process');
  const {previewSource}=require('../scripts/preview-source.cjs');
  const movie=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=white:s=320x240:r=30:d=3',
    '-vf','fade=in:0:24','-c:v','wmv2','-f','asf','pipe:1']);
  const ranges=[];
  const base=await listen(t,require('node:http').createServer((req,res)=>{
    ranges.push(req.headers.range);
    res.writeHead(206,{'Content-Type':'video/x-ms-wmv'}).end(movie);
  }));
  const source=previewSource();
  const xml='<BrowseResponse><Result><DIDL-Lite><item><res protocolInfo="http-get:*:video/x-ms-wmv:*">'+
    '/fade.wmv</res></item></DIDL-Lite></Result></BrowseResponse>';
  const [[,token]]=JSON.parse(await source.register(xml,base,'a'));
  const {blob,scaled}=await source.read(token,'a',AbortSignal.timeout(10000),true);
  assert.ok(scaled && blob.type==='image/jpeg');
  const pixel=execFileSync('ffmpeg',['-v','error','-i','pipe:0','-vf','scale=1:1','-pix_fmt','gray',
    '-f','rawvideo','pipe:1'],{input:Buffer.from(await blob.arrayBuffer())});
  assert.ok(pixel[0]>160,'skip the nearly black frames at the start of the fade');
  assert.deepEqual(ranges,[previewRange()]);
});

test('strict range server, large photo, black opening frames and a multi-MiB trailing MP4 index',async t=>{
  const {execFileSync}=require('node:child_process');
  const fs=require('node:fs');
  const {previewSource}=require('../scripts/preview-source.cjs');
  const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'cove-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  // A tiny generated movie with a black lead-in. Simulate a very large mdat
  // without allocating it, and put padding inside moov to exercise large reads.
  const movie=dir+'/test.mp4';
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=black:s=320x240:r=8:d=2',
    '-vf',"drawbox=color=red:t=fill:enable='gte(t,0.5)'",'-c:v','mpeg4',movie]);
  const file=fs.readFileSync(movie);
  const mdat=file.indexOf('mdat')-4, moov=file.indexOf('moov')-4;
  assert.ok(mdat>0 && moov>mdat);
  const boundary=700*1024*1024;
  const prefix=Buffer.alloc(2*1024*1024);
  file.copy(prefix,0,0,moov);
  prefix.writeUInt32BE(boundary-mdat,mdat);
  const padding=Buffer.alloc(7*1024*1024);
  padding.writeUInt32BE(padding.length);
  padding.write('free',4);
  const tail=Buffer.concat([file.subarray(moov),padding]);
  tail.writeUInt32BE(tail.length);
  const total=boundary+tail.length;
  const photo=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=3200x2000',
    '-vf','noise=alls=15:allf=t','-frames:v','1','-q:v','3','-f','mjpeg','pipe:1'],{maxBuffer:previewLimit()});
  assert.ok(photo.length>384*1024);
  const requests=[];
  const base=await listen(t,require('node:http').createServer((req,res)=>{
    const range=req.headers.range;
    requests.push([req.url,range]);
    if (req.url==='/photo') {
      if (range) return res.writeHead(416).end();
      return res.writeHead(200,{'Content-Type':'image/jpeg'}).end(photo);
    }
    const start=range===previewRange()?0:boundary;
    if (start && range!=='bytes='+boundary+'-'+(total-1)) return res.writeHead(416).end();
    const part=start?tail:prefix;
    res.writeHead(206,{'Content-Type':'video/mp4',
      'Content-Range':'bytes '+start+'-'+(start+part.length-1)+'/'+total}).end(part);
  }));
  const source=previewSource();
  const register=async paths=>{
    const xml='<BrowseResponse><Result><DIDL-Lite>'+paths.map(path=>
      '<item><res protocolInfo="http-get:*:video/mp4:*">'+path+'</res></item>').join('')+
      '</DIDL-Lite></Result></BrowseResponse>';
    return new Map(JSON.parse(await source.register(xml,base,'a')));
  };
  const handles=await register(['/movie','/photo']);
  for (let i=0;i<5;i++) {
    const more=await register(Array.from({length:32},(_,n)=>'/more/'+i+'/'+n));
    assert.equal(more.size,32);
  }
  for (const path of ['/movie','/photo']) {
    const {blob,scaled}=await source.read(handles.get(base+path),'a',new AbortController().signal,path==='/movie');
    assert.ok(scaled && blob.size>0 && blob.size<=128*1024);
    const pixel=execFileSync('ffmpeg',['-v','error','-i','pipe:0','-vf','scale=1:1','-pix_fmt','rgb24',
      '-f','rawvideo','pipe:1'],{input:Buffer.from(await blob.arrayBuffer())});
    assert.ok(pixel[0]>80,'decoded a nonblack frame');
  }
  assert.deepEqual(requests,[['/movie',previewRange()],['/movie','bytes='+boundary+'-'+(total-1)],
    ['/photo',previewRange(false)],['/photo',undefined]]);
});
