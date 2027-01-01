'use strict';
// Synthetic MiniDLNA-style server. Only these three checked-in assets are
// served, never a request path or a real user's library.
const http = require('node:http');
const {once} = require('node:events');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const asset = name=>readFileSync(join(__dirname,'media',name));
const files = {'/media/sunset.webm':asset('sunset.webm'),'/media/lake.webp':asset('cliff.webp'),
  '/media/trees.webp':asset('car.webp')};
const xml = s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const rootFolder = '64$A&<B>';
const longTitle = 'Новая папка — '+'The coastline with friends '.repeat(5)+'#37';
const service = 'urn:schemas-upnp-org:service:ContentDirectory:';
const folder = (id,name,count)=>({id,name,count});
const item = (id,name,type,res)=>({id,name,type,res});
const resource = (path,mime,extra='',profile='*')=>
  `<res protocolInfo="http-get:*:${mime}:${profile}" ${extra}>${xml(path)}</res>`;
const thumb = resource('/media/thumbnail','image/jpeg','resolution="80x80"','DLNA.ORG_PN=JPEG_TN');
const photo = (id,title,path)=>item(id,title,'imageItem.photo',
  (id==='one'?'<upnp:albumArtURI>/media/lake.webp?cover</upnp:albumArtURI>':
    id.startsWith('two')?'':thumb)+resource(path,'image/webp','resolution="1600x1080"'));
const audio = item('audio','Sound','audioItem.musicTrack',resource('/music.mp3','audio/mpeg')+thumb);
const description = id=>id==='second'?'':id==='first'?
  '<dc:description>Waves &amp; sky\n'+('A quiet evening on the shore. '.repeat(60))+'&lt;end&gt;</dc:description>':
  '<upnp:longDescription>Waves &amp; sky</upnp:longDescription>';
const movie = (id,extra='')=>item(id,'Twin <clip> & "waves"','videoItem.movie',
  description(id)+
  (id==='second'?resource('/media/trees.webp?thumb','image/webp','resolution="120x80"','DLNA.ORG_PN=JPEG_TN'):thumb)+resource('/captions.vtt','text/vtt')+resource('/media/sunset.webm?id='+id+'&part=1','video/webm',extra));
const tree = new Map([
  ['0',[folder('music','Music'),folder(rootFolder,'Browse Folders',9),folder('video','Video'),folder('unknown','Unknown total')]],
  [rootFolder,[folder('empty','Empty',0),folder('slow','Slow'),audio,
    folder('fault','Retry here'),item('none','No stream','videoItem',''),folder('trips','Trips & family',6),
    item('other','Elsewhere','imageItem',resource('https://outside.invalid/blocked','image/jpeg')),
    item('local','Not a photo','imageItem',resource('file:///blocked','image/jpeg')),audio]],
  ['video',Array.from({length:25},(_,i)=>i===24?folder('nested','Nested'):
    i===5 || i===7?movie('clip'+i):photo('two'+i,'Photo '+i,'/media/lake.webp?i='+i))],
  ['nested',[folder('video','Cycle')]],
  ['trips',[movie('first','duration="0:00:36.000" resolution="640x360"'),
    photo('one','Lake & mountains','/media/lake.webp'),photo('two','Pine forest','/media/trees.webp'),
    movie('second'),folder('deeper',longTitle,1),photo('bad','Retry photo','/media/retry.webp')]],
  ['deeper',[movie('third')]],['empty',[]],['fault',[]],
  ['slow',[folder('stale','Late response')]],['unknown',[folder('empty','Empty',0)]]
]);

function didl(entries,parent) {
  const nodes=entries.map(({id,name,type,res,count})=>{
    const tag=type?'item':'container';
    const children=count==null?'':' childCount="'+count+'"';
    return `<${tag} id="${xml(id)}" parentID="${xml(parent)}" restricted="1"${children}>
      <dc:title>${xml(name)}</dc:title><upnp:class>object.${type?'item.'+type:'container.storageFolder'}</upnp:class>
      ${res||''}</${tag}>`;
  });
  return '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" '+
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">'+
    nodes.join('')+'</DIDL-Lite>';
}

function fixture() {
  const requests=[],media=[],actions=[];
  let fault=true, photoFailure=true;
  const server=http.createServer(async(req,res)=>{
    const base='http://127.0.0.1:'+server.address().port;
    const url=new URL(req.url,base);
    const path=url.pathname;
    function send(code,text,type='text/xml'){
      res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store'});
      res.end(text);
    }
    // The alternate helper endpoint deliberately does not implement CORS.
    if(path.startsWith('/upnp/') || path==='/device.xml'){
      res.setHeader('Access-Control-Allow-Origin','*');
      res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers','soapaction,content-type');
      if(req.method==='OPTIONS') return send(204,'');
    }
    if(req.method==='GET' && path==='/captions.vtt'){
      res.setHeader('Access-Control-Allow-Origin','*');
      return send(200,'WEBVTT\n\n00:00:00.000 --> 00:00:35.000\nWaves on the shore\n','text/vtt');
    }
    if(req.method==='GET' && path==='/device.xml') return send(200,
      `<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><URLBase>${base}/upnp/</URLBase>
      <device><deviceType>urn:schemas-upnp-org:device:MediaServer:2</deviceType>
      <UDN>uuid:fixture</UDN><friendlyName>Keenetic &amp; TV</friendlyName><serviceList>
      <service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType></service>
      <service><serviceType>${service}2</serviceType><controlURL>ctl/ContentDir</controlURL></service>
      </serviceList></device></root>`);
    if(req.method==='GET' && path==='/upnp/invalid') return send(200,'<root><unclosed>');
    if(req.method==='GET' && path==='/upnp/other') return send(200,'<root/>');
    if(req.method==='POST' && ['/upnp/ctl/ContentDir','/ctl/ContentDir'].includes(path)){
      let body='';
      for await (const chunk of req) body+=chunk;
      const field=key=>new RegExp('<'+key+'>(.*?)</'+key+'>').exec(body)?.[1];
      const id=field('ObjectID')?.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
      const start=Number(field('StartingIndex')), count=Number(field('RequestedCount'));
      const version=path.startsWith('/upnp/')?'2':'1';
      actions.push(req.headers.soapaction);
      if(req.headers.soapaction!=='"'+service+version+'#Browse"' || field('BrowseFlag')!=='BrowseDirectChildren' ||
         !body.includes('<Filter>*</Filter>') || !body.includes('<SortCriteria>') || !Number.isInteger(start) ||
         count!==32 || (id===rootFolder && !body.includes(xml(rootFolder)))) return send(400,'Bad request');
      requests.push({id,start,count,path});
      const envelope=body=>'<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>'+
        body+'</s:Body></s:Envelope>';
      if(!tree.has(id) || (id==='fault' && fault)){
        if(id==='fault') fault=false;
        return send(500,envelope('<s:Fault><detail><UPnPError><errorCode>701</errorCode></UPnPError></detail></s:Fault>'));
      }
      const children=tree.get(id);
      // The server caps one folder below RequestedCount and counts audio too.
      const list=children.slice(start,start+(id===rootFolder || id==='video'?3:count));
      const response=envelope(`<u:BrowseResponse xmlns:u="${service}${version}">
        <Result>${xml(didl(list,id))}</Result><NumberReturned>${list.length}</NumberReturned>
        <TotalMatches>${id==='unknown'?0:children.length}</TotalMatches><UpdateID>11</UpdateID></u:BrowseResponse>`);
      if(id==='slow') await new Promise(resolve=>setTimeout(resolve,850));
      return send(200,response);
    }
    if(path.startsWith('/media/') && path!=='/media/retry.webp'){
      res.setHeader('Access-Control-Allow-Origin','*');
      res.setHeader('Access-Control-Allow-Headers','range');
      if(req.method==='OPTIONS') return send(204,'');
    }
    if(req.method==='GET' && path.startsWith('/media/')){
      media.push({url:req.url,range:req.headers.range});
      if(path==='/media/retry.webp' && photoFailure && !req.headers.range){
        photoFailure=false;
        return send(404,'');
      }
      if(path==='/media/thumbnail'){
        await new Promise(resolve=>setTimeout(resolve,300));
        return send(404,'');
      }
      const file=files[path==='/media/retry.webp'?'/media/lake.webp':path];
      if(!file) return send(404,'');
      const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
      const start=range?Number(range[1]):0;
      const end=range?.[2]?Math.min(Number(range[2]),file.length-1):file.length-1;
      if(start>end) return send(416,'');
      res.setHeader('Accept-Ranges','bytes');
      res.setHeader('Content-Length',end-start+1);
      if(range) res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+file.length);
      return send(range?206:200,file.subarray(start,end+1),path.endsWith('.webm')?'video/webm':'image/webp');
    }
    send(404,'');
  });
  return {server,requests,media,actions};
}

async function listen(t,server){
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close();server.closeAllConnections();});
  return 'http://127.0.0.1:'+server.address().port;
}
module.exports={fixture,listen,rootFolder,longTitle};
