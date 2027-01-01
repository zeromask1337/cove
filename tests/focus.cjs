'use strict';
const assert = require('assert').strict;

function luminance(rgb) {
  const [r,g,b]=rgb.match(/\d+/g).map(n=>n/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
  return 0.2126*r+0.7152*g+0.0722*b;
}

// Check painted styles in the TV renderer, including nested icons and secondary text.
module.exports = async function checkFocus(evaluate,id,pointer=false) {
  const state=await evaluate(`(()=>{
    const controls=[...document.querySelectorAll('button,input')];
    const action=el=>el.dataset.action||el.id;
    const target=controls.find(el=>action(el)===${JSON.stringify(id)});
    const surface=el=>getComputedStyle(el).backgroundColor;
    const style=getComputedStyle(target);
    const labels=target.querySelectorAll('svg,span:not(.timing),strong,small,em');
    const colors=[target,...labels].map(el=>getComputedStyle(el).color);
    if(target.matches('input')) colors.push(getComputedStyle(target,'::placeholder').color);
    return {
      thumb:target.matches('.timeline') ? parseFloat(getComputedStyle(target.querySelector('i'),'::after').width)/innerWidth : 0,
      focused:target===document.activeElement, hovered:target.matches(':hover'),
      outline:style.outlineStyle, shadow:style.boxShadow,
      borderless:['Top','Right','Bottom','Left'].every(side=>
        style['border'+side+'Width']==='0px'||style['border'+side+'Color']==='rgba(0, 0, 0, 0)'),
      fill:surface(target), colors,
      sameFill:controls.filter(el=>surface(el)===surface(target)).map(action)
    };
  })()`);
  assert.ok(pointer?state.hovered:state.focused,id);
  assert.equal(state.outline,'none',id);
  assert.equal(state.shadow,'none',id);
  assert.ok(state.borderless,id+' has a visible border');
  if (state.thumb) {
    assert.ok(state.thumb>0.012,'Focused seek handle must grow');
    return;
  }
  assert.match(state.fill,/^rgb\(/,id+' needs a solid fill');
  assert.deepEqual(state.sameFill,[id],id+' must stand out from the other controls');
  const bg=luminance(state.fill);
  if(!pointer) assert.ok(bg>0.35,id+' needs a bright focus fill');
  for(const color of state.colors) {
    const fg=luminance(color);
    assert.ok((Math.max(bg,fg)+0.05)/(Math.min(bg,fg)+0.05)>=4.5,id+' '+color+' on '+state.fill);
  }
};
