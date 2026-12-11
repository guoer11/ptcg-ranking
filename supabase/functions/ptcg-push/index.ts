import {createRemoteJWKSet,jwtVerify} from "npm:jose@5.9.6";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendNotification } from "npm:web-push-neo@0.1.2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const SITE_ROOT = "/ptcg-ranking/";
const RANKING_URL = "https://raw.githubusercontent.com/guoer11/ptcg-ranking/main/data/ranking.json";
const TOURNAMENT_URL = "https://raw.githubusercontent.com/guoer11/ptcg-ranking/main/data/tournaments.json";
const LEAGUE_LABELS: Record<string, string> = { Great: "超級球", Ultra: "高級球", Premier: "紀念球", Master: "大師球" };
const GROUP_LABELS: Record<string, string> = { Junior: "孩童組", Senior: "少年組", Master: "大師組" };

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://guoer11.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

async function loadVapid() {
  const { data, error } = await service.rpc("get_push_vapid_config_for_service");
  if (error || !data?.public_key || !data?.private_key) throw new Error(error?.message || "VAPID config unavailable");
  return {
    subject: data.subject,
    publicKey: data.public_key,
    privateKey: data.private_key,
  };
}

function preferenceColumn(category: string) {
  if (category === "ranking") return "notify_ranking";
  if (category === "tournament:Great") return "notify_great";
  if (category === "tournament:Ultra") return "notify_ultra";
  if (category === "tournament:Premier") return "notify_premier";
  if (category === "tournament:Master") return "notify_master";
  if (category === "results") return "notify_results";
  return null;
}

async function sendRows(rows: any[], payload: Record<string, unknown>) {
  if (!rows.length) return { sent: 0, removed: 0, failures: [] as string[] };
  const vapid = await loadVapid();
  let sent = 0;
  let removed = 0;
  const failures: string[] = [];

  for (const row of rows) {
    try {
      await sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify(payload),
        { vapidDetails: vapid, TTL: 300 },
      );
      sent += 1;
    } catch (error: any) {
      const statusCode = Number(error?.statusCode || 0);
      if (statusCode === 404 || statusCode === 410) {
        await service.from("push_subscriptions").delete().eq("endpoint", row.endpoint);
        removed += 1;
      } else {
        const detail = String(error?.body || error?.message || error).slice(0, 180);
        failures.push(`${statusCode || "error"}:${detail}`);
      }
    }
  }
  return { sent, removed, failures };
}

async function broadcast(category: string, payload: Record<string, unknown>) {
  const pref = preferenceColumn(category);
  if (!pref) throw new Error(`invalid category: ${category}`);
  const { data: rows, error } = await service.from("push_subscriptions").select("endpoint,p256dh,auth").eq(pref, true);
  if (error) throw error;
  const result = await sendRows(rows || [], payload);
  return { category, subscribers: rows?.length || 0, ...result };
}

async function fetchJson(url: string) {
  const response = await fetch(`${url}?push=${Date.now()}`, { headers: { "cache-control": "no-cache" } });
  if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
  return await response.json();
}

async function getWatchState(kind: string) {
  const { data, error } = await service.from("push_watch_state").select("payload,checked_at").eq("kind", kind).maybeSingle();
  if (error) throw error;
  return data || null;
}

async function setWatchState(kind: string, payload: unknown) {
  const { error } = await service.from("push_watch_state").upsert({ kind, payload, checked_at: new Date().toISOString() }, { onConflict: "kind" });
  if (error) throw error;
}

function rankingGroups(payload: any) { return payload?.groups || {}; }
function rankingCount(payload: any) {
  const groups = rankingGroups(payload);
  return ["Junior", "Senior", "Master"].reduce((sum, key) => sum + (Array.isArray(groups[key]) ? groups[key].length : 0), 0);
}
function jsonEqual(a: unknown, b: unknown) { return JSON.stringify(a) === JSON.stringify(b); }
function rankingSignature(rows: any[]) {
  return (Array.isArray(rows) ? rows : []).map((item: any) => [
    String(item?.player_id || item?.name || "").toLowerCase(),
    item?.rank ?? null,
    item?.points ?? null,
  ]).sort((a: any[], b: any[]) => String(a[0]).localeCompare(String(b[0])));
}
function normalizeGroupedTitle(title: string) {
  return String(title || "")
    .replace(/\s*[（(](孩童組|少年組|大師組)[）)]\s*$/u, "")
    .replace(/\s+TCG\s+Category\s+(Junior|Senior|Master)\s+Division\s*$/i, "")
    .replace(/\s+/g, " ").trim();
}
function physicalEventKey(event: any) {
  if ((event?.group || "Open") === "Open") return `id:${event?.event_id}`;
  return [event?.league, event?.date, normalizeGroupedTitle(event?.title || "")].join("|");
}
function formatMD(dateValue: string) {
  const match = String(dateValue || "").match(/^\d{4}-(\d{2})-(\d{2})/);
  return match ? `${Number(match[1])}/${Number(match[2])}` : "日期未定";
}

async function pollRanking(dryRun = false) {
  const current = await fetchJson(RANKING_URL);
  const state = await getWatchState("ranking");
  if (!state) {
    if (!dryRun) await setWatchState("ranking", current);
    return { baseline: true, changed: [], notification: null };
  }
  const previous = state.payload || {};
  const currentGroups = rankingGroups(current);
  const previousGroups = rankingGroups(previous);
  const changed = ["Junior", "Senior", "Master"].filter(group =>
    !jsonEqual(
      rankingSignature(currentGroups[group] || []),
      rankingSignature(previousGroups[group] || [])
    )
  );
  let notification: any = null;
  if (!dryRun && changed.length && rankingCount(current) > 0) {
    const labels = changed.map(group => GROUP_LABELS[group] || group).join("、");
    const firstPublished = rankingCount(previous) === 0;
    notification = await broadcast("ranking", {
      title: firstPublished ? "2026-27 官方排行榜已公布" : "PTCG 官方排行榜已更新",
      body: firstPublished ? `${labels}已有正式排名資料，可以到網站查看。` : `${labels}排名／積分有新的變動。`,
      url: SITE_ROOT,
      tag: firstPublished ? "ptcg-ranking-published" : "ptcg-ranking-updated",
    });
  }
  if (!dryRun) await setWatchState("ranking", current);
  return { baseline: false, changed, notification };
}

async function pollTournaments() {
  const current = await fetchJson(TOURNAMENT_URL);
  const state = await getWatchState("tournaments");
  if (!state) { await setWatchState("tournaments", current); return { baseline: true, notifications: [] }; }
  const previous = state.payload || { events: [] };
  const oldMap = new Map((previous.events || []).filter((item: any) => item?.event_id).map((item: any) => [String(item.event_id), item]));
  const currentMap = new Map((current.events || []).filter((item: any) => item?.event_id).map((item: any) => [String(item.event_id), item]));
  const newEvents = [...currentMap.entries()].filter(([id]) => !oldMap.has(id)).map(([, event]) => event as any);
  const notifications: any[] = [];
  const byLeague = new Map<string, any[]>();
  for (const event of newEvents) {
    if (!LEAGUE_LABELS[event?.league]) continue;
    const list = byLeague.get(event.league) || [];
    list.push(event);
    byLeague.set(event.league, list);
  }
  for (const [league, events] of byLeague.entries()) {
    const physical = new Map<string, any>();
    for (const event of events) physical.set(physicalEventKey(event), event);
    const items = [...physical.values()].sort((a, b) => String(a?.date || "").localeCompare(String(b?.date || "")));
    const dates = [...new Set(items.map(item => formatMD(item?.date)))];
    let dateText = dates.slice(0, 4).join("、");
    if (dates.length > 4) dateText += "…";
    notifications.push(await broadcast(`tournament:${league}`, {
      title: `新增 ${LEAGUE_LABELS[league]}賽事`,
      body: `官方新增 ${items.length} 場${LEAGUE_LABELS[league]}賽事${dateText ? `：${dateText}` : "。"}`,
      url: `${SITE_ROOT}tournaments.html`,
      tag: `ptcg-tournament-${league.toLowerCase()}`,
    }));
  }
  const resultUpdates: any[] = [];
  for (const [id, event] of currentMap.entries()) {
    const old = oldMap.get(id) as any;
    if (!old) continue;
    const oldCount = Array.isArray(old?.results) ? old.results.length : 0;
    const newCount = Array.isArray((event as any)?.results) ? (event as any).results.length : 0;
    if (oldCount === 0 && newCount > 0) resultUpdates.push(event);
  }
  if (resultUpdates.length) {
    notifications.push(await broadcast("results", {
      title: "官方賽事成績已公布",
      body: `有 ${resultUpdates.length} 筆活動新增官方成績，可以到賽事資訊查看。`,
      url: `${SITE_ROOT}tournaments.html`,
      tag: "ptcg-tournament-results",
    }));
  }
  await setWatchState("tournaments", current);
  return { baseline: false, newEvents: newEvents.length, resultUpdates: resultUpdates.length, notifications };
}

async function pollAll() {
  const result: Record<string, unknown> = {};
  try { result.ranking = await pollRanking(); } catch (error: any) { result.rankingError = String(error?.message || error); }
  try { result.tournaments = await pollTournaments(); } catch (error: any) { result.tournamentsError = String(error?.message || error); }
  return result;
}


// Polling is server-only. Cron uses the existing Vault credential; Actions use signed,
// repository- and workflow-bound OIDC tokens rather than shared secrets.
const notificationGithubKeys = createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));
async function notificationAuthorized(req: Request): Promise<boolean> {
  try {
    const token = req.headers.get("x-github-oidc");
    if (token !== null) {
      if (!token || token.length > 12000) return false;
      const { payload } = await jwtVerify(token, notificationGithubKeys, {
        issuer: "https://token.actions.githubusercontent.com",
        audience: "ptcg-notification-poll", algorithms: ["RS256"],
      });
      return payload.repository_id === "1360869476" &&
        payload.repository === "guoer11/ptcg-ranking" &&
        payload.ref === "refs/heads/main" &&
        ["guoer11/ptcg-ranking/.github/workflows/update-ranking.yml@refs/heads/main",
         "guoer11/ptcg-ranking/.github/workflows/update-tournaments.yml@refs/heads/main"].includes(String(payload.workflow_ref)) &&
        ["push","schedule","workflow_dispatch"].includes(String(payload.event_name));
    }
    const supplied = req.headers.get("x-ptcg-cron-secret") || "";
    if (!supplied || supplied.length > 512) return false;
    const { data, error } = await service.rpc("get_ptcg_github_trigger_config_for_service");
    const expected = String(data?.cron_secret || "");
    if (error || !expected) return false;
    const digest = async (v: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
    const [a,b] = await Promise.all([digest(supplied),digest(expected)]);
    let diff=0; for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
    return diff===0;
  } catch { return false; }
}
async function guardedNotificationPoll(req: Request, channel: "push"|"line", run: () => Promise<unknown>) {
  if (!await notificationAuthorized(req)) return json({error:"unauthorized"},403);
  const lease=crypto.randomUUID();
  const {data,error}=await service.rpc("ptcg_notification_acquire",{p_channel:channel,p_lease:lease});
  if(error) return json({error:"notification lock unavailable"},503);
  if(data!==true) return json({ok:true,skipped:"busy_or_cooldown"},202);
  try { return json(await run()); }
  finally {
    const released=await service.rpc("ptcg_notification_release",{p_channel:channel,p_lease:lease});
    if(released.error) console.error("notification lock release failed");
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    if (req.method === "GET" && url.searchParams.get("action") === "public-key") {
      const { data, error } = await service.rpc("get_push_vapid_public_key");
      if (error || !data) return json({ error: error?.message || "public key unavailable" }, 500);
      return json({ publicKey: data });
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "");

    if (action === "test") {
      const authHeader = req.headers.get("Authorization") || "";
      const accessToken = authHeader.replace(/^Bearer\s+/i, "").trim();
      if (!accessToken) return json({ error: "missing authorization" }, 401);
      const { data: userData, error: userError } = await service.auth.getUser(accessToken);
      const user = userData?.user;
      if (userError || !user) return json({ error: "unauthorized" }, 401);
      const { data: rows, error } = await service.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", user.id);
      if (error) throw error;
      if (!rows?.length) return json({ error: "no subscription" }, 404);
      const result = await sendRows(rows, {
        title: "PTCG 推播測試",
        body: "推播通知已成功啟用，之後有新賽事或排名更新會通知你。",
        url: SITE_ROOT,
        tag: "ptcg-push-test",
      });
      return json({ ok: true, ...result });
    }

    if (action === "check-ranking") return await guardedNotificationPoll(req, "push", async () => ({ok:true,ranking:await pollRanking(true)}));
    if (action === "poll") return await guardedNotificationPoll(req, "push", async () => ({ok:true,...(await pollAll())}));
    return json({ error: "invalid action" }, 400);
  } catch (error: any) {
    console.error(error);
    return json({ error: String(error?.message || error) }, 500);
  }
});
