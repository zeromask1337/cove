'use strict';
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { spawn } = require('child_process');
const { fit, bound } = require('./fit.cjs');
const root = path.resolve(__dirname, '..');
const data = path.join(root,'.local');
const lab = path.join(root,'lab');
const profiles = {
  nano: { name:'43″ NanoCell', model:'43NANO769QA', width:1920, height:1080 },
  compact: { name:'24″ TV', model:'24TQ520S-PZ', width:1280, height:720 }
};
const args = process.argv.slice(2);
const option = key => args.includes(key) ? args[args.indexOf(key)+1] : undefined;
const hidden = ['--fit','--test','--measure','--smoke'].some(k => args.includes(k));
const custom = option('--app');
let id = args.includes('compact') ? 'compact' : 'nano';
let mode = option('--mode') || 'balanced';
let override = Number(option('--rate')) || null;
let win;
let settings;
let receiver = null;
let fitting = false;
fs.mkdirSync(data,{recursive:true});
app.setPath('userData',path.join(data,'session'));
app.enableSandbox();
if (hidden && app.dock) app.dock.hide();

function read(name) {
  const file = path.join(data,id+'-'+name+'.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : null;
}
function current() {
  const target = read('tv');
  const fitData = read('fit');
  const matched = target && fitData && target.at === fitData.source && target.version === 1;
  const rates = matched ? fitData.rates : null;
  const rate = bound(override || (rates && rates[mode]) || 4);
  return { ...profiles[id], id, rate, rates, target, mode:override ? 'manual' : (matched ? mode : 'estimate') };
}

function allowed(url, folder) {
  try {
    if (!url.startsWith('file:///')) return false;
    return fs.realpathSync(fileURLToPath(url)).startsWith(folder + path.sep);
  } catch (_) { return false; }
}

const send = (method,params) => win.webContents.debugger.sendCommand(method,params);
const evaluate = code => win.webContents.executeJavaScript(code);
const throttle = rate => send('Emulation.setCPUThrottlingRate',{rate});
function viewport() {
  const [w,h] = win.getContentSize();
  const {width,height} = profiles[id];
  return send('Emulation.setDeviceMetricsOverride',{
    width,height,screenWidth:width,screenHeight:height,mobile:false,deviceScaleFactor:1,
    scale:Math.min(1, w/width, h/height)
  });
}

async function setupWindow() {
  if (!['balanced','layout','blood'].includes(mode)) throw Error('Use --mode balanced, blood or layout');
  if (args.includes('--rate') && !(override >= 1 && override <= 20)) throw Error('Use --rate 1 through 20');
  if (args.includes('--app') && !custom) throw Error('Supply an app directory after --app');
  const folder = fs.realpathSync(custom || lab);
  const display = screen.getPrimaryDisplay().workAreaSize;
  const w = Math.min(1280, Math.floor(Math.min(display.width-60,(display.height-90)*16/9)/16)*16);
  win = new BrowserWindow({
    width:w, height:w*9/16, useContentSize:true, minWidth:720, minHeight:405,
    show:false, backgroundColor:'#0a1014', title:'Blood TV Lab',
    webPreferences:{ nodeIntegration:false, contextIsolation:true, enableRemoteModule:false,
      sandbox:true, webSecurity:true, backgroundThrottling:false, webviewTag:false, partition:'tv-lab',
      ...(custom ? {} : {preload:path.join(__dirname,'bridge.cjs')}) }
  });
  win.setAspectRatio(16/9);
  win.setMaximumSize(1280,720+win.getSize()[1]-win.getContentSize()[1]);
  const wc = win.webContents;
  // No network access, popups, device permissions or renderer Node integration.
  wc.session.webRequest.onBeforeRequest((req,done) => done({cancel:!allowed(req.url,folder)}));
  wc.session.setPermissionRequestHandler((wc,permission,done) => done(false));
  wc.on('will-navigate',e => e.preventDefault());
  wc.on('new-window',e => e.preventDefault());
  wc.on('render-process-gone',(_,details) => fail(Error('Renderer '+details.reason)));
  wc.on('console-message',(_,level,message) => {
    if (level >= 3) console.error(message);
  });
  wc.debugger.attach('1.3');
  win.on('closed',()=>{ stopReceiver(); app.quit(); });
  wc.on('did-start-loading',stopReceiver);
  // Attach device metrics once the first renderer has committed.
  await win.loadURL('about:blank');
  await viewport();
  win.on('resize',()=>viewport().catch(fail));
}

async function run(rate) {
  await throttle(rate);
  const r = await evaluate('Bench.measure(window.probeEngine)');
  if (![r.wasm,r.layout,r.frame].every(n=>isFinite(n) && n>0) || r.chrome !== 87 ||
      r.width !== profiles[id].width || r.height !== profiles[id].height) throw Error('Invalid runtime measurement '+JSON.stringify(r));
  console.log(id, rate+'×',r.width+'×'+r.height, 'Blood',r.wasm.toFixed(2),'ms, layout',r.layout.toFixed(2),'ms, rAF',r.frame.toFixed(2),'ms');
  return {wasm:r.wasm,layout:r.layout,frame:r.frame};
}

async function loadProbe(insideLab=false) {
  if (!insideLab) await win.loadFile(path.join(lab,'probe.html'));
  await evaluate('Bench.local().then(engine=>{window.probeEngine=engine;return true})');
}

async function tune(insideLab=false) {
  const target = read('tv');
  if (!target || target.version !== 1) throw Error('First run npm run calibrate -- '+id+' and open the URL on your TV.');
  console.log('TV reference',target.wasm,'ms Blood,',target.layout,'ms layout,',target.frame,'ms frame');
  await loadProbe(insideLab);
  const result = await fit(target,rate=>{
    if (insideLab) calibrationStatus({stage:'fitting',message:rate+'×'});
    return run(rate);
  });
  const output = {source:target.at, at:new Date().toISOString(), ...result};
  fs.writeFileSync(path.join(data,id+'-fit.json'),JSON.stringify(output,null,2)+'\n');
  console.log('Saved CPU rates',result.rates);
  for (const key of ['wasm','layout']) {
    const difference = 100*(result.validation[key]/target[key]-1);
    console.log(key+' validation difference '+(difference>0?'+':'')+difference.toFixed(1)+'%');
  }
  return result.validation;
}

function calibrationStatus(payload) {
  if (!win.isDestroyed()) win.webContents.send('calibration',payload);
}
function stopReceiver() {
  if (!receiver) return;
  const child = receiver;
  receiver = null;
  child.kill();
}
async function finishCalibration() {
  fitting = true;
  try {
    const sample = await tune(true);
    mode='balanced';
    override=null;
    await apply();
    calibrationStatus({stage:'complete',sample,profile:settings});
  } catch (error) {
    await apply();
    calibrationStatus({stage:'error',message:error.message});
  } finally { fitting = false; }
}
function startReceiver() {
  if (receiver || custom || fitting) return;
  const child = spawn('node',[path.join(__dirname,'calibrate.mjs'),id],{
    cwd:root, stdio:['ignore','inherit','inherit','ipc']
  });
  receiver = child;
  function failed(message) {
    if (receiver !== child) return;
    stopReceiver();
    calibrationStatus({stage:'error',message});
  }
  child.on('error',err=>failed(err.message));
  child.on('close',()=>failed('The receiver stopped. Start calibration again.'));
  child.on('message',payload=>{
    if (receiver !== child) return;
    if (payload.stage === 'received') {
      receiver = null;
      finishCalibration().catch(fail);
    } else if (payload.stage === 'error') failed(payload.message);
    else {
      if (payload.stage === 'waiting') console.log('TV calibration ready at '+payload.message);
      calibrationStatus(payload);
    }
  });
}

async function apply() {
  settings = current();
  await throttle(settings.rate);
  if (!custom) win.webContents.send('profile',settings);
  win.setTitle((custom ? 'Cove   /   ' : 'Blood TV Lab   /   ')+settings.model+'   ·   '+settings.width+' × '+settings.height+'   ·   '+settings.rate+'× CPU slowdown  ('+settings.mode+')');
}
async function action(key) {
  if (fitting) return;
  if (key === 'cancel') { stopReceiver(); return; }
  if (key === 'calibrate') { startReceiver(); return; }
  if (receiver) return;
  if (key === 'profile') {
    id = id === 'nano' ? 'compact' : 'nano';
    override = null;
    mode = 'balanced';
    await viewport();
  } else if (key === 'faster' || key === 'slower') {
    override = bound(settings.rate + (key === 'faster' ? -0.5 : 0.5));
  } else if (key === 'auto') {
    override = null;
    mode = 'balanced';
  } else if (key === 'mode') {
    if (override) { override=null; mode='balanced'; }
    else if (settings.rates) {
      mode = {balanced:'blood',blood:'layout',layout:'native'}[mode];
      if (mode === 'native') { override=1; mode='balanced'; }
    } else { override = 1; }
  } else return;
  await apply();
}
async function openApp() {
  const folder = custom || lab;
  const infoPath = path.join(folder,'appinfo.json');
  const main = fs.existsSync(infoPath) ? JSON.parse(fs.readFileSync(infoPath)).main : 'index.html';
  const file = path.resolve(folder, main || 'index.html');
  if (!fs.realpathSync(file).startsWith(fs.realpathSync(folder)+path.sep)) throw Error('Expected an HTML entry inside the app directory.');
  const web = win.webContents;
  web.on('before-input-event',(event,input) => {
    if (custom && input.key === 'Escape') {
      event.preventDefault();
      const type = input.type === 'keyUp' ? 'keyup' : 'keydown';
      evaluate("document.dispatchEvent(new KeyboardEvent('"+type+"',{key:'GoBack',keyCode:461,which:461,bubbles:true,cancelable:true}))").catch(fail);
      return;
    }
    if (input.type !== 'keyDown' || !input.meta) return;
    if (input.key === 'r') { event.preventDefault(); if (!fitting) web.reload(); return; }
    const key = ({'1':'profile','0':'auto','-':'faster','=':'slower','+':'slower'})[input.key];
    if (key) { event.preventDefault(); action(key).catch(fail); }
  });
  ipcMain.on('action',(event,key)=>{
    if (event.sender === web && !custom) action(key).catch(fail);
  });
  // Apply the CPU limit before an app starts. The lab installs its controls first.
  if (custom) await apply();
  await win.loadFile(file);
  web.on('did-finish-load',()=>apply().catch(fail));
  await apply();
  console.log(win.getTitle());
  if (!hidden) win.show();
  if (!custom && args.includes('--calibrate')) calibrationStatus({stage:'start'});
}

function fail(err) { console.error(err.message || err); app.exit(1); }
// The Cinema suite opens and decodes several videos on a throttled renderer.
const timeout = args.includes('--fit') ? 180000 : custom && args.includes('--test') ? 120000 : 65000;
if(hidden) setTimeout(()=>fail(Error('Timeout')),timeout);
app.whenReady().then(async()=>{
  await setupWindow();
  if (args.includes('--fit')) await tune();
  else if (args.includes('--measure')) {
    await loadProbe();
    const profile = current();
    const measurement = await run(profile.rate);
    fs.writeFileSync(path.join(data,id+'-measurement.json'), JSON.stringify({profile,measurement},null,2)+'\n');
  } else {
    await openApp();
    if (args.includes('--test')) {
      const test = custom ? require('../tests/cinema.cjs') : require('../tests/renderer.cjs');
      await test({win,evaluate,data});
    }
    if (args.includes('--smoke')) console.log(await evaluate('[document.title,innerWidth,innerHeight,navigator.userAgent]'));
  }
  if (hidden) app.quit();
}).catch(fail);
