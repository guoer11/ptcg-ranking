// Taipei maintenance window is a minimum hold, not a promised recovery time.
const HOLD_START = Date.parse("2026-12-27T23:00:00+08:00");
const EARLIEST_RESUME = Date.parse("2027-01-04T00:00:00+08:00");
export function maintenanceHold(now=Date.now()) {
 return now>=HOLD_START && now<EARLIEST_RESUME;
}
export function verifiedEventRows<T>(html:string, parse:(html:string)=>T[]):T[] {
 const heading=html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||"";
 const text=html.replace(/<[^>]*>/g," ").replace(/&nbsp;|\s+/g," ");
 const title=heading.replace(/<[^>]*>/g," ");
 if(!/Ball\s+League|聯盟賽/i.test(title)||
    !/20\d{2}年\s*\d{1,2}月\s*\d{1,2}日/.test(text)||
    !/會場/.test(text)||!/活動結果/.test(text)||
    !/(?:tableRow|<tr\b)/i.test(html)||!/\btw\d{1,16}\b/i.test(text))
   throw Error("official event results structure not verified");
 return parse(html);
}
// A verified event with no parsed deck still needs another check: absence
// of a recipe is not proof that the source has finished publishing.
export function discoveryPatch(linkCount:number, stamp:string, next:string) {
 return linkCount>0
  ? {checked_at:stamp,next_check_at:next,result_check_pending:false}
  : {next_check_at:next};
}

// Keep the previous limit of two requests per poll; reserve one slot for
// ordinary recent-event rechecks when both queues have work.
export function selectDiscoveryBatch<T extends {event_id:string}>(pending:T[],regular:T[],firstOnly=false):T[] {
 const order=firstOnly?pending:[pending[0],regular[0],...pending.slice(1),...regular.slice(1)];
 const seen=new Set<string>(),out:T[]=[];
 for(const row of order){
  if(!row||seen.has(row.event_id))continue;
  seen.add(row.event_id);out.push(row);
  if(out.length===2)break;
 }
 return out;
}
