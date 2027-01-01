'use strict';
const byId = id => document.getElementById(id);
const field = byId('field'), trace = byId('trace');
const surface = field.getContext('2d',{alpha:false});
const plot = trace.getContext('2d');
const intervals = [], work = [];
const steps = [0,50000,100000,250000,500000,1000000,2000000,4000000,8000000];
let engine, profile, last = 0, refreshed = 0, phase = 0, seed = 498;
let paused = false, measuring = false, level = 3;
let budget = 1000/60;
let request = 0;
const controls = ['less','load','more','faster','mode','slower','pause','run'];
const modes = {estimate:'Uncalibrated', manual:'Manual', balanced:'Balanced fit', blood:'Blood fit', layout:'Layout fit'};

function resetSamples() {
  intervals.length = work.length = 0;
  last = 0;
  refreshed = 0;
  byId('fps').textContent = byId('work').textContent = byId('p95').textContent = '–';
  plot.clearRect(0,0,trace.width,trace.height);
}
function size() {
  for (const canvas of [field,trace]) {
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
  }
  resetSamples();
  drawField();
  last=0;
}
function update(config) {
  profile = config;
  byId('model').textContent = config.name;
  byId('res').textContent = config.width+' × '+config.height;
  byId('mode').textContent = config.rate+'×';
  byId('fit').textContent = config.model+'   ·   '+modes[config.mode];
  budget = config.target ? config.target.frame : 1000/60;
  byId('budget').textContent = budget.toFixed(1)+' ms '+(config.target ? 'TV interval' : 'reference');
  if (engine) resetSamples();
}
function setLevel(change) {
  level = Math.max(0, Math.min(steps.length-1, level+change));
  const n = steps[level];
  byId('load').textContent = (n === 0 ? '0' : n < 1e6 ? n/1000+'k' : n/1e6+'M')+' steps';
  resetSamples();
}

// A fixed-size render workload makes it easier to isolate the effect of
// changing the amount of Blood code executed on every frame.
function drawField() {
  const c = surface, w=field.width, h=field.height;
  c.fillStyle='#0b0b0f';
  c.fillRect(0,0,w,h);
  const glow = c.createRadialGradient(w*.754,h*.48,0,w*.754,h*.48,w*.405);
  glow.addColorStop(0,'#4d1f24'); glow.addColorStop(.6,'#25131c'); glow.addColorStop(1,'#0b0b0f');
  c.fillStyle = glow;
  c.fillRect(0,0,w,h);
  const ink=c.createLinearGradient(w*.26,0,w,0);
  ink.addColorStop(0,'#0b0b0f'); ink.addColorStop(.15,'#803959');
  ink.addColorStop(.42,'#fc5340'); ink.addColorStop(.65,'#ffc084');
  ink.addColorStop(.82,'#f14332'); ink.addColorStop(1,'#7f2341');
  c.strokeStyle=ink;
  c.lineWidth=w*.00085;
  const t = 0.75;
  for(let k=0;k<69;k++){
    const a=k/68;
    c.globalAlpha=.36+.55*Math.sin(a*Math.PI);
    c.beginPath();
    for(let i=0;i<=60;i++){
      const u=i/60;
      const x=.24+u*.81;
      const ridge= u-.59+.12*Math.sin(a*3.3+t*.81)+.024*Math.sin(t*1.1);
      const envelope=Math.exp(-18*ridge*ridge);
      const swell=Math.sin(u*10.4-1.6*a+t*.71)*.12 + Math.cos(6*u+3*a+t)*.067;
      const y=.51+.20*a + swell - envelope*(.47-.22*a) + .077*Math.sin(13*u+4*a+t*.58);
      c.lineTo(x*w,(y*.74+.14)*h);
    }
    c.stroke();
  }
  c.globalAlpha=1;
  const fade=c.createLinearGradient(0,.64*h,0,.865*h);
  fade.addColorStop(0,'rgba(11,11,15,0)'); fade.addColorStop(1,'#0b0b0f');
  c.fillStyle=fade;
  c.fillRect(0,.64*h,w,h*.36);
}
function stats() {
  const n=intervals.length;
  if (!n) return;
  const sorted=intervals.slice().sort((a,b)=>a-b);
  const p95=sorted[Math.ceil(n*.95)-1];
  byId('fps').textContent = (1000*n/intervals.reduce((a,b)=>a+b,0)).toFixed(1);
  byId('p95').textContent = p95.toFixed(1)+' ms';
  byId('work').textContent = Bench.median(work).toFixed(1)+' ms';
  const w=trace.width,h=trace.height;
  const y=ms=>h*(1-Math.min(ms/(budget*3),.97));
  plot.clearRect(0,0,w,h);
  plot.fillStyle='#515158';
  plot.fillRect(0,y(budget),w,1);
  const slot=w/120;
  for(let i=0;i<n;i++) {
    plot.fillStyle=intervals[i]>budget*1.25 ? '#ff755e' : '#9a939e';
    plot.fillRect((120-n+i)*slot, y(intervals[i]), slot*.7,h-y(intervals[i]));
  }
}
function tick(time) {
  if (paused || measuring || !engine || !overlay.hidden) return;
  if(last && time>last) {
    intervals.push(time-last);
    if(intervals.length>120) intervals.shift();
    phase += Math.min(100,time-last)*.00085;
  }
  last=time;
  const start = performance.now();
  seed=engine.orbit((seed+47)&8191,steps[level]);
  work.push(performance.now()-start);
  if(work.length>120) work.shift();
  // Composite a prepared layer so the chart itself doesn't dominate the test.
  field.style.transform='translate3d('+Math.sin(phase)*1.8+'vw,'+Math.sin(phase*1.35)*1.45+'vw,0) scaleY('+(1+.11*Math.cos(phase))+')';
  if (!refreshed) refreshed=time;
  if (time-refreshed>400) { stats(); refreshed=time; }
  request=requestAnimationFrame(tick);
}
function resume() {
  cancelAnimationFrame(request);
  byId('state').textContent=paused?'Paused':'Live canvas';
  byId('dot').style.background=paused?'#ffbf6a':'#baf1a0';
  byId('pause').lastElementChild.textContent=paused?'Resume':'Pause';
  byId('playIcon').setAttribute('d',paused?'M6 3l14 9L6 21z':'M5 4h5v16H5zM14 4h5v16h-5z');
  if(!paused) { resetSamples(); request=requestAnimationFrame(tick); }
}

const overlay=byId('overlay'),closeButton=byId('close');
const table=document.querySelector('table'),bar=document.querySelector('progress');
let calibrating=false;
function showResults(sample,title) {
  byId('heading').textContent=title;
  byId('source').textContent=profile.model+'   /   '+profile.rate+'× CPU slowdown';
  const body=table.querySelector('tbody');
  body.textContent='';
  for(const [key,name] of [['wasm','Blood · 4M steps'],['layout','Layout'],['frame','Idle frame']]) {
    const row=body.insertRow(), tv=profile.target && profile.target[key];
    const delta=tv ? Math.round((sample[key]/tv-1)*100) : null;
    for(const value of [name,sample[key].toFixed(2)+' ms',tv ? tv.toFixed(2)+' ms':'—',
      tv ? (delta>0?'+':'')+delta+'%':'—']) row.insertCell().textContent=value;
  }
  table.hidden=false;
  byId('note').textContent=profile.target ?
    'Positive values mean the sandbox took longer. Frame intervals also depend on the Mac display.' :
    'No TV measurement yet. Choose Calibrate TV in the top bar to compare the sandbox with this TV.';
}
function finishDialog() {
  measuring=false;
  calibrating=false;
  bar.hidden=true;
  closeButton.hidden=false;
  closeButton.textContent='Back to live test';
  closeButton.focus();
}
function beginCalibration() {
  if(!profile || !overlay.hidden) return;
  calibrating=true;
  cancelAnimationFrame(request);
  overlay.hidden=false;
  table.hidden=true;
  bar.hidden=true;
  closeButton.hidden=false;
  closeButton.textContent='Cancel';
  closeButton.focus();
  byId('source').textContent=profile.name+'   /   Calibration';
  byId('heading').textContent='Finding your TV…';
  byId('note').textContent='Keep the TV on and connected to the same network as your Mac.';
  window.desktop.action('calibrate');
}
window.desktop.onCalibration(({stage,message,sample,profile:config})=>{
  if(stage==='start') return beginCalibration();
  if(!calibrating) return;
  const heading=byId('heading'), source=byId('source'), note=byId('note');
  if(stage==='waiting') {
    source.textContent=profile.name+'   /   Waiting for TV';
    heading.textContent=message;
    note.textContent='On your '+profile.name+', open Web Browser and type this address into the address bar. Keep this window open until the test finishes.';
  } else if(stage==='connected') {
    source.textContent=profile.name+'   /   TV connected';
    note.textContent='Keep the TV browser in front until you see Done. If the test stops, refresh the page on the TV.';
  } else if(stage==='retry') {
    source.textContent=profile.name+'   /   Try again';
    note.textContent='The measurement was incomplete. Refresh the page on your TV and keep the browser in front.';
  } else if(stage==='fitting') {
    measuring=true;
    closeButton.hidden=true;
    source.textContent=profile.name+'   /   TV results received';
    heading.textContent='Testing '+message+' slowdown';
    note.textContent='You can close the TV browser. Keep the Mac lightly loaded while TV Lab compares CPU speeds.';
  } else if(stage==='complete') {
    update(config);
    showResults(sample,'Calibration saved');
    finishDialog();
  } else if(stage==='error') {
    source.textContent=profile.name+'   /   Calibration';
    heading.textContent='Calibration interrupted';
    note.textContent=message;
    finishDialog();
  }
});
async function benchmark() {
  if(!engine || !overlay.hidden) return;
  measuring=true;
  cancelAnimationFrame(request);
  overlay.hidden=false;
  table.hidden=true;
  bar.hidden=false;
  bar.value=0;
  closeButton.hidden=true;
  byId('run').blur();
  byId('source').textContent=profile.model+'   /   '+profile.rate+'× CPU slowdown';
  byId('note').textContent='Measuring nine runs after three warm-ups.';
  try {
    const sample=await Bench.measure(engine,(text,fraction)=>{
      byId('heading').textContent=text;
      bar.value=fraction;
    });
    showResults(sample,'Benchmark results');
  } catch(err) {
    byId('heading').textContent='Benchmark interrupted';
    byId('note').textContent=err.message;
  } finally {
    finishDialog();
  }
}
function back() {
  if(measuring) return;
  if(calibrating) {
    window.desktop.action('cancel');
    calibrating=false;
  }
  if(!overlay.hidden) { overlay.hidden=true; if(engine) resume(); }
  else if(paused) { paused=false; resume(); }
  byId('run').focus();
}
function activate(id) {
  if(id==='close') { back(); return; }
  if(id==='calibrate') { beginCalibration(); return; }
  if(!overlay.hidden || !engine) return;
  if(id==='pause') { paused=!paused; resume(); }
  else if(id==='run') benchmark();
  else if(id==='load') setLevel(level===steps.length-1 ? -level : 1);
  else if(id==='less' || id==='more') setLevel(id==='less' ? -1 : 1);
  else window.desktop.action(id);
}
for (const el of document.querySelectorAll('button')) {
  el.addEventListener('click',()=>{el.focus();activate(el.id);});
}
document.addEventListener('keydown',e=>{
  if(e.metaKey || e.ctrlKey || e.altKey) return;
  if(e.keyCode===461 || e.key==='Escape' || e.key==='Backspace') { e.preventDefault(); back(); return; }
  if(!overlay.hidden) {
    if(e.key==='Tab') e.preventDefault();
    if(e.key==='Enter' && !e.repeat && !measuring) { e.preventDefault(); back(); }
    return;
  }
  const id=document.activeElement.id;
  const i=controls.indexOf(id);
  if(e.key==='Enter' || e.key===' ') {
    e.preventDefault(); if(!e.repeat) activate(id); return;
  }
  if(!e.key.startsWith('Arrow')) return;
  e.preventDefault();
  if(id==='profile' || id==='calibrate') {
    if(e.key==='ArrowDown') byId('run').focus();
    if(e.key==='ArrowLeft' || e.key==='ArrowRight') byId(id==='profile'?'calibrate':'profile').focus();
  } else if(e.key==='ArrowUp') byId('profile').focus();
  else if(i<0) byId('run').focus();
  else if(e.key!=='ArrowDown') byId(controls[(i+(e.key==='ArrowLeft'?-1:1)+controls.length)%controls.length]).focus();
});
window.addEventListener('resize',size);
document.addEventListener('visibilitychange',()=>{
  if (document.hidden && !paused && !measuring && engine && overlay.hidden) {
    paused = true;
    resume();
  }
  last=0;
});
window.desktop.listen(update);
setLevel(0);
size();
Bench.local().then(e=>{
  engine=e;
  if(overlay.hidden) { byId('run').focus(); resume(); }
}).catch(err=>{byId('state').textContent=err.message;console.error(err);});
