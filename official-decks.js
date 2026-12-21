(() => {
'use strict';
if(window.PTCGOfficialDecks)return;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validCode=s=>/^[A-Za-z0-9]{6}-[A-Za-z0-9]{6}-[A-Za-z0-9]{6}$/.test(s||'');
const validId=s=>/^tw\d{1,16}$/.test(s||'');
const columns='event_id,player_id,code,event_date,title,league,division,image_path,preview_path,captured_at,deck_name,label_source,override_catalog_id';
const tournamentAccess=()=>typeof tournamentDeckAccess==='function'?tournamentDeckAccess():null;
const client=()=>tournamentAccess()?.client||(typeof pairingClient!=='undefined'?pairingClient:null);
const uid=()=>{const t=tournamentAccess();if(t)return ['admin','guest'].includes(t.role)?t.user:'';return typeof pairingSession!=='undefined'&&typeof pairingAuthorized!=='undefined'&&pairingAuthorized?String(pairingSession?.user?.id||''):'';};
const admin=()=>tournamentAccess()?tournamentAccess().role==='admin':typeof pairingAccessRole!=='undefined'&&pairingAccessRole==='admin';
const check=r=>{if(r.error)throw r.error;return r.data;};
const name=r=>r.deck_name||'尚未辨識';
const dateLabel=r=>{const date=String(r.event_date||'').slice(5).replace('-','/');const league={Ultra:'高級球',Master:'大師球',Great:'超級球',Premier:'紀念球'}[r.league]||'';const group={Junior:'孩童組',Senior:'少年組',Master:'大師組',Open:'全年齡組'}[r.division]||'';return [date,league+group].filter(Boolean).join(' ');};
const eventCache=new Map(),historyCache=new Map(),imageCache=new Map(),jobs=new WeakMap();
let cacheUser='',dialog=null;
function reset(){
 document.querySelectorAll('[data-top8-history-player]').forEach(x=>{x.replaceChildren();x.hidden=true;});
 for(const url of imageCache.values())if(typeof url==='string')URL.revokeObjectURL(url);
 imageCache.clear();eventCache.clear();historyCache.clear();closeDialog();
 document.querySelectorAll('.official-deck-history').forEach(x=>x.remove());
 document.querySelectorAll('[data-official-player]').forEach(x=>{x.textContent='—';});
}
function ensureUser(){const u=uid();if(u!==cacheUser){reset();cacheUser=u;}return u;}
function closeDialog(){if(dialog){const d=dialog;dialog=null;d.close();d.remove();}}
function ensureCss(){
 if(document.getElementById('officialDeckCss'))return;
 const link=document.createElement('link');link.id='officialDeckCss';link.rel='stylesheet';link.href='official-decks.css?v=3.5.2-r2';document.head.append(link);
}
function fetchCached(map,key,fn){
 const old=map.get(key);if(old&&Date.now()-old.at<60000)return old.promise;
 const promise=Promise.resolve().then(fn).catch(e=>{if(map.get(key)?.promise===promise)map.delete(key);throw e;});
 map.set(key,{at:Date.now(),promise});
 if(map.size>50)map.delete(map.keys().next().value);
 return promise;
}
async function mapping(tid,c){
 if(!/^\d+$/.test(String(tid||'')))return null;
 return check(await c.from('official_deck_event_map').select('event_id,official_deck_events(event_date)').eq('tid',String(tid)).maybeSingle());
}
function parseDate(title){
 const d=String(title||'').match(/\b(20\d{2})[/-](\d{1,2})[/-](\d{1,2})/);
 if(!d)return '';
 const year=Number(d[1]),month=Number(d[2]),day=Number(d[3]);
 const date=new Date(Date.UTC(year,month-1,day));
 return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?date.toISOString().slice(0,10):'';
}
async function archivedRows(tid,c){
 const m=await mapping(tid,c);
 if(!m)return {mapped:false,rows:[]};
 return eventRows(m.event_id,c);
}
async function eventRows(eventId,c){
 if(!/^\d{1,12}$/.test(String(eventId)))return {mapped:false,rows:[]};
 const rows=[];
 for(let from=0;from<10000;from+=500){
  const part=check(await c.from('official_deck_index').select(columns).eq('event_id',String(eventId)).order('player_id').range(from,from+499))||[];
  rows.push(...part);if(part.length<500)break;
 }
 return {mapped:true,rows};
}
async function latestRow(tid,title,id,c){
 const m=await mapping(tid,c);
 const date=m?.official_deck_events?.event_date||parseDate(title);
 if(!date)return {unknownDate:true,row:null};
 // Never use a same-day/future recipe as historical scouting.
 const rows=check(await c.from('official_deck_index').select(columns).eq('player_id',id).lt('event_date',date).order('event_date',{ascending:false}).order('event_id',{ascending:false}).limit(1))||[];
 const {data:manual}=await c.from(manualTable).select(manualFields).eq('player_id',id).neq('tid',String(tid)).lt('event_date',date).order('event_date',{ascending:false}).limit(1);
 const recent=manual?.[0];
 if(recent&&(!rows[0]||recent.event_date>rows[0].event_date))return {row:recent};
 return {row:rows[0]||null};
}
async function imageUrl(row,c,user){
 if(!validCode(row.code)||row.preview_path!==row.code+'.jpg')return '';
 const key=user+':'+row.code;
 if(imageCache.has(key))return await imageCache.get(key);
 const pending=(async()=>{
  const blob=check(await c.storage.from('official-deck-images').download(row.preview_path));
  if(uid()!==user||!blob||!blob.size)return '';
  const url=URL.createObjectURL(blob);
  if(imageCache.get(key)!==pending){URL.revokeObjectURL(url);return '';}
  imageCache.set(key,url);
  while(imageCache.size>25){const k=imageCache.keys().next().value,v=imageCache.get(k);if(typeof v==='string')URL.revokeObjectURL(v);imageCache.delete(k);}
  return url;
 })();
 imageCache.set(key,pending);
 try{return await pending;}catch(e){if(imageCache.get(key)===pending)imageCache.delete(key);throw e;}
}
// Find the visible content conservatively, keeping a safety margin around cards.
function cropBounds(data,w,h){
 if(!w||!h||data.length!==w*h*4)return null;
 let left=w,top=h,right=-1,bottom=-1;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,a=data[i+3]/255;
  // Composite transparent pixels against white; ignore almost-white background.
  if(a*(255-Math.min(data[i],data[i+1],data[i+2]))<17)continue;
  if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
 }
 if(right<left||bottom<top)return null;
 const bw=right-left+1,bh=bottom-top+1;
 // Never zoom in on a tiny artifact or a partial/invalid image.
 if(bw<w*.35||bh<h*.3)return null;
 const px=Math.max(2,Math.ceil(w*.015)),py=Math.max(2,Math.ceil(h*.015));
 left=Math.max(0,left-px);top=Math.max(0,top-py);
 right=Math.min(w,right+1+px);bottom=Math.min(h,bottom+1+py);
 if((right-left)/w>.96&&(bottom-top)/h>.96)return null;
 return {x:left/w,y:top/h,w:(right-left)/w,h:(bottom-top)/h};
}
function readCrop(img){
 try{
  const w=img.naturalWidth,h=img.naturalHeight;if(!w||!h)return {readable:false};
  const scale=Math.min(1,640/Math.max(w,h));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return {readable:false};
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  return {readable:true,bounds:cropBounds(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)};
 }catch(e){return {readable:false};}
}
function cropProbe(src,cors=false){
 return new Promise(resolve=>{
  const img=new Image();let timer;
  const finish=v=>{clearTimeout(timer);img.onload=img.onerror=null;resolve(v);};
  img.onload=()=>finish(img);img.onerror=()=>finish(null);
  if(cors){img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';}
  timer=setTimeout(()=>finish(null),5000);img.src=src;
 });
}
function compatibleCrop(img,probe){
 if(!probe?.naturalWidth||!probe?.naturalHeight||!img.naturalWidth||!img.naturalHeight)return false;
 return Math.abs((probe.naturalWidth/probe.naturalHeight)/(img.naturalWidth/img.naturalHeight)-1)<.015;
}
function applyCrop(frame,img,bounds){
 frame.classList.remove('cropped');
 for(const key of ['--deck-aspect','--deck-image-width','--deck-image-left','--deck-image-top'])frame.style.removeProperty(key);
 if(!bounds)return;
 const {x,y,w,h}=bounds;
 frame.style.setProperty('--deck-aspect',String(img.naturalWidth*w/(img.naturalHeight*h)));
 frame.style.setProperty('--deck-image-width',100/w+'%');
 frame.style.setProperty('--deck-image-left',-100*x/w+'%');
 frame.style.setProperty('--deck-image-top',-100*y/h+'%');
 frame.classList.add('cropped');
}
async function fitDeckImage(img,frame,row,c,user,valid){
 const src=img.currentSrc||img.src;
 const current=()=>valid()&&(img.currentSrc||img.src)===src&&img.naturalWidth>0;
 const direct=readCrop(img);
 if(direct.readable){if(current())applyCrop(frame,img,direct.bounds);return;}
 // The original remains a normal, full-resolution official image even if its server disallows CORS.
 // A same-aspect JPG preview is only used to measure margins, never to replace a working original.
 try{
  const url=await imageUrl(row,c,user);
  if(!current())return;
  if(url){
   const probe=await cropProbe(url);
   if(!current())return;
   if(compatibleCrop(img,probe)){
    const result=readCrop(probe);
    if(result.readable){applyCrop(frame,img,result.bounds);return;}
   }
  }
 }catch(e){}
 if(!current()||!src.startsWith('https://asia.pokemon-card.com/'))return;
 const probe=await cropProbe(src,true);
 if(!current()||!compatibleCrop(img,probe))return;
 const result=readCrop(probe);if(result.readable)applyCrop(frame,img,result.bounds);
}
function deckButton(r,onOpen){
 const button=document.createElement('button');button.type='button';button.className='official-deck-button';
 button.innerHTML='<strong>'+esc(name(r))+'</strong><small>'+(r.captured_at?'查看牌組 ›':'封存中 ›')+'</small>';
 button.onclick=onOpen;
 return button;
}
const manualTable='ranking_community_decks';
const manualFields='tid,player_id,event_date,title,deck_name,code,source,shared';
const deckSrc=r=>r.picture||(validCode(r.code)?'https://asia.pokemon-card.com/tw/deck-img/'+r.code+'.png':'');
async function manualPicture(c,r){
 if(r.code)return deckSrc(r);
 return check(await c.from(manualTable).select('picture').eq('tid',r.tid).eq('player_id',r.player_id).single()).picture;
}
async function recipeGrid(c,code,img,valid){
 if(!validCode(code)||!valid())return false;
 img.hidden=true;
 const grid=document.createElement('span');
 grid.className='community-grid';
 grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(72px,100%),1fr));gap:4px;width:100%;padding:6px;background:#eef4fa;box-sizing:border-box';
 grid.textContent='正在讀取官網卡表…';img.after(grid);
 try{
  for(const wait of [0,900,1600,3000,5000,4000]){
   if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
   if(!valid()||!grid.isConnected)return false;
   const rows=check(await c.rpc('community_recipe_cards',{p_code:code}));
   if(!valid()||!grid.isConnected)return false;
   if(!rows)continue;
   if(rows.reduce((n,r)=>n+r[1],0)!==60)break;
   grid.replaceChildren();
   for(const [file,count] of rows){
    const item=document.createElement('span'),pic=new Image(),qty=document.createElement('b');
    item.style.cssText='position:relative;display:block;min-width:0';
    pic.style.cssText='display:block;width:100%;max-width:100%;height:auto;margin:0;aspect-ratio:5/7;object-fit:contain';
    pic.referrerPolicy='no-referrer';pic.alt=file.split('.')[0];pic.src='https://asia.pokemon-card.com/tw/card-img/'+encodeURIComponent(file);
    qty.textContent='×'+count;qty.style.cssText='position:absolute;bottom:2px;right:2px;border-radius:12px;padding:2px 6px;background:#102943;color:white;font:bold 14px sans-serif';
    item.append(pic,qty);grid.append(item);
   }
   return true;
  }
 }catch(e){}
 grid.remove();return false;
}
function manualView(c,r){
 const d=newDialog('社群牌組 · '+r.deck_name),b=d.querySelector('.official-deck-dialog-body');
 b.innerHTML='<p>'+esc(r.event_date)+' · '+esc(r.title)+' · '+esc(r.player_id)+'</p><p>'+esc(r.source)+' '+esc(r.code||'')+'</p><img style="width:100%;cursor:zoom-in" alt="社群卡表"><p role="status"></p>';
 const img=b.querySelector('img'),fail=()=>b.querySelector('[role=status]').textContent='圖片讀取失敗';
 img.onclick=()=>img.style.width=img.style.width==='100%'?'180%':'100%';
 img.referrerPolicy='no-referrer';img.onerror=async()=>{if(!await recipeGrid(c,r.code,img,()=>dialog===d))fail();};manualPicture(c,r).then(src=>{if(d.isConnected)img.src=src;}).catch(fail);

}
async function photo(file){
 if(file.size>15000000)throw Error('請選擇 15 MB 以下的圖片');
 const img=await createImageBitmap(file),canvas=document.createElement('canvas');
 const scale=Math.min(1,2000/Math.max(img.width,img.height));
 canvas.width=img.width*scale;canvas.height=img.height*scale;
 canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);img.close();
 const data=canvas.toDataURL('image/jpeg',0.86);
 if(data.length>2000000)throw Error('圖片過大，請裁切卡表後重試');
 return data;
}
function manualEdit(c,root,tid,id,old,player){
 const title=old?.title||Array.from(document.getElementById('matchArchiveEvent')?.options||[]).find(x=>x.value===tid)?.textContent||'TID '+tid;
 const d=newDialog(old?'管理社群牌組':'補登社群牌組'),b=d.querySelector('.official-deck-dialog-body');
 b.innerHTML='<strong>'+esc(player)+' · '+esc(id)+'</strong><p>'+esc(title)+'</p>'+
 '<form style="display:grid;gap:12px"><label>賽事日期<input name="day" type="date" required></label>'+
 '<label>牌組名稱<input name="deck" required maxlength="100"></label>'+
 '<a href="https://guoer11.github.io/ptcg-deck-analysis/" target="_blank" rel="noopener">開啟牌組分析站編輯牌組 ↗</a>'+
 '<label>台灣官方牌組代碼<input name="code" placeholder="XXXXXX-XXXXXX-XXXXXX"></label>'+
 '<label>或上傳卡表圖片<input name="photo" type="file" accept="image/*"></label>'+
 '<img hidden style="max-width:100%" alt="卡表預覽">'+
 '<label>來源<input name="source" required maxlength="100"></label>'+
 '<label style="display:flex!important;align-items:center;gap:9px;justify-content:flex-start;cursor:pointer"><input type="checkbox" name="shared" style="width:19px!important;height:19px!important;flex:0 0 19px;margin:0;padding:0"> <span>分享給授權者（含來源）</span></label>'+
 '<p role="status"></p><button class="primary-btn">儲存牌組</button></form>';
 const form=b.querySelector('form'),f=form.elements,msg=form.querySelector('p'),img=form.querySelector('img');
 for(const label of form.querySelectorAll('label:not(:last-of-type)'))label.style.cssText='display:grid;gap:5px;min-width:0';
 for(const x of form.querySelectorAll('input:not([type=checkbox])'))x.style.cssText='width:100%;min-width:0;padding:10px;border:1px solid #bacde0;border-radius:9px;font-size:16px';
 f.day.value=old?.event_date||parseDate(title);f.deck.value=old?.deck_name||'';f.code.value=old?.code||'';
 f.source.value=old?.source||'FB · GS ball Tank Team（金球戰車）';f.shared.checked=!!old?.shared;
 let picture=null,seq=0,ready=false;
 async function preview(){
  const n=++seq;ready=false;picture=null;form.querySelector('.community-grid')?.remove();img.hidden=true;msg.textContent='';
  try{
   const code=f.code.value.trim(),file=f.photo.files[0];
   if(code&&!validCode(code)){msg.textContent='代碼格式應為 XXXXXX-XXXXXX-XXXXXX';return;}
   const src=code?deckSrc({code}):file?await photo(file):old&&!old.code?await manualPicture(c,old):'';
   if(!src||n!==seq)return;
   img.referrerPolicy='no-referrer';img.src=src;
   try{await img.decode();}catch(e){
    if(code&&await recipeGrid(c,code,img,()=>n===seq&&dialog===d)){
     msg.textContent='已從官方牌表取得 60 張卡，請確認後儲存。';return;
    }
    throw e;
   }if(n!==seq)return;
   picture=code?null:src;ready=true;img.hidden=false;msg.textContent='請確認卡表與選手相符再儲存。';
  }catch(e){if(n===seq)msg.textContent=f.code.value.trim()?'圖片暫時無法預覽，仍可儲存代碼。':'圖片讀取失敗，請重新選擇圖片。';}
 }
 f.code.oninput=()=>{f.photo.value='';void preview();};f.photo.onchange=()=>{f.code.value='';void preview();};if(old)void preview();
 async function write(remove){
  const row={tid,player_id:id,title,event_date:f.day.value,deck_name:f.deck.value.trim(),code:f.code.value.trim()||null,picture,shared:f.shared.checked,source:f.source.value.trim()};
  if(!remove){
   if(!row.deck_name){msg.textContent='請填寫牌組名稱。';return;}
   if(!row.source){msg.textContent='請填寫來源。';return;}
   if(row.code){
    if(!validCode(row.code)){msg.textContent='代碼格式應為 XXXXXX-XXXXXX-XXXXXX';return;}
    row.picture=null;
   }else if(!ready||!picture){msg.textContent='請輸入牌組代碼，或上傳圖片並等候預覽完成。';return;}
  }
  if(!admin()||form.dataset.busy)return;
  form.dataset.busy='1';msg.textContent='處理中…';
  try{
   const db=c.from(manualTable);
   check(await (remove?db.delete().eq('tid',tid).eq('player_id',id):old?db.update(row).eq('tid',tid).eq('player_id',id):db.insert(row)).select('tid').single());
   historyCache.clear();if(dialog===d)closeDialog();
   if(root.isConnected&&document.getElementById('matchArchiveEvent')?.value===tid)void renderArchive(root,tid);
  }catch(e){msg.textContent='操作失敗，請重新查詢後再試。';delete form.dataset.busy;}
 }
 form.onsubmit=e=>{e.preventDefault();void write(false);};
 if(old){const del=document.createElement('button');del.className='secondary-btn';del.textContent='刪除補登';del.onclick=()=>{if(confirm('確定刪除這筆社群牌組？'))void write(true);};b.append(del);}
}

async function renderArchive(root,tid){return renderCells(root,'tid:'+tid,c=>archivedRows(tid,c));}
async function renderEvent(root,eventId){return renderCells(root,'event:'+eventId,c=>eventRows(eventId,c));}
async function renderCells(root,key,load){
 const user=ensureUser(),c=client();if(!user||!c||!root)return;
 const cells=[...root.querySelectorAll('[data-official-player]')];if(!cells.length)return;
 const job={};jobs.set(root,job);
 const valid=()=>uid()===user&&jobs.get(root)===job&&root.isConnected&&cells[0].isConnected;
 cells.forEach(cell=>{cell.textContent='…';});
 try{
  const result=await fetchCached(eventCache,user+':'+key,()=>load(c));
  if(!valid())return;
  const tid=key.startsWith('tid:')?key.slice(4):'';
  const manual=tid?await c.from(manualTable).select(manualFields).eq('tid',tid):{};
  if(!valid())return;
  const extras=new Map((manual.data||[]).map(r=>[r.player_id,r]));
  if(tid){const th=root.querySelector?.('thead th:nth-child(4)');if(th)th.textContent='完整牌組';}
  const byId=new Map(result.rows.map(r=>[r.player_id,r]));
  for(const cell of cells){
   const r=byId.get(cell.dataset.officialPlayer);
   cell.replaceChildren();
   const id=cell.dataset.officialPlayer,extra=extras.get(id);
   if(r)cell.append(deckButton(r,()=>openDeck(r,c,user,admin())));
   else if(extra)cell.append(deckButton({...extra,deck_name:'社群 · '+extra.deck_name,captured_at:true},()=>manualView(c,extra)));
   else {cell.textContent='—';cell.title=result.mapped?'目前無已發現的官方牌組':'此封存賽事尚未確認官方活動對應';}
   if(tid&&admin()&&validId(id)&&(!r||extra)){
    const edit=document.createElement('button');edit.type='button';edit.className='secondary-btn';
    edit.style.cssText='padding:6px;font-size:13px;margin-top:5px;white-space:normal';
    edit.textContent=manual.error?'補登讀取失敗':extra?(r?(r.code===extra.code?'官方已收錄':'核對補登'):'管理補登'):'＋補登';
    edit.disabled=!!manual.error;
    const player=cell.closest('tr')?.cells[1]?.querySelector('strong')?.textContent||'';
    edit.onclick=()=>manualEdit(c,root,tid,id,extra,player);cell.append(edit);
   }
  }
 }catch(e){if(valid())cells.forEach(cell=>{cell.textContent='讀取失敗';cell.title=String(e.message||e);});}
}
async function showHistory(host,id,tid,title){
 const user=ensureUser(),c=client();id=String(id||'').toLowerCase();
 if(!user||!c||!host||!validId(id)||!tid)return;
 host.querySelector('.official-deck-history')?.remove();
 const panel=document.createElement('section');panel.className='official-deck-history';panel.innerHTML='<strong>歷史官方牌組</strong><small>正在查詢…</small>';host.append(panel);
 const valid=()=>uid()===user&&host.isConnected&&panel.isConnected;
 try{
  const data=await fetchCached(historyCache,user+':'+tid+':'+id+':'+title,()=>latestRow(tid,title,id,c));
  if(!valid())return;
  const r=data.row;
  if(!r){panel.innerHTML='<strong>歷史官方牌組</strong><small>'+ (data.unknownDate?'賽事日期待確認':'尚無歷史牌組紀錄')+'</small>';return;}
  if(r.tid){
   panel.innerHTML='<strong>歷史牌組 · 社群補登</strong><b>'+esc(r.deck_name)+'</b><small>'+esc(r.event_date)+' · '+esc(r.source)+'</small>';
   const btn=deckButton({...r,captured_at:true},()=>manualView(c,r));btn.querySelector('strong').remove();panel.append(btn);
   const src=await manualPicture(c,r);if(!valid())return;
   const pic=document.createElement('img');pic.alt='社群卡表';pic.referrerPolicy='no-referrer';pic.onerror=()=>void recipeGrid(c,r.code,pic,valid);btn.prepend(pic);pic.src=src;return;
  }
  panel.innerHTML='<strong>歷史官方牌組</strong><b>'+esc(name(r))+'</b><small>'+esc(dateLabel(r))+'</small>';
  const button=deckButton(r,()=>openDeck(r,c,user,admin()));button.querySelector('strong')?.remove();panel.append(button);
  if(r.preview_path){
   try{const url=await imageUrl(r,c,user);if(!valid()||!url)return;
    const img=document.createElement('img');img.src=url;img.alt='官方完整牌組縮圖';img.loading='lazy';img.decoding='async';button.prepend(img);
    button.querySelector('small').textContent='點擊圖片查看完整牌組 ›';
   }catch(e){if(valid())button.querySelector('small').textContent='圖片讀取失敗，點擊查看牌表 ›';}
  }
 }catch(e){if(valid())panel.innerHTML='<strong>歷史官方牌組</strong><small>暫時無法讀取</small>';}
}
// Metadata only: no thumbnail or full deck requests until the in-page dialog opens.
async function renderHistoryLinks(root,tid,title){
 const user=ensureUser(),c=client();
 if(!user||!c||!root||!/^\d+$/.test(String(tid||'')))return;
 const nodes=[...(root.querySelectorAll?.('[data-top8-history-player]')||[])];
 const groups=new Map();
 for(const node of nodes){const id=node.dataset.top8HistoryPlayer;if(!validId(id))continue;
  if(!groups.has(id))groups.set(id,[]);groups.get(id).push(node);}
 await Promise.all([...groups].map(async ([id,hosts])=>{
  try{
   const {row:r}=await fetchCached(historyCache,user+':'+tid+':'+id+':'+title,()=>latestRow(tid,title,id,c));
   if(uid()!==user)return;
   for(const host of hosts){
    if(!host.isConnected||!root.contains(host))continue;
    host.replaceChildren();host.hidden=true;
    if(!r||!/^\d{4}-\d{2}-\d{2}$/.test(String(r.event_date||'')))continue;
    const button=document.createElement('button');button.type='button';button.className='history-bracket-deck-link';
    button.setAttribute('aria-haspopup','dialog');
    button.textContent=String(r.event_date).slice(5).replace('-','/')+' '+(r.tid?'社群補登牌組':'歷史官方牌組');
    button.title='賽事日期：'+r.event_date+'；並非本場已確認牌組';
    button.onclick=()=>{
     if(uid()!==user||!host.isConnected||!root.contains(host))return;
     if(r.tid)manualView(c,r);else void openDeck(r,c,user,false);
    };
    host.append(button);host.hidden=false;
   }
  }catch(e){console.warn('TOP8 歷史牌組查詢失敗',e);}
 }));
}
async function openTop8DeckPage(){
 const status=document.getElementById('top8DeckStatus');if(!status)return;
 const user=ensureUser(),c=client();if(!user||!c)return;
 const params=new URLSearchParams(location.hash.slice(1)),tid=params.get('tid')||'',id=params.get('id')||'',title=params.get('title')||'';
 if(!/^\d{1,16}$/.test(tid)||!validId(id)||title.length>500){status.textContent='牌組連結不完整。';return;}
 status.textContent='正在確認歷史牌組…';
 try{
  const data=await fetchCached(historyCache,user+':'+tid+':'+id+':'+title,()=>latestRow(tid,title,id,c));
  if(uid()!==user)return;
  const r=data.row;
  if(!r){status.textContent=data.unknownDate?'賽事日期待確認，無法安全判斷歷史牌組。':'沒有可查看的歷史牌組紀錄。';return;}
  status.textContent=r.event_date+' '+(r.tid?'社群補登牌組':'歷史官方牌組')+' · '+id+'（非本場已確認牌組）';
  const reopen=document.getElementById('top8DeckReopen');if(reopen)reopen.hidden=false;
  if(r.tid)manualView(c,r);else await openDeck(r,c,user,false);
 }catch(e){if(uid()===user)status.textContent='牌組讀取失敗，請重新整理後再試。';}
}
function newDialog(title){
 closeDialog();ensureCss();const d=document.createElement('dialog');dialog=d;d.className='official-deck-dialog';
 d.innerHTML='<header><h3>'+esc(title)+'</h3><button type="button" class="secondary-btn" data-close aria-label="關閉">✕</button></header><div class="official-deck-dialog-body"></div>';
 document.body.append(d);d.querySelector('[data-close]').onclick=closeDialog;d.addEventListener('cancel',e=>{e.preventDefault();closeDialog();});d.showModal();return d;
}
async function openDeck(row,c,user,canEdit){
 if(!uid()||uid()!==user||!validCode(row.code))return;
 const d=newDialog('官方牌組'),body=d.querySelector('.official-deck-dialog-body');
 const valid=()=>dialog===d&&uid()===user;
 body.innerHTML='<p><b>'+esc(name(row))+'</b> · '+esc(dateLabel(row))+'</p><p>'+esc(row.player_id)+'</p><p data-msg role="status">正在讀取伺服器封存牌表…</p><div data-picture></div><div data-cards></div><p><a href="https://asia.pokemon-card.com/tw/deck-build/recipe/'+esc(row.code)+'/" target="_blank" rel="noopener noreferrer">前往官方原始牌組</a></p><div data-admin></div>';
 const msg=body.querySelector('[data-msg]');
 try{
  const recipe=check(await c.from('official_deck_recipes').select('cards,image_path,preview_path,captured_at').eq('code',row.code).maybeSingle());
  if(!valid())return;
  const cards=Array.isArray(recipe?.cards)?recipe.cards:[];
  msg.textContent=cards.length?'牌組明細已保存，完整圖片由官網提供。':'尚未完成伺服器封存，官方連結可能仍可開啟。';
  if(cards.length){
   const list=document.createElement('details');list.className='official-deck-cardlist';list.innerHTML='<summary>卡牌明細（'+cards.reduce((s,x)=>s+Number(x.count||0),0)+' 張）</summary><table><thead><tr><th>卡牌</th><th>編號</th><th>張數</th></tr></thead><tbody>'+cards.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+esc([x.expansion,x.number].filter(Boolean).join(' '))+'</td><td>'+esc(x.count)+'</td></tr>').join('')+'</tbody></table>';body.querySelector('[data-cards]').append(list);
  }
  const picture=body.querySelector('[data-picture]');picture.className='official-deck-picture';
  const img=document.createElement('img');img.alt='官方完整牌表';img.decoding='async';img.referrerPolicy='no-referrer';
  const frame=document.createElement('div');frame.className='official-deck-frame';
  img.onclick=()=>picture.classList.toggle('zoomed');frame.append(img);picture.append(frame);
  img.onload=()=>{if(valid()){applyCrop(frame,img,null);void fitDeckImage(img,frame,{...row,preview_path:recipe?.preview_path},c,user,valid);}};
  const zoom=document.createElement('button');zoom.type='button';zoom.className='secondary-btn';zoom.textContent='放大／縮小';zoom.onclick=()=>picture.classList.toggle('zoomed');picture.after(zoom);
  img.onerror=async()=>{
   img.onerror=null;
   if(!valid())return;
   try{
    const url=await imageUrl({...row,preview_path:recipe?.preview_path},c,user);
    if(!valid())return;
    if(url){img.onerror=()=>{if(valid()){frame.remove();zoom.remove();msg.textContent='圖片無法載入，仍可查看保存的卡牌明細。';body.querySelector('[data-cards] details')?.setAttribute('open','');}};img.src=url;img.alt='官方牌組 JPG 預覽圖';msg.textContent='官網原圖暫時無法讀取，顯示本站預覽圖。';return;}
   }catch(e){}
   if(valid()){frame.remove();zoom.remove();msg.textContent='官網圖片已失效或暫時無法讀取，仍可查看保存的卡牌明細。';body.querySelector('[data-cards] details')?.setAttribute('open','');}
  };
  img.src='https://asia.pokemon-card.com/tw/deck-img/'+row.code+'.png';
  if(canEdit&&admin()&&valid()){
   const catalog=check(await c.from('pairing_deck_catalog').select('id,name').eq('user_id',user).order('sort_order'))||[];
   if(!valid())return;
   const el=body.querySelector('[data-admin]');el.innerHTML='<hr><label>手動修正官方牌組分類<select class="search-input"><option value="">使用自動辨識</option>'+catalog.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join('')+'</select></label><button class="primary-btn" type="button">儲存分類</button><small role="status"></small>';
   const sel=el.querySelector('select'),save=el.querySelector('button'),status=el.querySelector('small');sel.value=String(row.override_catalog_id||'');
   save.onclick=async()=>{if(!valid()||!admin())return;save.disabled=true;
    try{
     const updated=check(await c.from('official_deck_entries').update({override_catalog_id:sel.value||null}).eq('event_id',row.event_id).eq('player_id',row.player_id).select('event_id'));
     if(!updated?.length)throw Error('沒有修改權限或紀錄已不存在');
     eventCache.clear();historyCache.clear();
     if(valid()){status.textContent='已儲存，重新查詢後套用。';body.querySelector('p b').textContent=sel.value?sel.selectedOptions[0].textContent:'使用自動辨識';}
     document.dispatchEvent(new CustomEvent('official-deck:changed'));
    }catch(e){if(valid())status.textContent=String(e.message||e);}finally{save.disabled=false;}
   };
  }
 }catch(e){if(valid())msg.textContent='牌表讀取失敗：'+String(e.message||e);}
}
async function openRules(c,item){
 if(!c||!item?.id)return;
 const d=newDialog('官方牌組辨識規則'),body=d.querySelector('.official-deck-dialog-body');
 const active=()=>dialog===d;
 body.innerHTML='<p><b>'+esc(item.name)+'</b></p><p>每行輸入官方完整卡牌名稱=最低張數。全部條件必須符合，平常使用自動判斷即可。</p><label>辨識條件<textarea rows="6" class="search-input" placeholder="多龍巴魯托ex=2&#10;黑夜魔靈=1"></textarea></label><fieldset class="official-deck-priority"><legend>辨識優先順序</legend><label><input type="radio" name="official-deck-priority" value="auto" checked><span>自動判斷（預設）<small>符合多個規則時，優先選擇不同卡名條件較多的牌組。</small></span></label><label><input type="radio" name="official-deck-priority" value="high"><span>優先辨識<small>符合此規則時，優先於一般自動辨識規則。</small></span></label><label><input type="radio" name="official-deck-priority" value="low"><span>最後辨識<small>沒有符合優先辨識或自動判斷的規則時才採用。</small></span></label></fieldset><p class="official-deck-priority-note">同一優先順序、相同條件數的不同牌組同時符合時，顯示「尚未辨識」，避免誤判。單一核心也可以使用自動判斷。</p><div class="official-deck-rule-actions"><button class="secondary-btn" type="button" data-delete>刪除規則</button><button class="primary-btn" type="button" data-save>儲存規則</button></div><p data-status role="status">讀取中…</p>';
 const textarea=body.querySelector('textarea'),priorities=[...body.querySelectorAll('input[name="official-deck-priority"]')],save=body.querySelector('[data-save]'),del=body.querySelector('[data-delete]'),status=body.querySelector('[data-status]');
 save.disabled=del.disabled=true;
 try{
  const rule=check(await c.from('official_deck_rules').select('required,priority_mode').eq('catalog_id',item.id).maybeSingle());
  if(!active())return;
  textarea.value=Object.entries(rule?.required||{}).map(([key,n])=>key+'='+n).join('\n');priorities.forEach(input=>{input.checked=input.value===(rule?.priority_mode||'auto');});
  status.textContent=rule?'已有辨識規則':'尚未設定辨識規則';save.disabled=false;del.disabled=!rule;
  save.onclick=async()=>{
   if(!active())return;
   const required=Object.create(null),lines=textarea.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
   if(!lines.length||lines.length>20){status.textContent='請輸入 1 至 20 個條件。';return;}
   for(const line of lines){const m=line.match(/^(.{1,120})=([1-9][0-9]?)$/);if(!m||Number(m[2])>60||Object.prototype.hasOwnProperty.call(required,m[1].trim())){status.textContent='格式錯誤或重複卡名：'+line;return;}required[m[1].trim()]=Number(m[2]);}
   const mode=priorities.find(input=>input.checked)?.value||'auto';if(!['auto','high','low'].includes(mode)){status.textContent='請選擇辨識優先順序。';return;}
   save.disabled=del.disabled=true;
   try{check(await c.from('official_deck_rules').upsert({catalog_id:item.id,required,priority_mode:mode},{onConflict:'catalog_id'}));eventCache.clear();historyCache.clear();if(active()){status.textContent='已儲存，既有官方牌組會依新規則辨識。';del.disabled=false;}document.dispatchEvent(new CustomEvent('official-deck:changed'));}
   catch(e){if(active())status.textContent=String(e.message||e);}finally{save.disabled=false;}
  };
  del.onclick=async()=>{if(!active()||!confirm('刪除這個牌組的自動辨識規則？官方原始牌表與手動分類不會被刪除。'))return;
   save.disabled=del.disabled=true;try{check(await c.from('official_deck_rules').delete().eq('catalog_id',item.id));textarea.value='';priorities.forEach(input=>{input.checked=input.value==='auto';});status.textContent='已刪除辨識規則';eventCache.clear();historyCache.clear();document.dispatchEvent(new CustomEvent('official-deck:changed'));}catch(e){status.textContent=String(e.message||e);del.disabled=false;}finally{save.disabled=false;}
  };
 }catch(e){if(active())status.textContent='讀取失敗：'+String(e.message||e);}
}
ensureCss();
document.addEventListener('pairing:auth-ready',e=>{if(!e.detail?.allowed)reset();else ensureUser();});
document.addEventListener('pairing:role-changed',e=>{if(e.detail?.role==='none')reset();});
document.addEventListener('pairing:match-rendered',e=>{
 const d=e.detail,data=d?.data,host=document.querySelector('#pairingResult');
 if(host)void showHistory(host,d?.opponentId,data?.tid,data?.title);
});
document.addEventListener('pairing:multi-official-decks',e=>{
 const batch=e.detail?.batch,root=document.getElementById('pairingMultiResults');
 if(!root)return;
 root.querySelectorAll('[data-pairing-badge-role="opponent"]').forEach(el=>{const host=el.closest('.pairing-multi-card');if(host)void showHistory(host,el.dataset.pairingBadgeId,batch?.tid||batch?.results?.[0]?.tid,batch?.title||batch?.results?.[0]?.title);});
});
document.addEventListener('official-deck:changed',()=>{const root=document.getElementById('matchArchiveRows'),tid=document.getElementById('matchArchiveEvent')?.value;if(root&&tid)void renderArchive(root,tid);const modal=document.getElementById('tournamentModal'),eventId=modal?.dataset?.eventId;if(eventId&&modal.classList.contains('open'))void renderEvent(document.getElementById('tournamentModalBody'),eventId);});
document.addEventListener('pairing:auth-ready',e=>{
 if(e.detail?.allowed&&document.getElementById('top8DeckStatus'))void openTop8DeckPage();
});
document.addEventListener('DOMContentLoaded',()=>{
 const reopen=document.getElementById('top8DeckReopen');
 if(reopen)reopen.addEventListener('click',()=>void openTop8DeckPage());
},{once:true});
window.PTCGOfficialDecks={renderArchive,renderEvent,showHistory,renderHistoryLinks,openRules,parseDate,clear:reset,close:closeDialog};
})();
