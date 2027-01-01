'use strict';
const fs = require('fs');
const checkFocus = require('./focus.cjs');
const path = require('path');
const assert = require('assert').strict;
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));

module.exports = async ({win,evaluate,data}) => {
  async function waitFor(test,seconds=15) {
    const until = Date.now()+seconds*1000;
    while(Date.now()<until) {
      if(await evaluate(test)) return;
      await delay(80);
    }
    throw Error('Timed out waiting for '+test+'\n'+await evaluate('document.body.innerText'));
  }
  async function snapshot(id) {
    await delay(800);
    const image=await win.webContents.capturePage();
    fs.writeFileSync(path.join(data,id+'.png'),image.toPNG());
    console.log(id, image.getSize(),await evaluate('[innerWidth,innerHeight,document.activeElement.id,document.getElementById("fps").textContent]'));
  }
  async function key(key) {
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:"+JSON.stringify(key)+"}))");
  }
  await waitFor('document.getElementById("fps").textContent.includes(".")');
  assert.equal(await evaluate('typeof require'), 'undefined');
  assert.equal(await evaluate('innerWidth'),1920);
  assert.equal(await evaluate('innerHeight'),1080);
  assert.equal(await evaluate('engine.orbit(17,2000000)'),7030);
  assert.ok(await evaluate('navigator.userAgent.includes("Chrome/87.")'));
  await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  await snapshot('nano');
  await key('ArrowUp'); await key('ArrowRight');
  await checkFocus(evaluate,'calibrate');
  await key('ArrowDown');
  await checkFocus(evaluate,'run');
  await key('ArrowLeft'); await key('Enter');
  await waitFor('document.getElementById("state").textContent==="Paused"');
  await key('Escape');
  await key('ArrowUp'); await key('Enter');
  await waitFor('innerWidth===1280 && innerHeight===720 && profile.id==="compact" && intervals.length>4');
  await snapshot('compact');
  const current = await evaluate('profile.rate');
  await evaluate("document.getElementById('slower').click()");
  await waitFor('profile.rate==='+Math.min(current+.5,20));
  await evaluate("document.getElementById('more').click()");
  assert.equal(await evaluate('steps[level]'),500000);
  await key('Escape'); await key('Enter');
  await waitFor('!document.querySelector("table").hidden',35);
  await checkFocus(evaluate,'close');
  await snapshot('report');
  assert.equal(await evaluate('document.querySelectorAll("tbody tr").length'),3);
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{keyCode:461}))");
  await waitFor('document.getElementById("overlay").hidden');
  console.log('Renderer checks passed');
};
