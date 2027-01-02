'use strict';
// Optional same-origin catalog helper. Serve the exported player to one peer.
// Never accept a destination, SOAP action, raw XML or media URL from a client.
const http = require('node:http');
const {createHmac,randomBytes} = require('node:crypto');
const {discover,privateLAN} = require('./discovery.cjs');
const {isIPv4} = require('node:net');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {previewSource} = require('./preview-source.cjs');
const {pack} = require('./pack.cjs');
const {address,options,readText} = require('./browser-host.cjs');
const bind = require('../app/bridge.js');

// Validate untrusted JSON before narrowing to the Wasm ABI.
let outgoing;
const client = bind({request:(_, ...args)=>{ outgoing=options(...args); }});
function browse(id,start,version=1) {
  if (typeof id!=='string' || !id || id.length>4096 ||
      !Number.isInteger(start) || start<0 || start>0xffffffff) throw Error('Invalid folder or page.');
  outgoing=undefined;
  client.browse(id,start,version);
  if (!outgoing) throw Error('Invalid folder or page.');
  return outgoing;
}

function privateAddress(ip) {
  return privateLAN(ip) || (isIPv4(ip) && ip.startsWith('127.'));
}

function escape(text) {
  return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}

function createTV({host,peer,control,findServers=discover}) {
  const url = control===null ? null : address(control);
  if (!privateAddress(host) || !privateAddress(peer) || (url && !privateAddress(new URL(url).hostname))) {
    throw Error('Use private IPv4 addresses for the TV, Mac and DLNA server.');
  }
  const meta = url ? '<meta name="cove-control" content="'+escape(url)+'">' : '<meta name="cove-discovery">';
  // Keep opaque IDs stable across missed replies for this helper session.
  // Only the latest successful search authorizes requests.
  const session=randomBytes(32);
  const previews=previewSource();
  let pending, servers=new Map();
  async function refresh() {
    const list=await findServers(host);
    const next=new Map();
    const rows=list.map(device=>{
      const identity=[device.udn,device.control,device.base,device.version];
      const id=createHmac('sha256',session).update(JSON.stringify(identity)).digest('hex');
      next.set(id,device);
      return '<server id="'+id+'" base="'+escape(device.base)+'" host="'+new URL(device.base).host+'">'+escape(device.name)+'</server>';
    });
    servers=next;
    return '<servers>'+rows.join('')+'</servers>';
  }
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
    const discovery=!url && req.url==='/discover';
    if (req.method!=='POST' || (!discovery && req.url!=='/browse' && req.url!=='/preview')) return reply(404);
    if (req.headers.origin!=='http://'+origin || req.headers['content-type']!=='application/json') {
      return reply(403);
    }
    let payload;
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length>16384) return reply(413);
      }
      payload=JSON.parse(body);
      if (!payload || typeof payload!=='object' || Array.isArray(payload)) return reply(400);
    } catch (_) { return reply(400); }
    if (discovery) {
      if (Object.keys(payload).length) return reply(400);
      try {
        pending ??= refresh().finally(()=>{pending=null;});
        return reply(200,await pending);
      } catch { return reply(502); }
    }
    const device=url ? {control:url,version:1} : servers.get(payload.server);
    if (!device) return reply(404,'server-unlisted');
    const source=url ? '' : payload.server;
    if (req.url==='/preview') {
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),18000);
      res.on('close',()=>controller.abort());
      try {
        const {blob,scaled}=await previews.read(payload.token,source,controller.signal,payload.video);
        if (scaled) res.setHeader('X-Cove-Thumbnail','1');
        return reply(200,Buffer.from(await blob.arrayBuffer()),blob.type);
      } catch { if (!res.destroyed) reply(404); return; }
      finally { clearTimeout(timeout); }
    }
    let options;
    try { options=browse(payload.objectId,payload.start,device.version); }
    catch { return reply(400); }
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),10000);
    res.on('close',()=>controller.abort());
    try {
      const result = await fetch(device.control,{...options,redirect:'error',signal:controller.signal});
      const text = result.body ? await readText(result) : '';
      if (result.ok && text.includes('protocolInfo')) {
        try {
          const pairs=await previews.register(text,device.base||url,source);
          // Large folders can exceed HTTP header limits. Keep the metadata
          // separate from the XML, including on servers using CDATA.
          if (payload.previews===true) {
            res.setHeader('X-Cove-Previews','inline');
            return reply(result.status,pairs+'\n'+text);
          }
          if (pairs.length<=8192) res.setHeader('X-Cove-Previews',pairs);
        } catch { /* Optional metadata must never prevent browsing. */ }
      }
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
    console.log('Open http://'+host+':8788/ on '+peer+'. Choose a media server in Cove. Ctrl+C stops Cove.');
  });
}
if (require.main===module) start().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports = {createTV,browse};
