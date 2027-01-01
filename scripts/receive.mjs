import http from 'node:http';
import fs from 'node:fs';

const validTime = n => Number.isFinite(n) && n > 0 && n < 5000;
function validSeries(a, median) {
  return Array.isArray(a) && a.length === 9 && a.every(validTime) &&
    a.slice().sort((x,y) => x-y)[4] === median;
}
function parseSample(body) {
  const {version,wasm,layout,frame,width,height,chrome,cpu,layouts} = JSON.parse(body);
  if (version !== 1 || ![wasm,layout,frame].every(validTime) ||
      !validSeries(cpu,wasm) || !validSeries(layouts,layout) ||
      ![width,height,chrome].every(Number.isInteger) || width<1 || height<1 || frame>200) {
    throw Error('Invalid timings');
  }
  return {version,wasm,layout,frame,width,height,chrome,cpu,layouts};
}

// Only these three resources can be read. A request from the Mac itself
// never counts as a TV connection or a measurement.
export function createReceiver({host,peer}, notify, save) {
  const asset = file => fs.readFileSync(new URL(file,import.meta.url));
  const files = new Map([
    ['/', ['text/html; charset=utf-8', asset('tv.html')]],
    ['/bench.js', ['text/javascript', asset('../lab/bench.js')]],
    ['/engine.wasm', ['application/wasm', asset('../lab/engine.wasm')]]
  ]);
  let received = false;
  const server = http.createServer({requestTimeout:10000}, async (req,res) => {
    function reply(status, body='', type='text/plain') {
      res.writeHead(status, {'Content-Type':type, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'});
      res.end(body);
    }
    const client = req.socket.remoteAddress;
    if (received || !server.listening) return reply(410);
    const address = host+':'+server.address().port;
    if (req.headers.host !== address) return reply(403);
    if (client !== peer) {
      if (client === host && req.method === 'GET' && req.url === '/') {
        return reply(200,'Open this address in the selected LG TV browser. The Mac cannot submit a TV measurement.');
      }
      return reply(403,'Open the test on the selected TV. If its network address changed, restart calibration.');
    }
    if (req.method === 'GET' && files.has(req.url)) {
      if (req.url === '/') notify('connected');
      const [type,body] = files.get(req.url);
      return reply(200,body,type);
    }
    if (req.method !== 'POST' || req.url !== '/sample') return reply(404);
    if ((req.headers.origin && req.headers.origin !== 'http://'+address) ||
        req.headers['content-type'] !== 'application/json') return reply(403);
    let sample;
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) return reply(413);
      }
      sample = parseSample(body);
    } catch {
      notify('retry');
      return reply(400,'Reload the test with the TV browser in front.');
    }
    if (received || !server.listening) return reply(410);
    try { save(sample); }
    catch (error) {
      reply(500);
      server.emit('error',error);
      return;
    }
    received = true;
    reply(200,'OK');
    server.close();
  });
  return server;
}
