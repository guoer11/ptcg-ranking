import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createRemoteJWKSet,jwtVerify} from "npm:jose@5.9.6";
import {createClient} from "npm:@supabase/supabase-js@2.117.2";
import {ORIGIN,validEvent,validCode,parseEvent,parseRecipe} from "./source.ts";
import {maintenanceHold,verifiedEventRows,discoveryPatch,selectDiscoveryBatch} from "./source-health.ts";
import {DECK_LEAGUES,eligibleLeague,AUTO_COMPLETE_AT,nextDeckCheck} from "./recheck-policy.ts";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const bucket=db.storage.from("official-deck-images");
const now=()=>new Date().toISOString();
const later=(minutes:number)=>new Date(Date.now()+minutes*60000).toISOString();
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function check(r:any){if(r.error)throw Error(r.error.message||String(r.error));return r.data;}
async function get(url:string){const r=await fetch(url,{redirect:"error",headers:{"User-Agent":"Mozilla/5.0 PTCG official public deck archive","Accept-Language":"zh-TW"},signal:AbortSignal.timeout(16000)});if(!r.ok)throw Error("source HTTP "+r.status);return r;}
async function git(file:string,revision="main"){return await (await get("https://raw.githubusercontent.com/guoer11/ptcg-ranking/"+revision+"/data/"+file)).json();}
const githubKeys=createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));
async function githubAuthorized(req:Request){try{const token=req.headers.get("x-github-oidc")||"";if(!token||token.length>12000)return false;const {payload:p}=await jwtVerify(token,githubKeys,{issuer:"https://token.actions.githubusercontent.com",audience:"ptcg-official-deck-sync",algorithms:["RS256"]});return p.repository_id==="1360869476"&&p.repository==="guoer11/ptcg-ranking"&&p.ref==="refs/heads/main"&&p.workflow_ref==="guoer11/ptcg-ranking/.github/workflows/update-tournaments.yml@refs/heads/main"&&["push","schedule","workflow_dispatch"].includes(String(p.event_name));}catch{return false;}}
async function sync(revision="main"){
 const [t,m]=await Promise.all([git("tournaments.json",revision),git("preliminary_sources.json",revision)]);
 const events=(t.events||[]).filter((e:any)=>validEvent(String(e.event_id))&&/^\d{4}-\d{2}-\d{2}$/.test(e.date||"")&&e.date<=today()&&eligibleLeague(e.league));
 const known=new Set(events.map((e:any)=>String(e.event_id)));
 // Existing official event identity is preserved; no unverified date/title matching.
 for(let i=0;i<events.length;i+=100)check(await db.from("official_deck_events").upsert(events.slice(i,i+100).map((e:any)=>({event_id:String(e.event_id),event_date:e.date,title:String(e.title||"").slice(0,200),league:e.league,division:String(e.group||"")})),{onConflict:"event_id",ignoreDuplicates:true}));
 const firstIds=events.filter((e:any)=>Array.isArray(e.results)&&e.results.length>0).map((e:any)=>String(e.event_id));
 let firstResults=0;
 for(let i=0;i<firstIds.length;i+=100){const newly=check(await db.from("official_deck_events").update({first_results_at:now(),result_check_pending:true,next_check_at:now()}).in("event_id",firstIds.slice(i,i+100)).is("first_results_at",null).select("event_id"));firstResults+=newly.length;}
 const map=(m.sources||[]).filter((s:any)=>validEvent(String(s.tid))&&known.has(String(s.event_id)));
 for(let i=0;i<map.length;i+=100)check(await db.from("official_deck_event_map").upsert(map.slice(i,i+100).map((s:any)=>({tid:String(s.tid),event_id:String(s.event_id)})),{onConflict:"tid",ignoreDuplicates:true}));
 // Additional archives: verify exact date, league, division and player-ID overlap.
 const registered=check(await db.from("official_deck_event_map").select("tid"));
 const mapped=new Set(registered.map((r:any)=>r.tid));
 const archives=check(await db.from("ptcg_match_archives").select("tid,title").not("final_seen_at","is",null).limit(200));
 let autoMapped=0;
 for(const archive of archives){
  if(mapped.has(archive.tid))continue;
  const title=String(archive.title||""),d=title.match(/\b(20\d{2})[/-](\d{1,2})[/-](\d{1,2})/);
  const league=/\bUBL\b|高級球/i.test(title)?"Ultra":/\bMBL\b|大師球/i.test(title)?"Master":/\bPBL\b|紀念球/i.test(title)?"Premier":/\bGBL\b|超級球/i.test(title)?"Great":"";
  const division=/孩童組|Junior/i.test(title)?"Junior":/少年組|Senior/i.test(title)?"Senior":/大師組|Masters?/i.test(title)?"Master":/全年齡組|Open/i.test(title)?"Open":"";
  if(!d||!league||!division)continue;
  const date=d[1]+"-"+d[2].padStart(2,"0")+"-"+d[3].padStart(2,"0");
  const candidates=events.filter((e:any)=>e.date===date&&e.league===league&&e.group===division);
  if(!candidates.length)continue;
  const final=check(await db.from("ptcg_match_archive_finals").select("standings").eq("tid",archive.tid).maybeSingle());
  const ids=new Set((final?.standings||[]).map((x:any)=>String(x.id||"").toLowerCase()).filter((id:string)=>/^tw\d+$/.test(id)));
  const matches=candidates.map((e:any)=>{
   const official=[...new Set<string>((e.results||[]).map((x:any)=>String(x.player_id||"").toLowerCase()).filter((id:string)=>/^tw\d+$/.test(id)))];
   const overlap=official.filter(id=>ids.has(id)).length;
   return {event_id:String(e.event_id),count:official.length,overlap};
  }).filter((x:any)=>x.overlap>=8&&x.overlap>=0.9*x.count);
  if(matches.length!==1)continue;
  check(await db.from("official_deck_event_map").upsert({tid:archive.tid,event_id:matches[0].event_id},{onConflict:"tid",ignoreDuplicates:true}));
  autoMapped++;
 }
 return {events:events.length,mappings:map.length,autoMapped,firstResults};
}
async function discover(event:any){
 if(!eligibleLeague(event.league)||!event.first_results_at)return {event:event.event_id,skipped:true};
 const terminal=Date.parse(event.next_check_at)===Date.parse(AUTO_COMPLETE_AT);
 const claim=check(await db.from("official_deck_events").update({next_check_at:later(20)}).eq("event_id",event.event_id).eq("next_check_at",event.next_check_at).select("event_id,next_check_at"));
 if(!claim.length)return {event:event.event_id,skipped:true};
 try{
  const html=await (await get(ORIGIN+"/tw/event-search/"+event.event_id+"/")).text();
  const rows=verifiedEventRows(html,parseEvent);
  // Read only the player keys found on this page, in bounded batches.
  // Preserve prior entries (including a changed code for a known player).
  const existing=new Map<string,string>();
  for(let i=0;i<rows.length;i+=100){
   const stored=check(await db.from("official_deck_entries").select("player_id,code").eq("event_id",event.event_id).in("player_id",rows.slice(i,i+100).map(r=>r.player_id)));
   for(const row of stored)existing.set(row.player_id,row.code);
  }
  const additions=rows.filter(r=>!existing.has(r.player_id));
  const conflicts=rows.filter(r=>existing.has(r.player_id)&&existing.get(r.player_id)!==r.code).length;
  const codes=[...new Set(additions.map(r=>r.code))];
  if(codes.length)check(await db.from("official_deck_recipes").upsert(codes.map(code=>({code})),{onConflict:"code",ignoreDuplicates:true}));
  if(additions.length)check(await db.from("official_deck_entries").upsert(additions.map(r=>({...r,event_id:event.event_id})),{onConflict:"event_id,player_id",ignoreDuplicates:true}));
  // Even after the first deck is found, a verified result page may publish
  // more later. Zero links never clear pending or last successful deck check.
  const stamp=Date.now();
  check(await db.from("official_deck_events").update(discoveryPatch(rows.length,new Date(stamp).toISOString(),nextDeckCheck(event.first_results_at,stamp))).eq("event_id",event.event_id).eq("next_check_at",claim[0].next_check_at));
  return {event:event.event_id,links:rows.length,added:additions.length,conflicts,source_verified:true};
 }catch(e){
  // A manual recheck of a closed event must not silently reopen automatic polling.
  if(terminal)check(await db.from("official_deck_events").update({next_check_at:AUTO_COMPLETE_AT}).eq("event_id",event.event_id).eq("next_check_at",claim[0].next_check_at));
  console.warn("official deck discovery",event.event_id,String(e));return {event:event.event_id,error:String(e)};
 }
}
async function capture(row:any){
 if(!validCode(row.code))return {error:"invalid code"};
 const attempts=row.attempts+1;
 const claim=check(await db.from("official_deck_recipes").update({next_attempt_at:later(Math.min(1440,15*2**Math.min(attempts-1,6))),attempts}).eq("code",row.code).eq("next_attempt_at",row.next_attempt_at).is("captured_at",null).select("code"));
 if(!claim.length)return {skipped:true};
 try{
  const cards=Array.isArray(row.cards)?row.cards:parseRecipe(await (await get(ORIGIN+"/tw/deck-build/recipe/"+row.code+"/")).text());
  if(cards.reduce((sum,c)=>sum+c.count,0)!==60)throw Error("not 60 cards");
  check(await db.from("official_deck_recipes").update({cards,captured_at:now()}).eq("code",row.code).is("captured_at",null));
  return {saved:true,code:row.code,cards:60};
 }catch(e){console.warn("official deck capture",row.code,String(e));return {code:row.code,error:String(e)};}
}
function officialImage(code:string){return ORIGIN+"/tw/deck-img/"+code+".png";}
async function cleanupSourceHealthy(limit=3){
 // A previous successful check alone may have found zero recipes. Probe only
 // events with actual stored source links, newest verified checks first.
 const candidates=check(await db.from("official_deck_events").select("event_id,official_deck_entries!inner(event_id)").in("league",[...DECK_LEAGUES]).not("checked_at","is",null).order("checked_at",{ascending:false}).order("event_id").limit(limit));
 for(const event of candidates){
  if(!validEvent(String(event.event_id)))continue;
  try{
   const html=await (await get(ORIGIN+"/tw/event-search/"+event.event_id+"/")).text();
   if(verifiedEventRows(html,parseEvent).length)return true;
  }catch(e){console.warn("official cleanup health check",String(e));}
 }
 return false;
}
async function cleanup(){
 if(!await cleanupSourceHealthy())return [{skipped:true,reason:"official source not verified"}];
 const jobs=check(await db.rpc("official_deck_image_jobs",{p_mode:"cleanup",p_limit:40}))||[];
 const allowed=await eligibleCodes(jobs.map((r:any)=>r.code));
 const rows=jobs.filter((r:any)=>allowed.has(r.code));
 const results=[];
 for(let i=0;i<rows.length;i+=5){
  results.push(...await Promise.all(rows.slice(i,i+5).map(async (row:any)=>{
   if(!validCode(row.code))return {skipped:true};
   try{
    const paths:string[]=[];
    // Recent recipes must retain a JPG and have a working official original before PNG deletion.
    if(row.image_path===row.code+".png"){
     if(!row.active)paths.push(row.image_path);
     else if(row.preview_path===row.code+".jpg"){
      const jpg=await bucket.download(row.preview_path);
      if(jpg.error||!jpg.data||!jpg.data.size)throw Error("preview missing");
      const r=await fetch(officialImage(row.code),{method:"HEAD",redirect:"error",signal:AbortSignal.timeout(8000)});
      if(r.ok&&(r.headers.get("content-type")||"").toLowerCase().startsWith("image/png"))paths.push(row.image_path);
      else throw Error("official original not verified");
     }
    }
    if(!row.active&&row.preview_path===row.code+".jpg")paths.push(row.preview_path);
    if(!paths.length)return {code:row.code,skipped:true};
    check(await bucket.remove(paths));
    const patch:Record<string,null>={};
    if(paths.includes(row.image_path))patch.image_path=null;
    if(paths.includes(row.preview_path))patch.preview_path=null;
    let q=db.from("official_deck_recipes").update(patch).eq("code",row.code);
    if(patch.image_path===null)q=q.eq("image_path",row.image_path);
    if(patch.preview_path===null)q=q.eq("preview_path",row.preview_path);
    check(await q);
    return {code:row.code,removed:paths};
   }catch(e){console.warn("official image cleanup",row.code,String(e));return {code:row.code,error:String(e)};}
  })));
 }
 return results;
}
async function discoverDue(eventId="",firstOnly=false){
 const due=()=>{
  const clock=Date.now(),stamp=new Date(clock).toISOString();
  let q=db.from("official_deck_events").select("event_id,event_date,league,first_results_at,next_check_at,result_check_pending").in("league",[...DECK_LEAGUES]).not("first_results_at","is",null).lte("first_results_at",stamp).lte("event_date",today());
  // Due timestamps survive an outage or missed cron. Only a verified final
  // check closes the schedule, so an overdue event gets one terminal catch-up.
  if(eventId&&!firstOnly)q=q.or("next_check_at.lte."+stamp+",next_check_at.eq."+AUTO_COMPLETE_AT);
  else q=q.lte("next_check_at",stamp);
  return q;
 };
 const load=(pending:boolean)=>due().eq("result_check_pending",pending).order("next_check_at").order("event_date",{ascending:false}).order("event_id").limit(2);
 let events:any[];
 if(eventId){
  let q=due().eq("event_id",eventId);
  if(firstOnly)q=q.eq("result_check_pending",true);
  events=check(await q.limit(1));
 }else if(firstOnly){
  events=selectDiscoveryBatch<any>(check(await load(true)),[],true);
 }else{
  const [pending,regular]=await Promise.all([load(true),load(false)]);
  events=selectDiscoveryBatch<any>(check(pending),check(regular));
 }
 const lag=(e:any)=>Math.max(0,Math.floor((Date.now()-Date.parse(e.next_check_at))/60000))||0;
 if(events.length)console.log("official deck discovery queue",JSON.stringify({selected:events.length,pending:events.filter(e=>e.result_check_pending).length,regular:events.filter(e=>!e.result_check_pending).length,max_due_minutes:Math.max(...events.map(lag))}));
 const discovery=[];
 for(const event of events)discovery.push(await discover(event));
 return discovery;
}
async function eligibleCodes(codes:string[]){
 const allowed=new Set<string>();
 const unique=[...new Set(codes.filter(validCode))];
 for(let i=0;i<unique.length;i+=100){
  const links=check(await db.from("official_deck_entries").select("code,official_deck_events!inner(league)").in("code",unique.slice(i,i+100)).in("official_deck_events.league",[...DECK_LEAGUES]));
  for(const row of links)allowed.add(row.code);
 }
 return allowed;
}
async function poll(eventId:string,recipeCode:string,firstOnly=false){
 const discovery=await discoverDue(eventId,firstOnly);
 const batchSize=firstOnly?3:8;
 const newEvents=discovery.filter((x:any)=>x.added>0).map((x:any)=>x.event);
 if(firstOnly&&!newEvents.length)return {discovery,captures:[]};
 // Require at least one qualifying linked event BEFORE the limit, including
 // explicit-code requests and the old general backlog.
 const due=()=>db.from("official_deck_recipes").select("code,attempts,next_attempt_at,cards,official_deck_entries!inner(official_deck_events!inner(league))").in("official_deck_entries.official_deck_events.league",[...DECK_LEAGUES]).is("captured_at",null).lte("next_attempt_at",now());
 let recipes:any[]=[];
 if(recipeCode)recipes=check(await due().eq("code",recipeCode).limit(1));
 else{
  if(newEvents.length){
   const linked=check(await db.from("official_deck_entries").select("code").in("event_id",newEvents).limit(500));
   const codes=[...new Set(linked.map((x:any)=>x.code))];
   if(codes.length)recipes=check(await due().in("code",codes).order("next_attempt_at").limit(batchSize));
  }
  if(!firstOnly&&recipes.length<batchSize){
  const mapped=check(await db.from("official_deck_event_map").select("event_id").limit(200));
  const eventIds=[...new Set(mapped.map((x:any)=>x.event_id))];
  if(eventIds.length){
   const linked=check(await db.from("official_deck_entries").select("code").in("event_id",eventIds).limit(200));
   const codes=[...new Set(linked.map((x:any)=>x.code))];
   if(codes.length){const more=check(await due().in("code",codes).order("next_attempt_at").limit(batchSize));const seen=new Set(recipes.map(x=>x.code));recipes.push(...more.filter((x:any)=>!seen.has(x.code)).slice(0,batchSize-recipes.length));}
  }
  if(recipes.length<batchSize){const more=check(await due().order("next_attempt_at").limit(16));const seen=new Set(recipes.map(x=>x.code));recipes.push(...more.filter((x:any)=>!seen.has(x.code)).slice(0,batchSize-recipes.length));}
  }
 }
 const captures=[];
 if(!recipes.length)return {discovery,captures};
 // Do not drain old recipes during an ongoing maintenance/outage. Reuse a
 // verified discovery in this batch; otherwise probe at most one known event.
 const healthy=discovery.some((x:any)=>x.source_verified===true)||
  (!discovery.some((x:any)=>x.error)&&await cleanupSourceHealthy(1));
 if(!healthy)return {discovery,captures,skipped:"official deck event source not verified"};
 // The first actual recipe must independently validate (60 cards). A failure
 // stops the batch; do not fan out across the rest of the old backlog.
 const first=await capture(recipes[0]);captures.push(first);
 if(first.saved!==true)return {discovery,captures,skipped:"recipe source not verified"};
 for(let i=1;i<recipes.length;i+=3){
  const batch=await Promise.all(recipes.slice(i,i+3).map(row=>capture(row)));
  captures.push(...batch);
  if(batch.some(r=>r.error))break;
 }
 return {discovery,captures};
}
Deno.serve(async req=>{
 if(req.method!=="POST")return json({ok:false},405);
 try{
  if(req.headers.has("x-github-oidc")){
   if(!await githubAuthorized(req))return json({ok:false,error:"unauthorized"},403);
   const body=await req.json();
   if(body.action!=="results-sync"||! /^[a-f0-9]{40}$/.test(String(body.revision||"")))return json({ok:false,error:"invalid request"},400);
   if(maintenanceHold())return json({ok:true,skipped:true,reason:"official maintenance"});
   const synced=await sync(body.revision);
   return json({ok:true,...synced,...await poll("","",true)});
  }
  const config=check(await db.rpc("get_ptcg_github_trigger_config_for_service"));
  const secret=String(config?.cron_secret||"");
  if(!secret||req.headers.get("x-ptcg-cron-secret")!==secret)return json({ok:false,error:"unauthorized"},403);
  const body=await req.json();
  if(!["sync","cleanup","poll"].includes(body.action))return json({ok:false,error:"invalid action"},400);
  if(maintenanceHold())return json({ok:true,skipped:true,reason:"official maintenance"});
  if(body.action==="sync"){const synced=await sync();return json({ok:true,...synced,...await poll("","",true)});}
  if(body.action==="cleanup")return json({ok:true,cleanup:await cleanup()});
  if(body.action!=="poll")return json({ok:false,error:"invalid action"},400);
  const eventId=String(body.event_id||""),code=String(body.code||"");
  if(eventId&&!validEvent(eventId)||code&&!validCode(code))return json({ok:false,error:"invalid identifier"},400);
  return json({ok:true,...await poll(eventId,code)});
 }catch(e){console.error("official deck archive",String(e));return json({ok:false,error:String(e)},500);}
});
