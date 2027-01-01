'use strict';
// A router may support <video> but deny CORS reads needed to draw a frame.
// Issue short-lived handles for resources from the helper's own Browse responses.
const {execFile}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const {address}=require('./browser-host.cjs');
const {previewBytes,previewRange}=require('./previews.cjs');

function xpath(xml,expression,maxBuffer) {
  if (/<!DOCTYPE|\0/i.test(xml)) throw Error('Invalid XML');
  return new Promise((resolve,reject)=>{
    const child=execFile('/usr/bin/xmllint',['--nonet','--xpath',expression,'-'],
      {timeout:500,maxBuffer},(error,out)=>error?reject(error):resolve(out));
    child.stdin.on('error',reject);
    child.stdin.end(xml);
  });
}

// Keep each field on one line. The parser sees only constant XPath expressions.
const result="//*[local-name()='BrowseResponse']/*[local-name()='Result']";
const resources="/*[local-name()='DIDL-Lite']/*[local-name()='item']/*[local-name()='albumArtURI' or "+
  "(local-name()='res' and (contains(@protocolInfo,':image/') or contains(@protocolInfo,':video/')))]";
function expression(prefix) {
  const fields=Array.from({length:24},(_,i)=>'normalize-space(('+prefix+resources+')['+(i+1)+'])');
  return 'concat('+fields.join(', "\n", ')+')';
}
async function paths(xml) {
  if (/<(?:[\w.-]+:)?DIDL-Lite[\s>]/.test(xml) && !xml.includes('<![CDATA[')) {
    return (await xpath(xml,expression(result),65536)).split('\n');
  }
  const didl=await xpath(xml,'string('+result+')',2097152);
  if (!didl.includes('<')) return [];
  return (await xpath(didl,expression(''),65536)).split('\n');
}

function previewSource() {
  const handles=new Map();
  let active=0;
  return {
    async register(xml,base,server) {
      const pairs=new Map();
      for (const path of await paths(xml)) {
        if (!path || path.length>2048) continue;
        let url;
        try { url=address(path,base); } catch { continue; }
        if (pairs.has(url) || url.length>2048) continue;
        const token=randomBytes(16).toString('hex');
        pairs.set(url,token);
        if (JSON.stringify([...pairs]).length>8192) { pairs.delete(url); break; }
        handles.set(token,{server,url,expires:Date.now()+10*60*1000});
        if (handles.size>128) handles.delete(handles.keys().next().value);
      }
      return JSON.stringify([...pairs]);
    },
    async read(token,server,signal) {
      const ref=handles.get(token);
      if (!ref || ref.server!==server || ref.expires<Date.now() || active>=2) throw Error();
      active++;
      try {
        const response=await fetch(ref.url,{redirect:'error',headers:{Range:previewRange()},signal});
        return await previewBytes(response);
      } finally { active--; }
    }
  };
}
module.exports={previewSource};
