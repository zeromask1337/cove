'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert').strict;
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
module.exports = async ({win,evaluate,data}) => {
  const active = () => evaluate('document.querySelector("#tv .active")?.dataset.action');
  const displayed = sel=>evaluate('document.querySelector('+JSON.stringify(sel)+')?.innerText');
  const click = key => evaluate('document.querySelector("[data-action='+key+']").click()');
  async function check(key){assert.equal(await active(),key);}
  async function key(...keys){
    for(const k of keys) {
      const evt = k==='Back'?{key:'GoBack',keyCode:461}:{key:k};
      await evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,...'+JSON.stringify(evt)+'}))');
    }
  }
  async function shot(id) {
    await evaluate('Promise.all([...document.images].map(img=>img.decode())).then(()=>true)');
    await wait(350);
    const rects = await evaluate(`(()=>{
      const tv=document.querySelector('#tv');
      const elements=[...document.querySelectorAll('#tv button:not(:disabled),#tv h1')];
      const out=elements.filter(el=>{
        const r=el.getBoundingClientRect();
        return r.left<19 || r.right>innerWidth-19 || r.top<19 || r.bottom>innerHeight-19 ||
          el.scrollWidth>el.clientWidth+3;
      }).map(el=>[el.dataset.action,el.innerText,el.scrollWidth,el.clientWidth]);
      if(document.documentElement.scrollHeight>innerHeight || document.documentElement.scrollWidth>innerWidth) out.push('scrollbars');
      if(tv.clientHeight!==innerHeight) out.push([tv.clientHeight,innerHeight]);
      return out;
    })()`);
    assert.deepEqual(rects,[],id+' overflows '+JSON.stringify(rects));
    const capture=await win.webContents.capturePage();
    fs.writeFileSync(path.join(data,'cove-'+id+'.png'),capture.toPNG());
    console.log(id,await active());
  }
  assert.equal(await evaluate('typeof require'),'undefined');
  assert.equal(await evaluate('typeof desktop'),'undefined');
  assert.equal(await evaluate('navigator.userAgent.includes("Chrome/87.")'),true);
  assert.equal(await evaluate('document.getElementById("tv").className'),'cinema');
  assert.equal(await evaluate('!!document.querySelector("#variants")'), false);
  assert.equal(await displayed('.hero h1'),'After Hours');
  await check('open');
  await shot('cinema');
  await key('Enter','Enter');
  await check('quick');
  const from = await displayed('#elapsed');
  await key('ArrowRight');
  const seconds = stamp=>stamp.split(':').reduce((n,c)=>60*n+Number(c),0);
  assert.equal(seconds(await displayed('#elapsed'))-seconds(from),10);
  await shot('video');
  await key('ArrowDown'); await check('toggle');
  await shot('transport');
  await key('Back'); await check('open');
  assert.ok((await displayed('.hero .primary')).startsWith('Resume'));
  await key('ArrowDown','ArrowRight','Enter'); await check('quick');
  assert.equal(await displayed('.viewerinfo h1'),'Desert Roads');
  await key('Back'); await check('file-dune');
  await key('ArrowUp','ArrowUp','ArrowRight','Enter');
  await check('open');
  assert.equal(await displayed('.hero h1'),'Across the lake');
  await shot('photos');
  await key('Enter','ArrowRight'); await check('quick');
  assert.equal(await displayed('.viewerinfo h1'),'Pine forest');
  await shot('photo');
  await key('ArrowDown','ArrowRight','ArrowRight','Enter'); await check('rotate');
  assert.equal(await evaluate('document.querySelector(".viewpicture").style.getPropertyValue("--angle")'),'90deg');
  await click('fav'); await key('Back'); await check('open');
  await click('nav-stars');
  assert.ok(await evaluate('!!document.querySelector("[data-action=file-car]")'));
  await key('Back'); await check('open');
  assert.equal(await displayed('.hero h1'),'Pine forest');
  await key('Enter','Enter');
  const title=await displayed('.viewerinfo h1');
  await wait(4350);
  assert.notEqual(await displayed('.viewerinfo h1'),title);
  await key('Enter','Back','Back');
  await check('open');
  assert.equal(await displayed('.hero h1'),'After Hours');
  assert.equal(await evaluate('document.querySelector("#tv").className'),'cinema');
  console.log('Cinema navigation, controls, slideshow and focus checks passed.');
};
