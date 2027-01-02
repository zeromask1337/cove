'use strict';
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const http=require('node:http');
const test=require('node:test');
const {search,describe,discover}=require('../scripts/discovery.cjs');
const {createTV}=require('../scripts/tv.cjs');
const bind=require('../app/bridge.js');
const {fixture,listen}=require('./dlna-fixture.cjs');

const host='127.0.0.1';
const mac='192.168.10.8';
const mask='255.255.255.0';
const sender='192.168.10.9';
const location='http://'+sender+':8200/rootDesc.xml';
const target='urn:schemas-upnp-org:device:MediaServer:1';
function packet(url=location,st=target) {
  return Buffer.from(['HTTP/1.1 200 OK','ST: '+st,'LoCaTiOn: '+url,'USN: uuid:fixture::'+st,'',''].join('\r\n'));
}

// No real socket or multicast is used by these tests.
class Socket extends EventEmitter {
  bind(port,ip,ready){ this.bound=[port,ip]; ready(); }
  setMulticastInterface(ip){ this.iface=ip; }
  setMulticastTTL(ttl){ this.ttl=ttl; }
  send(...args){ this.sent=args.slice(0,3); }
  close(){ this.closed=true; }
  receive(bytes,address=sender){ this.emit('message',bytes,{address}); }
}

test('one interface-scoped MediaServer search accepts only matching local advertisements',async()=>{
  const socket=new Socket();
  const result=search(mac,mask,socket,20);
  assert.deepEqual(socket.bound,[0,mac]);
  assert.equal(socket.iface,mac);
  assert.equal(socket.ttl,1);
  assert.deepEqual(socket.sent,[
    'M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: '+target+'\r\n\r\n',
    1900,'239.255.255.250']);
  for (const ip of ['127.0.0.1','169.254.1.1','192.168.11.9','192.168.10.0','192.168.10.255','203.0.113.1']) {
    socket.receive(packet('http://'+ip+'/device'),ip);
  }
  for (const bad of ['http://192.168.10.11/','http://name.invalid/','file:///device','http://user@'+sender+'/',
                     location+'#fragment',location+'\r\nLOCATION: '+location]) socket.receive(packet(bad));
  socket.receive(packet(location+'2',target.replace('MediaServer','MediaRenderer')));
  socket.receive(Buffer.from('NOTIFY * HTTP/1.1\r\nLOCATION: '+location+'\r\n\r\n'));
  socket.receive(Buffer.alloc(9000));
  socket.receive(packet());
  socket.receive(packet());
  assert.deepEqual(await result,[{url:location,udn:'uuid:fixture'}]);
  assert.ok(socket.closed);
  assert.deepEqual(await discover(host),[]);
});

test('SSDP closes on errors and bounds description fan-out',async()=>{
  const socket=new Socket();
  const result=search(mac,mask,socket);
  socket.emit('error',Error('no multicast'));
  await assert.rejects(result,/no multicast/);
  assert.ok(socket.closed);
  const many=new Socket();
  const bounded=search(mac,mask,many);
  for (let i=0;i<20 && !many.closed;i++) many.receive(packet(location+'?id='+i));
  assert.equal((await bounded).length,12);
  assert.ok(many.closed);
});

test('device XML must identify the advertised MediaServer and same-origin ContentDirectory',async t=>{
  const hits=[];
  const base=await listen(t,http.createServer((req,res)=>{
    hits.push(req.url);
    if (req.url==='/redirect') return res.writeHead(302,{Location:'/never'}).end();
    if (req.url==='/huge') return res.end('x'.repeat(256*1024+1));
    const other='http://127.0.0.1:1/';
    const xml=`<root xmlns="urn:schemas-upnp-org:device-1-0"><URLBase>${req.url==='/base'?other:'/media/'}</URLBase>
      <device><deviceType>urn:schemas-upnp-org:device:MediaServer:1</deviceType><UDN>uuid:fixture</UDN>
      <friendlyName><![CDATA[Family <TV> & friends]]></friendlyName>
      <serviceList><service><serviceType>urn:schemas-upnp-org:service:ContentDirectory:3</serviceType>
      <controlURL>${req.url==='/control'?other:'ctl?a=b&amp;c=d'}</controlURL></service></serviceList></device></root>`;
    res.end(req.url==='/dtd'?'<!DOCTYPE root>'+xml:req.url==='/malformed'?xml.slice(0,-2):
      req.url==='/wrong'?xml.replace('MediaServer','MediaRenderer'):
      req.url==='/version'?xml.replace('Directory:3','Directory:0'):xml);
  }));
  const device=(path,udn='uuid:fixture')=>describe({url:base+path,udn});
  assert.deepEqual(await device('/good'),{udn:'uuid:fixture',base:base+'/media/',control:base+'/media/ctl?a=b&c=d',
    name:'Family <TV> & friends',version:3});
  await assert.rejects(device('/good','uuid:other'));
  for (const path of ['/wrong','/version','/control','/base','/dtd','/malformed','/redirect','/huge']) {
    await assert.rejects(device(path),path);
  }
  assert.ok(!hits.includes('/never'));
});

test('manual entry interrupts discovery and Back starts a fresh search',()=>{
  let html,focus,pending,aborted=0;
  const {dispatch}=bind({
    render:(_,markup,key)=>{html=markup; focus=key;},
    request:url=>{pending=url;},
    abort:()=>{if (pending) aborted++; pending=null;}
  });
  dispatch('start','',1);
  assert.match(html,/Looking for media servers/);
  assert.equal(pending,'/discover');
  assert.equal(focus,'network');
  dispatch('click','network');
  assert.equal(aborted,1);
  assert.equal(focus,'address');
  dispatch('input','http://192.168.10.9/device.xml');
  dispatch('back');
  assert.equal(pending,'/discover');
  dispatch('response','',-1);
  assert.match(html,/role='alert'/);
  dispatch('click','network');
  assert.match(html,/value='http:\/\/192\.168\.10\.9\/device.xml'/);
});

test('direct launch gates discovery and binds Browse only to current server IDs and service versions',async t=>{
  const {server,requests,actions}=fixture();
  const upstream=await listen(t,server);
  const ad={url:upstream+'/device.xml',udn:'uuid:fixture'};
  let searches=0,available=true;
  const findServers=async()=>{ searches++; return available?[await describe(ad)]:[]; };
  const page=await listen(t,createTV({host,peer:host,control:null,findServers}));
  const index=await (await fetch(page)).text();
  assert.match(index,/<meta name="cove-discovery">/);
  const post=(path,payload={},origin=page,mime='application/json')=>fetch(page+path,{method:'POST',
    headers:{origin,'Content-Type':mime},body:JSON.stringify(payload)});
  const browse=server=>post('/browse',{server,objectId:'0',start:0,url:upstream+'/other',version:1,action:'Delete'});
  assert.equal((await fetch(page+'/discover')).status,404);
  assert.equal((await post('/discover',{},upstream)).status,403);
  assert.equal((await post('/discover',{},page,'text/plain')).status,403);
  assert.equal((await post('/discover',{url:upstream})).status,400);
  assert.equal((await browse(upstream)).status,404);
  assert.equal(searches,0);
  const xml=await (await post('/discover')).text();
  assert.match(xml,/Keenetic &amp; TV/);
  assert.doesNotMatch(xml,/ContentDir/);
  const id=xml.match(/<server id="([^"]+)"/)[1];
  assert.equal(await (await post('/discover')).text(),xml);
  assert.equal((await browse('missing')).status,404);
  assert.equal((await browse(id)).status,200);
  available=false;
  assert.equal(await (await post('/discover')).text(),'<servers></servers>');
  assert.equal((await browse(id)).status,404);
  assert.deepEqual(requests,[{id:'0',start:0,count:32,path:'/upnp/ctl/ContentDir'}]);
  assert.deepEqual(actions,['"urn:schemas-upnp-org:service:ContentDirectory:2#Browse"']);
});
