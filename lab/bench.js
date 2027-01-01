// The TV and the desktop use this exact workload. Keep it Chromium 87 compatible.
(function () {
  'use strict';
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  function median(samples) {
    const sorted = samples.slice().sort((a,b) => a-b);
    return sorted[Math.floor(sorted.length / 2)];
  }
  async function load(bytes) {
    if (!window.WebAssembly) throw Error('WebAssembly is unavailable in this browser.');
    const { instance } = await WebAssembly.instantiate(bytes);
    const engine = instance.exports;
    if (engine.__wasm_call_ctors) engine.__wasm_call_ctors();
    if (engine.orbit(17, 2000000) !== 7030) throw Error('Blood self-test failed.');
    return engine;
  }
  async function measure(engine, progress = () => {}, count = 9) {
    // Use fixed CSS pixels across viewports. Read geometry after each change
    // to force real style calculation and layout without timing the dashboard.
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-2000px;top:0;display:flex;flex-wrap:wrap;visibility:hidden;contain:strict;height:900px';
    for (let i=0; i<72; i++) {
      const tile = document.createElement('div');
      tile.style.cssText='flex:1 0 116px;height:60px;margin:2px';
      box.appendChild(tile);
    }
    const cpu = [], layout = [], frames = [];
    let sum = 0;
    document.body.appendChild(box);
    try {
      for (let i=-3; i<count; i++) {
        progress('Testing Blood and layout', (i+3)/(count+3)*0.7);
        await frame();
        let start = performance.now();
        sum += engine.orbit(i+41, 2000000) + engine.orbit(i+97, 2000000);
        const elapsed = performance.now()-start;
        await frame();
        start = performance.now();
        for (let j=0; j<80; j++) {
          box.style.width = (810 + j*3) + 'px';
          sum += box.lastChild.offsetLeft;
        }
        const paint = performance.now()-start;
        if (i>=0) { cpu.push(elapsed); layout.push(paint); }
      }
      progress('Measuring display cadence', 0.8);
      let last = await frame();
      for (let i=0; i<61; i++) {
        const now = await frame();
        frames.push(now-last);
        last = now;
      }
    } finally { box.remove(); }
    const match = navigator.userAgent.match(/Chrome\/(\d+)/);
    return { version: 1, wasm: median(cpu), layout: median(layout), frame: median(frames),
      width: innerWidth, height: innerHeight, chrome: match ? Number(match[1]) : 0, sum, cpu, layouts:layout };
  }
  window.Bench = { load, measure, median };
})();

// webOS packaged applications run under file://, where fetch is unreliable.
Bench.local = () => new Promise((resolve, reject) => {
  const request = new XMLHttpRequest();
  request.open('GET', 'engine.wasm');
  request.responseType = 'arraybuffer';
  request.onload = () => Bench.load(request.response).then(resolve, reject);
  request.onerror = () => reject(Error('Could not read the packaged Blood module.'));
  request.send();
});
