'use strict';
// A router may support <video> but deny CORS reads needed to draw a frame.
// Issue session handles for resources from the helper's own Browse responses.
const {execFile}=require('node:child_process');
const {randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const {address}=require('./browser-host.cjs');
const {previewSample}=require('./previews.cjs');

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
  const fields=Array.from({length:128},(_,i)=>'normalize-space(('+prefix+resources+')['+(i+1)+'])');
  return 'concat('+fields.join(', "\n", ')+')';
}
async function paths(xml) {
  if (/<(?:[\w.-]+:)?DIDL-Lite[\s>]/.test(xml) && !xml.includes('<![CDATA[')) {
    return (await xpath(xml,expression(result),262144)).split('\n');
  }
  const didl=await xpath(xml,'string('+result+')',2097152);
  if (!didl.includes('<')) return [];
  return (await xpath(didl,expression(''),262144)).split('\n');
}

// Feed the decoder only the bounded sample. cache:pipe makes an MP4 seekable
// without giving FFmpeg access to the network or an input path.
async function frame(blob,signal) {
  const format={'video/mp4':'mov','video/webm':'matroska','video/x-matroska':'matroska','video/ogg':'ogg','video/x-ms-wmv':'asf'};
  const data=Buffer.from(await blob.arrayBuffer());
  if (signal.aborted) throw Error();
  // The first nonblack frame of a fade can still be almost invisible.
  // Choose a representative frame from at most 12 scaled video frames.
  const filter='scale=640:480:force_original_aspect_ratio=decrease,blackframe=amount=0:threshold=28,'+
    'metadata=mode=select:key=lavfi.blackframe.pblack:value=98:function=less'+
    (format[blob.type]?",select='not(mod(n,4))',thumbnail=12":'');
  return new Promise((resolve,reject)=>{
    const child=execFile('ffmpeg',['-loglevel','quiet','-nostdin','-threads','1','-filter_threads','1',
      '-max_pixels','36000000','-protocol_whitelist','cache,pipe','-read_ahead_limit',String(data.length),
      '-f',format[blob.type]||'image2pipe','-i','cache:pipe:0','-an','-vf',filter,
      '-frames:v','1','-threads','1','-q:v','5','-f','mjpeg','pipe:1'],
      {signal,timeout:5000,killSignal:'SIGKILL',maxBuffer:128*1024,encoding:'buffer'},(error,out)=>{
        if (error || !out.length) reject(error||Error('Blank preview'));
        else resolve(new Blob([out],{type:'image/jpeg'}));
      });
    // The first suitable frame can finish before stdin drains.
    child.stdin.on('error',()=>{});
    child.stdin.end(data);
  });
}

function previewSource() {
  // A full scan can visit many more URLs than the TV will ever display.
  // Seal the approved URL into the listing itself. Only this helper session
  // can open a handle, and only for the server that supplied the resource.
  const key=randomBytes(32);
  let active=0;
  function seal(url,server) {
    const nonce=randomBytes(12);
    const cipher=createCipheriv('aes-256-gcm',key,nonce);
    cipher.setAAD(Buffer.from(server));
    return Buffer.concat([nonce,cipher.update(url),cipher.final(),cipher.getAuthTag()]).toString('base64url');
  }
  function open(token,server) {
    if (typeof token!=='string' || token.length>3000) throw Error();
    const data=Buffer.from(token,'base64url');
    const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
    cipher.setAAD(Buffer.from(server));
    cipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([cipher.update(data.subarray(12,-16)),cipher.final()]).toString();
  }
  return {
    async register(xml,base,server) {
      const pairs=new Map();
      for (const path of await paths(xml)) {
        if (!path || path.length>2048) continue;
        let url;
        try { url=address(path,base); } catch { continue; }
        if (!pairs.has(url) && url.length<=2048) pairs.set(url,seal(url,server));
      }
      return JSON.stringify([...pairs]);
    },
    async read(token,server,signal,video) {
      if (active>=2) throw Error();
      const url=open(token,server);
      active++;
      try {
        const sample=await previewSample(url,{redirect:'error',signal},video);
        try { return {blob:await frame(sample,signal),scaled:true}; }
        catch (error) {
          if (error.code!=='ENOENT') throw error;
          return {blob:sample,scaled:false};
        }
      } finally { active--; }
    }
  };
}
module.exports={previewSource};
