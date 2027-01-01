'use strict';
// Time in milliseconds. Use a ratio so both tests have equal influence
// regardless of their absolute duration.
const error = (observed, expected) => Math.log(observed / expected);
const bound = rate => Math.max(1, Math.min(20, Math.round(rate * 100) / 100));
function bestFit(trials, target, mode = 'balanced') {
  function loss(t) {
    const wasm = error(t.wasm, target.wasm) ** 2;
    const layout = error(t.layout, target.layout) ** 2;
    if (mode === 'blood') return wasm;
    if (mode === 'layout') return layout;
    return wasm + layout;
  }
  return trials.reduce((best, trial) => loss(trial) < loss(best) ? trial : best);
}

async function fit(target, run) {
  const trials = [];
  async function tryRate(value) {
    const rate = bound(value);
    const cached = trials.find(t => Math.abs(t.rate-rate) < 0.045);
    if (cached) return cached;
    const trial = { rate, ...await run(rate) };
    trials.push(trial);
    return trial;
  }
  const base = await tryRate(1);
  // Probe each workload independently. Blink layout often scales nonlinearly.
  for (const key of ['wasm','layout']) {
    let point = base;
    for (let n=0; n<3; n++) {
      const ratio = target[key] / point[key];
      if (Math.abs(ratio-1) < 0.075) break;
      const next = await tryRate(point.rate * Math.pow(ratio, n === 0 ? 1 : 0.65));
      if (point === next) break;
      point = next;
    }
  }
  const blood = bestFit(trials,target,'blood').rate;
  const layout = bestFit(trials,target,'layout').rate;
  await tryRate(Math.sqrt(blood * layout));
  const balanced = bestFit(trials,target).rate;
  const validation = await run(balanced);
  return {rates:{balanced,blood,layout},trials,validation};
}
module.exports = { fit, bestFit, bound };
