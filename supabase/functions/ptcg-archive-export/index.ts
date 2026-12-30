import { createClient } from "npm:@supabase/supabase-js@2.117.2";

const SOURCE_URL = Deno.env.get("SUPABASE_URL")!;
const SOURCE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TARGET_URL = "https://gizxguchmaatxaopfnxo.supabase.co";
const TARGET_PUBLISHABLE_KEY = "sb_publishable_BVZrbkLuwSc4Lt75QQ3syA_2fTzqc4K";
const ORIGIN = "https://guoer11.github.io";
const db = createClient(SOURCE_URL, SOURCE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const cors = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function validTid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{3,12}$/.test(value);
}

function validDeckCode(value: unknown): boolean {
  return typeof value === "string" && /^[A-Za-z0-9]{6}-[A-Za-z0-9]{6}-[A-Za-z0-9]{6}$/.test(value);
}

function eventMeta(title: string) {
  const dateMatch = String(title || "").match(/(20\d{2})\/(\d{1,2})\/(\d{1,2})/);
  const eventDate = dateMatch
    ? dateMatch[1] + "-" + dateMatch[2].padStart(2, "0") + "-" + dateMatch[3].padStart(2, "0")
    : null;
  const division = /孩童組/.test(title) ? "Junior"
    : /少年組/.test(title) ? "Senior"
    : /大師組/.test(title) ? "Master"
    : /公開組/.test(title) ? "Open" : null;
  const league = /高級球|UBL|Ultra/i.test(title) ? "Ultra"
    : /紀念球|Premier/i.test(title) ? "Premier"
    : /大師球|Master Ball/i.test(title) ? "Master"
    : /超級球|Great Ball/i.test(title) ? "Great" : null;
  return { event_date: eventDate, division, league };
}

async function requireTargetMember(req: Request) {
  const bearer = String(req.headers.get("authorization") || "");
  if (!bearer.startsWith("Bearer ")) throw new ApiError(401, "請先登入牌組分析站授權帳號");
  const headers = { apikey: TARGET_PUBLISHABLE_KEY, Authorization: bearer };
  const userResponse = await fetch(TARGET_URL + "/auth/v1/user", {
    headers,
    signal: AbortSignal.timeout(10000),
  });
  if (!userResponse.ok) {
    await userResponse.body?.cancel();
    throw new ApiError(401, "牌組分析站登入驗證失敗，請重新登入");
  }
  const user = await userResponse.json();
  const accessResponse = await fetch(TARGET_URL + "/rest/v1/rpc/analysis_access_self_v1", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(10000),
  });
  if (!accessResponse.ok) {
    await accessResponse.body?.cancel();
    throw new ApiError(403, "無法確認牌組分析站授權");
  }
  const access = await accessResponse.json();
  if (!access?.role) throw new ApiError(403, "此功能僅限牌組分析站授權會員使用");
  return { userId: String(user?.id || ""), role: String(access.role) };
}

async function signedPreview(path: unknown): Promise<string | null> {
  const value = String(path || "");
  if (!/^[A-Za-z0-9_-]{5,100}\.(jpg|jpeg|png|webp)$/i.test(value)) return null;
  try {
    const { data, error } = await db.storage.from("official-deck-images").createSignedUrl(value, 3600);
    if (error) return null;
    return data?.signedUrl || null;
  } catch {
    return null;
  }
}

async function listArchives() {
  const { data: archives, error } = await db.from("ptcg_match_archives")
    .select("tid,title,status,parent_tid,expected_rounds,last_round,first_seen_at,final_seen_at")
    .eq("status", "completed")
    .order("first_seen_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  const rows = archives || [];
  const tids = rows.map((row: any) => String(row.tid));
  if (!tids.length) return [];

  const [finalResult, roundResult, mapResult, communityResult, scoutResult, resolutionResult] = await Promise.all([
    db.from("ptcg_match_archive_finals").select("tid,player_count,source_status,captured_at").in("tid", tids),
    db.from("ptcg_match_archive_rounds").select("tid,round_no,player_count,table_count").in("tid", tids),
    db.from("official_deck_event_map").select("tid,event_id").in("tid", tids),
    db.from("ranking_community_decks").select("tid,player_id,deck_name,code,picture").in("tid", tids),
    db.from("pairing_shared_scouts").select("tid,player_id").eq("conflict", false).in("tid", tids),
    db.from("pairing_scout_resolutions").select("tid,player_id").in("tid", tids),
  ]);
  for (const result of [finalResult, roundResult, mapResult, communityResult, scoutResult, resolutionResult]) {
    if (result.error) throw result.error;
  }

  const finalByTid = new Map((finalResult.data || []).map((row: any) => [String(row.tid), row]));
  const roundByTid = new Map<string, any[]>();
  for (const row of roundResult.data || []) {
    const tid = String(row.tid);
    if (!roundByTid.has(tid)) roundByTid.set(tid, []);
    roundByTid.get(tid)!.push(row);
  }
  const eventIdByTid = new Map((mapResult.data || []).map((row: any) => [String(row.tid), String(row.event_id)]));
  const manualIds = new Map<string, Set<string>>();
  const manualPictures = new Map<string, number>();
  const manualPreviews = new Map<string, number>();
  for (const row of [...(communityResult.data || []), ...(scoutResult.data || []), ...(resolutionResult.data || [])]) {
    const tid = String(row.tid);
    if (!manualIds.has(tid)) manualIds.set(tid, new Set());
    if (row.player_id) manualIds.get(tid)!.add(String(row.player_id).toLowerCase());
  }
  for (const row of communityResult.data || []) {
    const tid = String(row.tid);
    if (row.picture) manualPictures.set(tid, (manualPictures.get(tid) || 0) + 1);
    if (row.picture || validDeckCode(row.code)) manualPreviews.set(tid, (manualPreviews.get(tid) || 0) + 1);
  }
  const eventIds = [...new Set([...eventIdByTid.values()])];
  let officialRows: any[] = [];
  if (eventIds.length) {
    const result = await db.from("official_deck_index").select("event_id,player_id,preview_path,image_path").in("event_id", eventIds);
    if (result.error) throw result.error;
    officialRows = result.data || [];
  }
  const officialCounts = new Map<string, number>();
  const officialImages = new Map<string, number>();
  const tidByEventId = new Map([...eventIdByTid.entries()].map(([tid, eventId]) => [eventId, tid]));
  for (const row of officialRows) {
    const tid = tidByEventId.get(String(row.event_id));
    if (!tid) continue;
    officialCounts.set(tid, (officialCounts.get(tid) || 0) + 1);
    if (row.preview_path || row.image_path) officialImages.set(tid, (officialImages.get(tid) || 0) + 1);
  }

  return rows.map((row: any) => {
    const tid = String(row.tid);
    const rounds = roundByTid.get(tid) || [];
    const final = finalByTid.get(tid);
    const meta = eventMeta(String(row.title || ""));
    const roundCount = new Set(rounds.map((item: any) => Number(item.round_no))).size;
    const playerCount = Number(final?.player_count || Math.max(0, ...rounds.map((item: any) => Number(item.player_count) || 0)));
    return {
      tid,
      title: String(row.title || ""),
      status: String(row.status || ""),
      parent_tid: row.parent_tid || null,
      ...meta,
      player_count: playerCount,
      round_count: roundCount,
      last_round: Number(row.last_round || 0),
      source_status: final?.source_status || null,
      source_event_id: eventIdByTid.get(tid) || null,
      manual_deck_count: manualIds.get(tid)?.size || 0,
      manual_picture_count: manualPictures.get(tid) || 0,
      manual_preview_count: manualPreviews.get(tid) || 0,
      official_deck_count: officialCounts.get(tid) || 0,
      official_image_count: officialImages.get(tid) || 0,
      first_seen_at: row.first_seen_at || null,
      final_seen_at: row.final_seen_at || null,
    };
  });
}


function finitePoints(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const points = Number(value);
  return Number.isFinite(points) ? points : null;
}

function inferRoundResults(rounds: any[], final: any) {
  const scoreByRound = new Map<number, Map<string, number>>();
  const lastRoundByPlayer = new Map<string, number>();
  for (const round of rounds || []) {
    const roundNo = Number(round.round_no);
    const scores = new Map<string, number>();
    for (const match of round.matches || []) {
      for (const side of [match?.a, match?.b]) {
        const id = String(side?.id || "").toLowerCase();
        if (!/^tw\d+$/.test(id)) continue;
        lastRoundByPlayer.set(id, Math.max(lastRoundByPlayer.get(id) || 0, roundNo));
        const points = finitePoints(side?.record?.points);
        if (points !== null) scores.set(id, points);
      }
    }
    scoreByRound.set(roundNo, scores);
  }

  const finalPoints = new Map<string, number>();
  const finalPlayerIds = new Set<string>();
  for (const player of final?.standings || []) {
    const id = String(player?.id || "").toLowerCase();
    const points = finitePoints(player?.points);
    if (!/^tw\d+$/.test(id)) continue;
    finalPlayerIds.add(id);
    if (points !== null) finalPoints.set(id, points);
  }
  const finalIsComplete =
    final?.source_status === "official_final" &&
    Array.isArray(final?.standings) &&
    final.standings.length > 0 &&
    Number(final?.player_count) === final.standings.length;
  const droppedAfterRound = (id: string, roundNo: number) =>
    lastRoundByPlayer.get(id) === roundNo &&
    finalIsComplete &&
    !finalPlayerIds.has(id);
  const afterScore = (id: string, roundNo: number) => {
    const next = scoreByRound.get(roundNo + 1)?.get(id);
    if (next !== undefined) return { points: next, method: "next_round_ttl_score" };
    if (lastRoundByPlayer.get(id) === roundNo || roundNo === lastRoundNo) {
      const points = finalPoints.get(id);
      if (points !== undefined) return { points, method: "final_standings_ttl_score" };
    }
    return null;
  };

  return (rounds || []).map((round: any) => {
    const roundNo = Number(round.round_no);
    return {
      ...round,
      matches: (round.matches || []).map((match: any) => {
        if (match?.kind === "unpaired") {
          const byeSide = match?.a?.id ? "a" : match?.b?.id ? "b" : null;
          if (!byeSide) return match;
          const side = match[byeSide];
          const playerId = String(side.id).toLowerCase();
          const pointsBefore = finitePoints(side?.record?.points) ?? (roundNo === 1 ? 0 : null);
          const pointsAfter = afterScore(playerId, roundNo);
          const pointsDelta = pointsBefore !== null && pointsAfter ? pointsAfter.points - pointsBefore : null;
          const dropped = droppedAfterRound(playerId, roundNo);
          const outcome = pointsDelta === 3 ? "bye_win" : dropped ? "bye_drop" : "unknown";
          return {
            ...match,
            inferred_result: {
              status: outcome === "unknown" ? "unknown" : "inferred",
              outcome,
              winner_player_id: outcome === "bye_win" ? playerId : null,
              dropped_player_ids: dropped ? [playerId] : [],
              drop_after_round: dropped ? roundNo : null,
              source: dropped ? "ttl_score_delta_and_event_absence" : "ttl_score_delta",
              method: dropped ? "event_absence" : pointsAfter?.method || "unavailable_ttl_score_snapshot",
              scoring_rule: "3-1-0",
              points_before: { [byeSide]: pointsBefore, [byeSide === "a" ? "b" : "a"]: null },
              points_after: { [byeSide]: pointsAfter?.points ?? null, [byeSide === "a" ? "b" : "a"]: null },
              points_delta: { [byeSide]: pointsDelta, [byeSide === "a" ? "b" : "a"]: null },
            },
          };
        }
        if (match?.kind !== "match" || !match?.a?.id || !match?.b?.id) return match;
        const aId = String(match.a.id).toLowerCase();
        const bId = String(match.b.id).toLowerCase();
        const aBefore = finitePoints(match.a?.record?.points) ?? (roundNo === 1 ? 0 : null);
        const bBefore = finitePoints(match.b?.record?.points) ?? (roundNo === 1 ? 0 : null);
        const aAfter = afterScore(aId, roundNo);
        const bAfter = afterScore(bId, roundNo);
        const aDropped = droppedAfterRound(aId, roundNo);
        const bDropped = droppedAfterRound(bId, roundNo);
        const aDelta = aBefore !== null && aAfter ? aAfter.points - aBefore : null;
        const bDelta = bBefore !== null && bAfter ? bAfter.points - bBefore : null;
        let outcome = "unknown";
        if (aDelta === 3 && bDelta === 0) outcome = "a_win";
        else if (aDelta === 0 && bDelta === 3) outcome = "b_win";
        else if (aDelta === 1 && bDelta === 1) outcome = "draw";
        else if (aDelta === 0 && bDelta === 0) outcome = "double_loss";
        else if (aDelta === 3 && bDropped) outcome = "a_win";
        else if (bDelta === 3 && aDropped) outcome = "b_win";
        const methods = [aAfter?.method, bAfter?.method].filter(Boolean);
        const method = aDelta === 3 && bDropped || bDelta === 3 && aDropped
          ? "ttl_score_plus_opponent_drop"
          : methods.length === 2 && methods[0] === methods[1]
            ? methods[0]
            : methods.length ? "mixed_ttl_score_snapshots" : "unavailable_ttl_score_snapshot";
        const droppedPlayerIds = [aDropped ? aId : null, bDropped ? bId : null].filter(Boolean);
        return {
          ...match,
          inferred_result: {
            status: outcome === "unknown" ? "unknown" : "inferred",
            outcome,
            winner_player_id: outcome === "a_win" ? aId : outcome === "b_win" ? bId : null,
            dropped_player_ids: droppedPlayerIds,
            drop_after_round: droppedPlayerIds.length ? roundNo : null,
            source: droppedPlayerIds.length ? "ttl_score_delta_and_event_absence" : "ttl_score_delta",
            method,
            scoring_rule: "3-1-0",
            points_before: { a: aBefore, b: bBefore },
            points_after: { a: aAfter?.points ?? null, b: bAfter?.points ?? null },
            points_delta: { a: aDelta, b: bDelta },
          },
        };
      }),
    };
  });
}

async function getArchive(tid: string) {
  if (!validTid(tid)) throw new ApiError(400, "TID 格式不正確");
  const [eventResult, roundsResult, finalResult, interimResult, knockoutResult, mapResult, communityResult, scoutResult, resolutionResult, pairsResult] = await Promise.all([
    db.from("ptcg_match_archives")
      .select("tid,title,source_url,parent_tid,status,expected_rounds,last_round,first_seen_at,final_seen_at,last_success_at")
      .eq("tid", tid).maybeSingle(),
    db.from("ptcg_match_archive_rounds")
      .select("round_no,captured_at,player_count,table_count,matches")
      .eq("tid", tid).order("round_no", { ascending: true }).limit(100),
    db.from("ptcg_match_archive_finals")
      .select("captured_at,player_count,source_url,source_status,standings")
      .eq("tid", tid).maybeSingle(),
    db.from("ptcg_match_archive_interims")
      .select("captured_at,round_no,player_count,source_url,standings")
      .eq("tid", tid).order("round_no", { ascending: false }).limit(1).maybeSingle(),
    db.from("ptcg_match_archive_knockouts")
      .select("event_id,podium,updated_at").eq("tid", tid).maybeSingle(),
    db.from("official_deck_event_map").select("event_id").eq("tid", tid).maybeSingle(),
    db.from("ranking_community_decks")
      .select("player_id,deck_name,code,picture,source,link,shared")
      .eq("tid", tid).limit(5000),
    db.from("pairing_shared_scouts")
      .select("player_id,deck_name,observed_round,conflict,alternatives")
      .eq("tid", tid).eq("conflict", false).limit(5000),
    db.from("pairing_scout_resolutions")
      .select("player_id,deck_name,resolved_at")
      .eq("tid", tid).limit(5000),
    db.from("pairing_shared_pairs")
      .select("round_no,table_no,player_a_id,player_b_id,deck_a,deck_b,updated_at")
      .eq("tid", tid).eq("conflict", false).limit(5000),
  ]);
  for (const result of [eventResult, roundsResult, finalResult, interimResult, knockoutResult, mapResult, communityResult, scoutResult, resolutionResult, pairsResult]) {
    if (result.error) throw result.error;
  }
  const event = eventResult.data;
  if (!event) throw new ApiError(404, "找不到這場封存賽事");
  if (event.status !== "completed") throw new ApiError(409, "這場賽事尚未完成封存，暫不提供匯入");

  const rounds = roundsResult.data || [];
  const final = finalResult.data || null;
  const interim = interimResult.data || null;
  const knockout = knockoutResult.data || null;
  const sourceEventId = mapResult.data?.event_id ? String(mapResult.data.event_id) : null;
  let officialRows: any[] = [];
  if (sourceEventId) {
    const result = await db.from("official_deck_index")
      .select("event_id,player_id,deck_name,code,label_source,image_path,preview_path")
      .eq("event_id", sourceEventId).limit(1000);
    if (result.error) throw result.error;
    officialRows = result.data || [];
  }

  const ids = new Set<string>();
  for (const round of rounds) {
    for (const match of round.matches || []) {
      for (const player of [match?.a, match?.b]) {
        const id = String(player?.id || "").toLowerCase();
        if (/^tw\d+$/.test(id)) ids.add(id);
      }
    }
  }
  for (const player of final?.standings || []) {
    const id = String(player?.id || "").toLowerCase();
    if (/^tw\d+$/.test(id)) ids.add(id);
  }
  for (const player of interim?.standings || []) {
    const id = String(player?.id || "").toLowerCase();
    if (/^tw\d+$/.test(id)) ids.add(id);
  }

  for (const result of knockout?.podium?.results || []) {
    const id = String(result?.player_id || "").toLowerCase();
    if (/^tw\d+$/.test(id)) ids.add(id);
  }

  const participantIds = [...ids];
  const identityRows: any[] = [];
  for (let i = 0; i < participantIds.length; i += 150) {
    const result = await db.from("player_identities").select("player_id,real_name")
      .in("player_id", participantIds.slice(i, i + 150));
    if (result.error) throw result.error;
    identityRows.push(...(result.data || []));
  }
  const realNames = new Map(identityRows.map((row: any) => [String(row.player_id).toLowerCase(), String(row.real_name || "")]));

  const manualById = new Map<string, any>();
  for (const row of communityResult.data || []) {
    const id = String(row.player_id || "").toLowerCase();
    if (!ids.has(id) || !row.deck_name) continue;
    manualById.set(id, {
      name: String(row.deck_name),
      code: row.code ? String(row.code) : null,
      picture: typeof row.picture === "string" && row.picture.length <= 2500000 ? row.picture : null,
      source: row.source ? String(row.source) : "社群補登",
      link: row.link ? String(row.link) : null,
      origin: "社群紀錄",
    });
  }
  for (const row of scoutResult.data || []) {
    const id = String(row.player_id || "").toLowerCase();
    if (!ids.has(id) || !row.deck_name || manualById.has(id)) continue;
    manualById.set(id, {
      name: String(row.deck_name),
      code: null,
      picture: null,
      source: "即時配對牌組紀錄",
      link: null,
      origin: "配對追蹤",
      observed_round: row.observed_round ?? null,
      alternatives: Array.isArray(row.alternatives) ? row.alternatives : [],
    });
  }
  for (const row of resolutionResult.data || []) {
    const id = String(row.player_id || "").toLowerCase();
    if (!ids.has(id) || !row.deck_name) continue;
    manualById.set(id, {
      ...(manualById.get(id) || {}),
      name: String(row.deck_name),
      code: manualById.get(id)?.code || null,
      picture: manualById.get(id)?.picture || null,
      source: "管理者人工確認",
      link: manualById.get(id)?.link || null,
      origin: "人工確認",
      resolved_at: row.resolved_at || null,
    });
  }

  const officialById = new Map<string, any>();
  const officialDecks = await Promise.all(officialRows.map(async (row: any) => {
    const id = String(row.player_id || "").toLowerCase();
    const path = row.preview_path || row.image_path || null;
    const previewUrl = await signedPreview(path);
    const deck = {
      player_id: id,
      name: row.deck_name ? String(row.deck_name) : "",
      code: row.code ? String(row.code) : null,
      label_source: row.label_source ? String(row.label_source) : null,
      preview_path: row.preview_path ? String(row.preview_path) : null,
      image_path: row.image_path ? String(row.image_path) : null,
      preview_url: previewUrl,
    };
    officialById.set(id, deck);
    return deck;
  }));

  const playerMap = new Map<string, any>();
  const addPlayer = (idValue: unknown, fields: any = {}) => {
    const id = String(idValue || "").toLowerCase();
    if (!/^tw\d+$/.test(id)) return;
    const previous = playerMap.get(id) || {
      player_id: id, real_name: "", rank: null, points: null, record: null,
    };
    playerMap.set(id, { ...previous, ...fields, player_id: id });
  };
  for (const player of final?.standings || []) {
    addPlayer(player?.id, {
      rank: player?.rank != null && Number.isFinite(Number(player.rank)) ? Number(player.rank) : null,
      points: player?.points != null && Number.isFinite(Number(player.points)) ? Number(player.points) : null,
      record: player?.record || null,
      official_name: player?.name ? String(player.name) : null,
    });
  }
  for (const round of rounds) {
    for (const match of round.matches || []) {
      for (const player of [match?.a, match?.b]) {
        addPlayer(player?.id, {
          points: player?.record?.points ?? playerMap.get(String(player?.id || "").toLowerCase())?.points ?? null,
          record: player?.record || playerMap.get(String(player?.id || "").toLowerCase())?.record || null,
        });
      }
    }
  }
  for (const player of interim?.standings || []) addPlayer(player?.id, {});
  for (const result of knockout?.podium?.results || []) addPlayer(result?.player_id, {});
  const players = [...playerMap.entries()].map(([id, player]) => {
    const manualDeck = manualById.get(id) || null;
    const officialDeck = officialById.get(id) || null;
    const realName = realNames.get(id) || "";
    const deckName = officialDeck?.name || manualDeck?.name || "";
    return {
      ...player,
      real_name: realName,
      manual_deck: manualDeck,
      official_deck: officialDeck,
      deck_name: deckName,
      deck_source: officialDeck ? "官方" : manualDeck?.origin || (manualDeck ? "人工紀錄" : ""),
    };
  }).sort((a, b) => {
    if (a.rank != null && b.rank != null) return a.rank - b.rank;
    if (a.rank != null) return -1;
    if (b.rank != null) return 1;
    return a.player_id.localeCompare(b.player_id);
  });

  const observationMap = new Map<string, any>();
  for (const row of pairsResult.data || []) {
    const key = String(row.round_no) + ":" + String(row.table_no || "");
    if (!observationMap.has(key)) {
      observationMap.set(key, {
        deck_a: String(row.deck_a || ""),
        deck_b: String(row.deck_b || ""),
        player_a_id: String(row.player_a_id || "").toLowerCase(),
        player_b_id: String(row.player_b_id || "").toLowerCase(),
      });
    }
  }
  const playersById = new Map(players.map((player: any) => [player.player_id, player]));
  const enrichedRounds = rounds.map((round: any) => ({
    round_no: Number(round.round_no),
    captured_at: round.captured_at || null,
    player_count: Number(round.player_count || 0),
    table_count: Number(round.table_count || 0),
    matches: (round.matches || []).map((match: any) => {
      const table = String(match.table ?? match.table_no ?? "");
      const observation = observationMap.get(String(round.round_no) + ":" + table) || null;
      const enrichSide = (side: any) => {
        if (!side) return null;
        const id = String(side.id || "").toLowerCase();
        const player = playersById.get(id);
        return {
          ...side,
          real_name: player?.real_name || "",
          deck_name: player?.deck_name || "",
          deck_source: player?.deck_source || "",
        };
      };
      return {
        ...match,
        a: enrichSide(match.a),
        b: enrichSide(match.b),
        observation,
      };
    }),
  }));
  const inferredRounds = inferRoundResults(enrichedRounds, final);
  const droppedPlayerIds = new Set<string>();
  for (const round of inferredRounds) {
    for (const match of round.matches || []) {
      for (const id of match?.inferred_result?.dropped_player_ids || []) droppedPlayerIds.add(String(id).toLowerCase());
    }
  }
  const playersWithStatus = players.map((player: any) => ({
    ...player,
    status: droppedPlayerIds.has(String(player.player_id || "").toLowerCase()) ? "dropped" : "active",
  }));

  const meta = eventMeta(String(event.title || ""));
  const manualDeckList = players.filter((player: any) => player.manual_deck).map((player: any) => ({
    player_id: player.player_id, ...player.manual_deck,
  }));
  const officialDeckList = players.filter((player: any) => player.official_deck).map((player: any) => ({
    player_id: player.player_id, ...player.official_deck,
  }));
  const payload = {
    event: {
      tid,
      title: String(event.title || ""),
      status: String(event.status || ""),
      source_url: event.source_url || null,
      parent_tid: event.parent_tid || null,
      expected_rounds: event.expected_rounds ?? null,
      last_round: Number(event.last_round || 0),
      first_seen_at: event.first_seen_at || null,
      final_seen_at: event.final_seen_at || null,
      last_success_at: event.last_success_at || null,
    },
    ...meta,
    source_event_id: sourceEventId,
    source_status: final?.source_status || null,
    player_count: Number(final?.player_count || players.length),
    round_count: enrichedRounds.length,
    manual_deck_count: manualDeckList.length,
    manual_picture_count: manualDeckList.filter((deck: any) => !!deck.picture).length,
    manual_preview_count: manualDeckList.filter((deck: any) => !!deck.picture || validDeckCode(deck.code)).length,
    official_deck_count: officialDeckList.length,
    official_image_count: officialDeckList.filter((deck: any) => !!deck.preview_path || !!deck.image_path).length,
    players: playersWithStatus,
    dropped_player_count: droppedPlayerIds.size,
    manual_decks: manualDeckList,
    official_decks: officialDeckList,
    rounds: inferredRounds,
    final,
    interim,
    knockout: knockout ? {
      event_id: String(knockout.event_id || ""),
      podium: knockout.podium || null,
      updated_at: knockout.updated_at || null,
    } : null,
  };
  return payload;
}

async function getOfficialImages(tid: string) {
  if (!validTid(tid)) throw new ApiError(400, "TID 格式不正確");
  const mapResult = await db.from("official_deck_event_map").select("event_id").eq("tid", tid).maybeSingle();
  if (mapResult.error) throw mapResult.error;
  const eventId = mapResult.data?.event_id ? String(mapResult.data.event_id) : null;
  if (!eventId) return { source_event_id: null, images: [] };
  const result = await db.from("official_deck_index")
    .select("player_id,preview_path,image_path")
    .eq("event_id", eventId).limit(1000);
  if (result.error) throw result.error;
  const images = await Promise.all((result.data || []).map(async (row: any) => ({
    player_id: String(row.player_id || "").toLowerCase(),
    preview_path: row.preview_path ? String(row.preview_path) : null,
    image_path: row.image_path ? String(row.image_path) : null,
    preview_url: await signedPreview(row.preview_path || row.image_path || null),
  })));
  return { source_event_id: eventId, images };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);
  const origin = req.headers.get("origin");
  if (origin && origin !== ORIGIN) return json({ ok: false, error: "Forbidden" }, 403);
  try {
    const access = await requireTargetMember(req);
    const raw = await req.text();
    if (raw.length > 10000) return json({ ok: false, error: "request too large" }, 413);
    let body: any;
    try { body = JSON.parse(raw); } catch { return json({ ok: false, error: "格式錯誤" }, 400); }
    const action = String(body?.action || "");
    if (action === "list") {
      if (access.role !== "admin") throw new ApiError(403, "封存清單僅限管理者使用");
      return json({ ok: true, events: await listArchives() });
    }
    if (action === "get") {
      if (access.role !== "admin") throw new ApiError(403, "封存匯入僅限管理者使用");
      const tid = String(body?.tid || "");
      return json({ ok: true, archive: await getArchive(tid) });
    }
    if (action === "images") {
      const tid = String(body?.tid || "");
      return json({ ok: true, ...(await getOfficialImages(tid)) });
    }
    return json({ ok: false, error: "未知操作" }, 400);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const message = String((error as Error)?.message || "封存資料讀取失敗").slice(0, 240);
    return json({ ok: false, error: message }, status);
  }
});
