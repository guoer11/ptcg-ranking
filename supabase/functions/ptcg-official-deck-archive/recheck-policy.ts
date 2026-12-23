// Deck discovery is driven by the first locally observed result, not the event date.
export const DECK_LEAGUES=["Ultra","Premier","Master"] as const;
export const eligibleLeague=(league:unknown)=>DECK_LEAGUES.some(value=>value===league);
const DAY=86400000, TAIPEI=8*3600000;
export const RECHECK_DAYS=[3,7,...Array.from({length:11},(_,i)=>14+i*7),90,
 ...Array.from({length:6},(_,i)=>104+i*14),180];
const localDayStart=(ms:number)=>Math.floor((ms+TAIPEI)/DAY)*DAY-TAIPEI;
// Include the whole Taipei calendar day 180, so a five-minute cron can reach
// the last checkpoint even if it does not run at the exact first-results time.
export const automaticWindowStart=(stamp:number)=>new Date(localDayStart(stamp)-180*DAY).toISOString();
export function nextDeckCheck(firstResultsAt:string,stamp:number):string{
 const first=Date.parse(firstResultsAt);
 if(!Number.isFinite(first)||first>stamp)throw Error("invalid first_results_at");
 const day0=localDayStart(first),expiry=day0+181*DAY;
 for(const day of RECHECK_DAYS){
  const due=day0+day*DAY;
  if(due>stamp)return new Date(due).toISOString();
 }
 // After the final check, no automatic run is eligible; a deliberately
 // targeted, authorized recheck can still run after the normal claim cooldown.
 return new Date(Math.max(expiry,stamp+20*60000)).toISOString();
}
