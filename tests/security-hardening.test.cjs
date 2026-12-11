'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const pages=["index.html","pairing.html","history.html","tournaments.html","family-notify.html"],supa="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js",integrity="sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV";
for(const page of pages){
 const html=fs.readFileSync(page,'utf8').replace(/\r\n/g,'\n');
 const policy=html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)?.[1];
 assert(policy,page+' CSP missing');const src=policy.split(';').map(v=>v.trim()).find(v=>v.startsWith('script-src '));
 assert(src&&!/unsafe-inline|unsafe-eval/.test(src),page+' unsafe script policy');
 assert.match(policy,/script-src-attr 'none'/);assert.match(policy,/object-src 'none'/);assert.match(policy,/base-uri 'none'/);
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  const url=m[1].match(/\bsrc="([^"]+)"/)?.[1];
  if(url&&/^https?:/.test(url)){assert.equal(url,supa);assert(m[1].includes('integrity="'+integrity+'"'));assert.match(m[1],/crossorigin="anonymous"/);assert(src.includes(url));}
  if(!url&&m[2].trim()){const hash=crypto.createHash('sha256').update(m[2]).digest('base64');assert(src.includes("'sha256-"+hash+"'"),page+' inline script hash mismatch');}
 }
 assert.doesNotMatch(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),/\son[a-z]+\s*=/i,page+' inline event handler');
}
for(const name of ["deploy-pages.yml","update-ranking.yml","update-tournaments.yml","sync-knockout-results.yml","sync-preliminary.yml"]){const s=fs.readFileSync('.github/workflows/'+name,'utf8');for(const m of s.matchAll(/uses:\s+actions\/[\w-]+@([^\s#]+)/g))assert.match(m[1],/^[a-f0-9]{40}$/,name+' unpinned action');}
console.log('PASS: CSP inline hashes, exact CDN URL/SRI, no inline handlers, pinned PTCG workflow actions');
