// The browser reads device descriptions and DIDL-Lite. The optional Node
// helper shares only the bounded, read-only Browse request and URL checks.
(function () {
'use strict';
const pageSize = 6;
const servicePrefix = 'urn:schemas-upnp-org:service:ContentDirectory:';
const maxBytes = 2 * 1024 * 1024;

function address(value) {
  let url;
  try { url = new URL(value); } catch (_) {}
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.hash) {
    throw Error('Enter a full HTTP or HTTPS address without a password or fragment.');
  }
  return url.href;
}

function browse(objectId, start, service=servicePrefix+'1') {
  if (typeof objectId !== 'string' || !objectId || objectId.length > 4096 ||
      !Number.isInteger(start) || start < 0 || start > 0xffffffff) throw Error('Invalid folder or page.');
  const id = objectId.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return {
    method:'POST',
    headers:{'Content-Type':'text/xml; charset="utf-8"', SOAPAction:'"'+service+'#Browse"'},
    body:'<?xml version="1.0" encoding="utf-8"?>'+
      '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">'+
      '<s:Body><u:Browse xmlns:u="'+service+'"><ObjectID>'+id+'</ObjectID>'+
      '<BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter>'+
      '<StartingIndex>'+start+'</StartingIndex><RequestedCount>'+pageSize+'</RequestedCount>'+
      '<SortCriteria></SortCriteria></u:Browse></s:Body></s:Envelope>'
  };
}

async function readText(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  for (;;) {
    const {value,done} = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      reader.cancel().catch(()=>{});
      throw Error('The server returned too much data for one page.');
    }
    text += decoder.decode(value,{stream:true});
  }
}

function xml(text) {
  const error = 'The server returned invalid XML. Check the DLNA address.';
  if (/<!DOCTYPE/i.test(text)) throw Error(error);
  const doc = new DOMParser().parseFromString(text.trim(),'application/xml');
  if (doc.getElementsByTagNameNS('*','parsererror').length) throw Error(error);
  return doc.documentElement;
}
const find = (node,key) => node.getElementsByTagNameNS('*',key)[0];
const value = (node,key) => find(node,key)?.textContent.trim() || '';
const number = text => /^\d+$/.test(text) && Number(text)<=0xffffffff ? Number(text) : null;

// Do not let a listing direct SOAP requests or artwork to unrelated hosts.
function resolve(path,base) {
  if (!path) return '';
  try {
    const url = new URL(path,base);
    if (url.origin === new URL(base).origin) return address(url.href);
  } catch (_) {}
  return '';
}

function device(root,location) {
  const declared = value(root,'URLBase');
  const base = declared ? resolve(declared,location) : location;
  for (const service of root.getElementsByTagNameNS('*','service')) {
    const type = value(service,'serviceType');
    if (!type.startsWith(servicePrefix) || !/^[1-9]\d*$/.test(type.slice(servicePrefix.length))) continue;
    const control = resolve(value(service,'controlURL'),base);
    if (!control) throw Error('The DLNA control address is missing or on a different origin.');
    return {control,base,type,name:value(root,'friendlyName') || 'Keenetic'};
  }
  throw Error('No ContentDirectory here. Check the media server’s device description address.');
}

function duration(text) {
  const match = /^(\d+):([0-5]\d):([0-5]\d(?:\.\d+)?)/.exec(text);
  return match ? 3600*Number(match[1])+60*Number(match[2])+Number(match[3]) : 0;
}

function entry(node,server,parent) {
  const objectId = node.getAttribute('id');
  if (!objectId) return null;
  const id = raw => JSON.stringify([server.control,raw]);
  const item = {id:id(objectId),objectId,parentId:id(parent),title:value(node,'title') || 'Untitled'};
  if (node.localName==='container') {
    return {...item,type:'folder',count:number(node.getAttribute('childCount'))};
  }
  const klass = value(node,'class');
  if (/\.audioItem/i.test(klass)) return null;
  const resources = [];
  for (const res of node.getElementsByTagNameNS('*','res')) {
    const [protocol,,mime=''] = (res.getAttribute('protocolInfo') || '').toLowerCase().split(':');
    if (protocol && protocol!=='http-get' && protocol!=='*') continue;
    const src = resolve(res.textContent.trim(),server.base);
    if (!src || mime.startsWith('audio/') || mime.startsWith('text/')) continue;
    const type = mime.startsWith('video/')?'video':mime.startsWith('image/')?'photo':'';
    const thumb = /_TN\b/i.test(res.getAttribute('protocolInfo'));
    const size = /^(\d+)x(\d+)$/i.exec(res.getAttribute('resolution'));
    resources.push({src,type,thumb,area:size?size[1]*size[2]:0,
      quality:size?size[1]+' × '+size[2]:'',seconds:duration(res.getAttribute('duration'))});
  }
  const type = /\.videoItem/i.test(klass)?'video':/\.imageItem/i.test(klass)?'photo':
    resources.find(r=>r.type==='video')?.type || resources.find(r=>r.type)?.type;
  if (!type) return null;
  // Servers may advertise JPEG_TN before the full image, or alongside a movie.
  const choices = resources.filter(r=>!r.type || r.type===type);
  choices.sort((a,b)=>a.thumb-b.thumb || Number(!a.type)-Number(!b.type) || (type==='photo'?b.area-a.area:0));
  const media = choices[0];
  if (!media) return null;
  const poster = resolve(value(node,'albumArtURI'),server.base) ||
    resources.find(r=>r.thumb && r.type==='photo')?.src || '';
  return {...item,type,src:media.src,poster,quality:media.quality,seconds:media.seconds,at:0,
    description:type==='video'?'Network video':'Network photo'};
}

function page(root,server,parent,start) {
  const response = find(root,'BrowseResponse');
  const result = response && find(response,'Result');
  const returned = response && number(value(response,'NumberReturned'));
  const total = response && number(value(response,'TotalMatches'));
  if (!result || returned==null) throw Error('Expected a ContentDirectory Browse response.');
  const didl = result.firstElementChild || (result.textContent.trim() && xml(result.textContent));
  if (didl && didl.localName!=='DIDL-Lite') throw Error('Invalid media directory.');
  const objects = didl ? Array.from(didl.children).filter(n=>['item','container'].includes(n.localName)) : [];
  if (objects.length!==returned || returned>pageSize || (!returned && total>start)) {
    throw Error('The server returned an inconsistent page. Retry or reopen this folder.');
  }
  // Offsets and totals count ALL objects, even unsupported audio and missing resources.
  const end = start+returned;
  return {start,returned,total:returned && !total ? null : total,
    next:returned && (!total || end<total) ? end : null,
    items:objects.map(node=>entry(node,server,parent)).filter(Boolean)};
}

async function request(url,options,signal) {
  const response = await fetch(url,{...options,signal,credentials:'omit',cache:'no-store',
    redirect:'error',referrerPolicy:'no-referrer'});
  const text = response.body ? await readText(response) : '';
  if (!response.ok && !/\bFault\b/.test(text)) {
    throw Error('The media server returned HTTP '+response.status+'. Check the address and retry.');
  }
  const root = xml(text);
  if (find(root,'Fault')) {
    const code = value(root,'errorCode');
    if (code==='701') throw Error('This folder is no longer available. Go back and reopen its parent.');
    throw Error('The media server could not list this folder'+(number(code)!=null?' (UPnP '+code+')':'')+'.');
  }
  if (!response.ok) throw Error('The server could not list this folder.');
  return root;
}

class Source {
  constructor(url,mode='description') {
    this.url = address(url);
    this.mode = mode;
    this.rootId = '0';
    if (mode!=='description') this.server = {control:this.url,base:this.url,name:'Keenetic'};
  }

  async list(objectId,start,signal) {
    if (!this.server) this.server = device(await request(this.url,{},signal),this.url);
    const {control,type} = this.server;
    const root = this.mode==='helper'
      ? await request('/browse',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({objectId,start})},signal)
      : await request(control,browse(objectId,start,type),signal);
    return page(root,this.server,objectId,start);
  }
}

if (typeof module!=='undefined' && module.exports) module.exports = {address,browse,readText,pageSize};
else window.CoveDLNA = {Source,pageSize};
})();
