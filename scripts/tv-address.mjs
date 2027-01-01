import {spawn} from 'node:child_process';
import dgram from 'node:dgram';
import {lookup} from 'node:dns/promises';
import {isIPv4} from 'node:net';

const devices = {
  nano:'LG webOS TV NANO769QA',
  compact:'[LG] webOS TV TQ520S'
};

// Resolve the selected TV's advertised AirPlay name. No pairing or commands.
async function resolveTV(key) {
  const name = devices[key];
  const hostname = await new Promise((resolve,reject) => {
    const child = spawn('dns-sd',['-L',name,'_airplay._tcp','local.'],{stdio:['ignore','pipe','ignore']});
    const timer = setTimeout(()=>child.kill(),5500);
    let response = '';
    child.stdout.on('data',data=>{
      response += data;
      const match = response.match(/can be reached at (\S+?):\d+/);
      if (match) { resolve(match[1]); child.kill(); }
    });
    child.on('error',reject);
    child.on('close',()=>{
      clearTimeout(timer);
      reject(Error('Could not find '+name+'. Turn it on and check AirPlay, or pass its IPv4 address after '+key+'.'));
    });
  });
  return (await lookup(hostname,{family:4})).address;
}

export async function locate(profile, address) {
  if (!Object.hasOwn(devices,profile)) throw Error('Choose nano or compact.');
  const peer = address || await resolveTV(profile);
  if (!isIPv4(peer)) throw Error('Expected the TV’s local IPv4 address.');
  const route = dgram.createSocket('udp4');
  try {
    await new Promise((resolve,reject)=>{
      route.once('error',reject);
      route.connect(8787,peer,resolve);
    });
    return {peer,host:route.address().address};
  } finally { route.close(); }
}
