'use strict';
// Inline the player and its embedded WebAssembly. Media comes from DLNA.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const base = path.join(root,'app');
const read = f=>fs.readFileSync(path.join(base,f),'utf8');

function pack(html) {
  return html
    .replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+read('style.css')+'</style>')
    .replace(/<script src="([\w.-]+\.js)"><\/script>/g,(_,name)=>'<script>'+read(name)+'</script>');
}

if(require.main===module){
  const html = pack(read('index.html'));
  fs.mkdirSync(path.join(root,'dist'),{recursive:true});
  const dest = path.join(root,'dist','Cove.html');
  fs.writeFileSync(dest,html);
  console.log('Saved '+dest);
}
module.exports = {pack};
