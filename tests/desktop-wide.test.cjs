'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const release=read('site-version.js').match(/const SITE_VERSION = 'v([^']+)'/)[1];
const query='(min-width: 1280px) and (hover: hover) and (pointer: fine)';
const css=read('desktop-wide.css').replace(/\/\*[\s\S]*?\*\//g,'').trim();
assert.equal(css,"@media (min-width: 1280px) and (hover: hover) and (pointer: fine) {\n  body.site-bottom-nav-page .wrap {\n    width: min(1800px, calc(100% - clamp(32px, 4vw, 96px)));\n  }\n  body.site-bottom-nav-page .history-center-main {\n    max-width: 1800px;\n  }\n}");
assert.match(read('styles.css'),/width: min\(1120px, calc\(100% - 32px\)\)/);
assert.match(read('history-center.css'),/\.history-center-main\{max-width:1080px\}/);
for(const p of ['pairing.html','history.html']){
 const h=read(p),link=h.match(/<link rel="stylesheet" href="desktop-wide\.css\?v=([^"]+)" media="([^"]+)">/);
 assert(link,p+' missing wide stylesheet');assert.equal(link[1],release);assert.equal(link[2],query);
 assert(h.indexOf(link[0])<h.indexOf('</head>'));
}
for(const p of ['index.html','tournaments.html','family-notify.html'])assert.doesNotMatch(read(p),/desktop-wide\.css/);
for(const p of ['.github/workflows/deploy-pages.yml','.github/workflows/archive-registration-offline-review.yml'])assert.match(read(p),/cp desktop-wide\.css _site\//);
console.log('PASS: PC-only wide media query, two workspace page scope, ranking and tournaments retain original width, original mobile CSS untouched, versioned asset and build integration');
