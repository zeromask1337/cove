const assert = require('node:assert/strict');
const test = require('node:test');
const {once} = require('node:events');

async function localReceiver(t, peer) {
  const {createReceiver} = await import('../scripts/receive.mjs');
  const host = '127.0.0.1';
  const events = [], saved = [];
  const server = createReceiver({host,peer},event=>events.push(event),sample=>saved.push(sample));
  t.after(()=>server.close());
  server.listen(0,host);
  await once(server,'listening');
  const url = 'http://'+host+':'+server.address().port;
  const post = data=>fetch(url+'/sample',{method:'POST',headers:{'Content-Type':'application/json',Origin:url},body:JSON.stringify(data)});
  return {url,post,server,events,saved};
}

const sample = {version:1,wasm:5,layout:10,frame:16.67,width:1920,height:1080,chrome:87,
  cpu:[2,1,6,3,4,8,7,5,9],layouts:Array(9).fill(10)};

test('a visit from the host never starts or saves TV calibration',async t=>{
  const {url,post,events,saved} = await localReceiver(t,'127.0.0.2');
  assert.match(await (await fetch(url)).text(),/selected LG TV browser/);
  assert.equal((await fetch(url+'/engine.wasm')).status,403);
  assert.equal((await post(sample)).status,403);
  assert.deepEqual(events,[]);
  assert.deepEqual(saved,[]);
});

test('the selected peer can retry after a bad sample and save one valid result',async t=>{
  const {url,post,server,events,saved} = await localReceiver(t,'127.0.0.1');
  assert.match(await (await fetch(url)).text(),/TV calibration/);
  assert.match(await (await fetch(url+'/bench.js')).text(),/Bench.measure|function measure/);
  const bytes = await (await fetch(url+'/engine.wasm')).arrayBuffer();
  assert.ok(WebAssembly.validate(bytes));
  assert.equal((await fetch(url+'/index.html')).status,404);
  assert.equal((await post({...sample,wasm:2})).status,400);
  assert.deepEqual(events,['connected','retry']);
  assert.deepEqual(saved,[]);
  const closed = once(server,'close');
  assert.equal(await (await post(sample)).text(),'OK');
  await closed;
  assert.equal(server.listening,false);
  assert.deepEqual(saved,[sample]);
});
