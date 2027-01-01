'use strict';
const fs = require('fs');
const checkFocus = require('./focus.cjs');
const path = require('path');
const assert = require('assert').strict;
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
module.exports = async ({win,evaluate,data}) => {
  const active = () => evaluate('document.querySelector("#tv .active")?.dataset.action');
  const displayed = sel=>evaluate('document.querySelector('+JSON.stringify(sel)+')?.innerText');
  const click = key => evaluate('document.querySelector("[data-action='+key+']").click()');
  async function check(key){
    assert.equal(await active(),key);
    await checkFocus(evaluate,key);
  }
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
      const elements=[...document.querySelectorAll('#tv button:not(:disabled),#tv input,#tv h1')];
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
  const deadline=Date.now()+8000;
  while(await active()!=='network' && Date.now()<deadline) await wait(60);
  await check('network');
  assert.equal(await displayed('h1'),'Choose a source');
  assert.equal(await evaluate('document.querySelectorAll("img,video").length'),0);
  await shot('sources');
  await key('Back','Enter');
  await check('address');
  await shot('address');
  await key('Enter');
  await check('address');
  assert.match(await displayed('[role=alert]'),/HTTP/);
  await key('ArrowDown','ArrowRight','Enter');
  await check('address');
  assert.match(await displayed('label'),/control URL/);
  await shot('control');
  await click('cancel');
  await check('network');
  await key('Enter','Back');
  await check('network');
  console.log('Offline chooser, URL validation, remote focus and Back passed.');
};
