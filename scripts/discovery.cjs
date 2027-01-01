'use strict';
// IPv4 SSDP on the interface used to reach the TV. No subnet enumeration.
const dgram = require('node:dgram');
const {networkInterfaces} = require('node:os');
const {isIPv4} = require('node:net');
const {execFile} = require('node:child_process');
const {address,readText} = require('./browser-host.cjs');

const group='239.255.255.250';
const target='urn:schemas-upnp-org:device:MediaServer:1';
const query=['M-SEARCH * HTTP/1.1','HOST: '+group+':1900','MAN: "ssdp:discover"',
  'MX: 2','ST: '+target,'',''].join('\r\n');
const limit=12;

function privateLAN(ip) {
  return isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}
const bits=ip=>ip.split('.').reduce((n,b)=>(n<<8)|Number(b),0);

function advertisement(packet,sender,host,mask) {
  if (packet.length>8192 || !privateLAN(sender)) return;
  const ip=bits(sender), net=bits(mask);
  if ((ip & net)!==(bits(host) & net) || !(ip & ~net) || (ip | net)===-1) return;
  const lines=packet.toString('latin1').split(/\r?\n/);
  if (!/^HTTP\/1\.1 200(?: |$)/i.test(lines.shift())) return;
  const headers=new Map();
  for (const line of lines) {
    if (!line) break;
    const i=line.indexOf(':');
    if (i<1) return;
    const key=line.slice(0,i).trim().toLowerCase();
    if (headers.has(key)) return;
    headers.set(key,line.slice(i+1).trim());
  }
  const st=headers.get('st'), usn=headers.get('usn')||'', location=headers.get('location');
  const [udn,kind,...extra]=usn.split('::');
  if (!/^urn:schemas-upnp-org:device:MediaServer:[1-9]\d*$/i.test(st) ||
      !/^uuid:[^:\s]+$/i.test(udn) || kind!==st || extra.length ||
      !location || location.length>2048 || !/^https?:\/\//i.test(location)) return;
  try {
    const url=address(location);
    if (new URL(url).hostname===sender) return {url,udn};
  } catch { /* Ignore malformed advertisements. */ }
}

function search(host,mask,socket=dgram.createSocket('udp4'),ms=2300) {
  return new Promise((resolve,reject)=>{
    const found=new Map();
    const timer=setTimeout(()=>finish(),ms);
    let closed=false;
    function finish(error) {
      if (closed) return;
      closed=true;
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve([...found.values()]);
    }
    socket.on('error',finish);
    socket.on('message',(packet,remote)=>{
      const ad=advertisement(packet,remote.address,host,mask);
      if (ad && !found.has(ad.url)) found.set(ad.url,ad);
      if (found.size===limit) finish();
    });
    socket.bind(0,host,()=>{
      try {
        socket.setMulticastInterface(host);
        socket.setMulticastTTL(1);
        socket.send(query,1900,group,error=>{if(error) finish(error);});
      } catch (error) { finish(error); }
    });
  });
}

// Use macOS's XML parser. The XPath is constant, and normalize-space keeps
// each field on one line even when a device sends multiline text or CDATA.
const tag=name=>"*[local-name()='"+name+"']";
const root='/'+tag('root');
const device=`(${root}//${tag('device')}[starts-with(normalize-space(${tag('deviceType')}),"urn:schemas-upnp-org:device:MediaServer:")])[1]`;
const services=`${device}/${tag('serviceList')}/${tag('service')}`;
const service=`(${services}[starts-with(normalize-space(${tag('serviceType')}),"urn:schemas-upnp-org:service:ContentDirectory:")])[1]`;
const fields=[root+'/'+tag('URLBase'),device+'/'+tag('deviceType'),device+'/'+tag('UDN'),device+'/'+tag('friendlyName'),
  service+'/'+tag('serviceType'),service+'/'+tag('controlURL')];
const xpath='concat('+fields.map(path=>'normalize-space('+path+')').join(', "\n", ')+')';

async function describe({url,udn}) {
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(3000)});
  if (!response.ok) {
    await response.body?.cancel();
    throw Error('Cannot read device description.');
  }
  const xml=await readText(response,256*1024);
  if (/<!DOCTYPE|\0/i.test(xml)) throw Error('Invalid device description.');
  const result=await new Promise((resolve,reject)=>{
    const child=execFile('/usr/bin/xmllint',['--nonet','--xpath',xpath,'-'],
      {timeout:1500,maxBuffer:16384},(error,out)=>error?reject(error):resolve(out));
    child.stdin.on('error',reject);
    child.stdin.end(xml);
  });
  const [declared,deviceType,id,name,type,path]=result.split('\n');
  const version=/^urn:schemas-upnp-org:service:ContentDirectory:([1-9]\d*)$/.exec(type)?.[1];
  if (!/^urn:schemas-upnp-org:device:MediaServer:[1-9]\d*$/.test(deviceType) ||
      !id || id.toLowerCase()!==udn.toLowerCase() || !version || Number(version)>0xffffffff ||
      !path || path.length>2048 || declared.length>2048) throw Error('Invalid ContentDirectory.');
  const base=declared?address(declared,url):url;
  const control=address(path,base);
  return {udn,name:Array.from(name || new URL(url).host).slice(0,128).join(''),base,control,version:Number(version)};
}

async function discover(host) {
  if (!privateLAN(host)) return [];
  const iface=Object.values(networkInterfaces()).flat().find(i=>i.address===host);
  if (!iface?.netmask) throw Error('Missing LAN interface.');
  const ads=await search(host,iface.netmask);
  const results=await Promise.allSettled(ads.map(describe));
  const servers=new Map();
  for (const result of results) {
    if (result.status==='fulfilled') servers.set(result.value.control,result.value);
  }
  if (ads.length && !servers.size) throw Error('No readable media servers.');
  return [...servers.values()].sort((a,b)=>a.name.localeCompare(b.name) || a.control.localeCompare(b.control));
}

module.exports={discover,privateLAN,search,describe};
