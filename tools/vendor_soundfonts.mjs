// Builds web/vendor/strudel/soundfonts-1.4.0.js from an unpacked @strudel/soundfonts package.
// Usage: node tools/vendor_soundfonts.mjs <package directory> > web/vendor/strudel/soundfonts-1.4.0.js
// The code is upstream's. Only its module imports and exports become globals, so it can run beside the classic
// @strudel/web script and register sounds with that copy of the audio engine.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const dir=process.argv[2];
const read=name=>readFileSync(join(dir,name),'utf8');
if(JSON.parse(read('package.json')).version!=='1.4.0')throw Error('Expected @strudel/soundfonts 1.4.0.');
const swap=(text,from,to)=>{
  if(!text.match(from))throw Error('Upstream changed: '+from);
  return text.replace(from,to);
};
const names=[];
let loader=read('fontloader.mjs').replace(/import \{([^}]*)\} from '@strudel\/[a-z]+';\n/g,(_,list)=>{
  names.push(...list.split(',').map(name=>name.trim()).filter(Boolean));
  return '';
});
loader=swap(loader,"import gm from './gm.mjs';\n",'').replace(/^export /gm,'');
if(/^(import|export) /m.test(loader))throw Error('Upstream changed: unexpected import or export.');
const gm=swap(read('gm.mjs'),/^export default /,'const gm = ');
process.stdout.write(`// @strudel/soundfonts 1.4.0 (AGPL-3.0-or-later), fontloader.mjs and gm.mjs. Built by tools/vendor_soundfonts.mjs.
(() => {
'use strict';
const { ${names.join(', ')} } = strudel;
${gm.trim()}
${loader.trim()}
window.strudelSoundfonts = { registerSoundfonts, getFontPitch };
})();
`);
