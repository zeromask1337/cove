'use strict';
// Optional same-origin catalog helper. Serve the exported player to one peer.
// Never accept a destination, SOAP action, raw XML or media URL from a client.
const http = require('node:http');
const {isIPv4} = require('node:net');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {pack} = require('./pack.cjs');
const {address,options,readText} = require('./browser-host.cjs');
const bind = require('../app/bridge.js');

// Validate untrusted JSON before narrowing to the Wasm ABI.
let outgoing;
const client = bind({request:(_, ...args)=>{ outgoing=options(...args); }});
function browse(id,start) {
  if (typeof id!=='string' || !id || id.length>4096 ||
      !Number.isInteger(start) || start<0 || start>0xffffffff) throw Error('Invalid folder or page.');
  outgoing=undefined;
  client.browse(id,start);
  if (!outgoing) throw Error('Invalid folder or page.');
  return outgoing;
}

function privateAddress(ip) {
  return isIPv4(ip) && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}

function createTV({host,peer,control}) {
  const url = control===null ? null : address(control);
  if (!privateAddress(host) || !privateAddress(peer) || (url && !privateAddress(new URL(url).hostname))) {
    throw Error('Use private IPv4 addresses for the TV, Mac and DLNA server.');
  }
  const meta = url ? '<meta name="cove-control" content="'+url.replaceAll('&','&amp;').replaceAll('"','&quot;')+'">' : '';
  const html = pack(readFileSync(join(__dirname,'../app/index.html'),'utf8'))
    .replace('</head>',()=>meta+'</head>');
  const server = http.createServer({requestTimeout:10000},async (req,res)=>{
    const origin = host+':'+server.address().port;
    function reply(status,body='',type='text/plain') {
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'});
      res.end(body);
    }
    if (req.socket.remoteAddress!==peer || req.headers.host!==origin) return reply(403);
    if (req.method==='GET' && req.url==='/') return reply(200,html,'text/html');
    if (!url || req.method!=='POST' || req.url!=='/browse') return reply(404);
    if (req.headers.origin!=='http://'+origin || req.headers['content-type']!=='application/json') {
      return reply(403);
    }
    let options;
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length>16384) return reply(413);
      }
      const {objectId,start} = JSON.parse(body);
      options = browse(objectId,start);
    } catch (_) { return reply(400); }
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),10000);
    res.on('close',()=>controller.abort());
    try {
      const result = await fetch(url,{...options,redirect:'error',signal:controller.signal});
      const text = result.body ? await readText(result) : '';
      // Keep SOAP faults (including HTTP 500) available to the player. Serve
      // XML as text so the browser only interprets it inside the DLNA parser.
      reply(result.status,text);
    } catch (_) {
      if (!res.destroyed) reply(controller.signal.aborted?504:502);
    } finally { clearTimeout(timeout); }
  });
  return server;
}

async function start() {
  const [target,peer='127.0.0.1'] = process.argv.slice(2);
  if (!target || !privateAddress(peer)) throw Error('Use npm run tv -- <control-URL or --direct> [TV-IPv4]');
  const control = target==='--direct' ? null : target;
  const {locate} = await import('./tv-address.mjs');
  const {host} = await locate('nano',peer);
  const server = createTV({host,peer,control});
  server.on('error',error=>{console.error(error.message);process.exitCode=1;});
  server.listen(8788,host,()=>{
    console.log('Open http://'+host+':8788/ on '+peer+'. Choose '+(control?'Connect via Cove helper':'Connect manually')+'. Ctrl+C stops Cove.');
  });
}
if (require.main===module) start().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports = {createTV,browse};
