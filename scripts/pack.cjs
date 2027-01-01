'use strict';
// Export a single offline file. The source resolves each filename from one
// embedded copy, even when several catalog entries share the same clip.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const base = path.join(root,'app');
const read = f=>fs.readFileSync(path.join(base,f),'utf8');

function pack(html) {
  const media = {};
  const types = {'.webp':'image/webp', '.webm':'video/webm'};
  for(const name of fs.readdirSync(path.join(base,'media'))){
    const type = types[path.extname(name)];
    if(!type) continue;
    const bytes = fs.readFileSync(path.join(base,'media',name));
    media[name] = 'data:'+type+';base64,'+bytes.toString('base64');
  }
  return html
    .replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+read('style.css')+'</style>')
    .replace(/<script src="([\w.-]+\.js)"><\/script>/g,(_,name)=>{
      const assets = name==='bridge.js' ? 'window.coveMedia='+JSON.stringify(media)+';\n' : '';
      return '<script>'+assets+read(name)+'</script>';
    });
}

if(require.main===module){
  const html = pack(read('index.html'));
  fs.mkdirSync(path.join(root,'dist'),{recursive:true});
  const dest = path.join(root,'dist','Cove.html');
  fs.writeFileSync(dest,html);
  console.log('Saved '+dest);
}
module.exports = {pack};
