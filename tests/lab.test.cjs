const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { fit,bestFit,bound }=require('../scripts/fit.cjs');

test('packaged Blood module executes the calibration workload without imports',()=>{
  const module = new WebAssembly.Module(fs.readFileSync('lab/engine.wasm'));
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  const engine=new WebAssembly.Instance(module).exports;
  engine.__wasm_call_ctors?.();
  assert.equal(engine.orbit(17,2000000),7030);
  assert.equal(engine.orbit(0,1),2338);
});

test('balanced fit weights ratios, independent of units',()=>{
  const trials = [{rate:2,wasm:2,layout:80},{rate:4,wasm:4,layout:160},{rate:8,wasm:8,layout:320}];
  const target = {wasm:2,layout:320};
  assert.equal(bestFit(trials,target).rate,4);
  assert.equal(bestFit(trials,target,'blood').rate,2);
  assert.equal(bestFit(trials,target,'layout').rate,8);
});

test('fits different CPU and layout rates, and validates with a fresh run',async()=>{
  const probes=[];
  const result=await fit({wasm:64,layout:24},async rate=>{
    probes.push(rate);
    return {wasm:rate*8,layout:rate*12};
  });
  assert.deepEqual(result.rates,{balanced:4,blood:8,layout:2});
  assert.equal(probes.at(-1),4);
  assert.equal(result.validation.wasm,32);
  assert.equal(probes.length,result.trials.length+1);
});

test('a faster target cannot accidentally select a speedup',async()=>{
  const result=await fit({wasm:5,layout:4},async rate=>({wasm:20*rate,layout:5*rate}));
  assert.equal(result.rates.balanced,1);
  assert.equal(bound(30),20);
});
