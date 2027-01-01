import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {locate} from './tv-address.mjs';
import {createReceiver} from './receive.mjs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const [profile='nano',address] = process.argv.slice(2);
const gui = typeof process.send === 'function';
const port = 8787;
function notify(stage, message) {
  if (gui && process.connected) process.send({stage,message});
  else console.log(message || stage);
}

// Closing the lab also closes the temporary listener, even if the desktop
// process exits unexpectedly before a TV has visited.
if (gui) process.on('disconnect',()=>process.exit(0));

async function calibrate() {
  const {peer,host} = await locate(profile,address);
  if (peer === host) throw Error('Choose a TV address other than this Mac.');
  const url = 'http://'+host+':'+port;
  fs.mkdirSync('.local',{recursive:true});
  await new Promise((resolve,reject) => {
    const server = createReceiver({host,peer},notify,sample=>{
      const output = {...sample,profile,at:new Date().toISOString()};
      fs.writeFileSync('.local/'+profile+'-tv.json',JSON.stringify(output,null,2)+'\n');
    });
    server.once('error',err=>{
      server.close();
      reject(err.code === 'EADDRINUSE' ? Error('Close the other calibration window and try again.') : err);
    });
    server.once('close',resolve);
    server.listen(port,host,()=>{
      if (gui) notify('waiting',url);
      else console.log('Open '+url+' on the '+profile+' TV. Keep this terminal open. Ctrl+C cancels.');
    });
  });
  if (gui) { notify('received'); process.disconnect(); return; }
  console.log('Matching desktop CPU speed. Keep other work light for the next minute.');
  const result = spawnSync('bash',['scripts/desktop.sh','--fit',profile],{stdio:'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status || 1;
  else console.log('Ready. Start this profile with npm start -- '+profile);
}
calibrate().catch(error=>{
  notify('error',error.message);
  if (gui && process.connected) process.disconnect();
  process.exitCode = 1;
});
