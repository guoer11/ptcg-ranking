'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const release=read('site-version.js').match(/const SITE_VERSION = 'v([^']+)'/)[1];
const css=read('desktop-wide.css').replace(/\/\*[\s\S]*?\*\//g,'').trim();
assert.equal(css,'','legacy wide stylesheet must not override original widths');
assert.match(read('styles.css'),/width: min\(1120px, calc\(100% - 32px\)\)/);
assert.match(read('history-center.css'),/\.history-center-main\{max-width:1080px\}/);
for(const p of ['pairing.html','history.html','index.html','tournaments.html']){
 const h=read(p);
 assert.doesNotMatch(h,/desktop-wide\.css/);
 assert(h.includes('site-version.js?v='+release),p+' release asset mismatch');
}
assert.match(read('pairing.html'),/<main class="wrap pairing-main"/);
assert.match(read('history.html'),/<main class="wrap pairing-main history-center-main"/);
assert.doesNotMatch(read('family-notify.html'),/desktop-wide\.css/);
for(const p of ['.github/workflows/deploy-pages.yml','.github/workflows/archive-registration-offline-review.yml'])assert.match(read(p),/cp desktop-wide\.css _site\//);
console.log('PASS: original 1120px pairing and 1080px history widths, no wide overrides, consistent version and deployment assets');
