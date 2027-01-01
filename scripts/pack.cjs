'use strict';
// Export a single offline file. Inline the existing static assets once so that
// the same code works in the lab, on disk and in a self-contained preview.
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const base=path.join(root,'app');
const read=f=>fs.readFileSync(path.join(base,f),'utf8');
const images={};
for(const name of fs.readdirSync(path.join(base,'media'))){
  if(!name.endsWith('.webp'))continue;
  const bytes=fs.readFileSync(path.join(base,'media',name));
  images[name.slice(0,-5)]='data:image/webp;base64,'+bytes.toString('base64');
}
const html=read('index.html')
  .replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+read('style.css')+'</style>')
  .replace('<script src="controls.js"></script>',()=>'<script>window.coveImages='+JSON.stringify(images)+';'+read('controls.js')+'</script>')
  .replace('<script src="ui.js"></script>',()=>'<script>'+read('ui.js')+'</script>');
fs.mkdirSync(path.join(root,'dist'),{recursive:true});
const dest=path.join(root,'dist','Cove.html');
fs.writeFileSync(dest,html);
console.log('Saved '+dest);
