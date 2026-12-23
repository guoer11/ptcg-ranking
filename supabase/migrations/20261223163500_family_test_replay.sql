create function public.family_test_replay(device bigint,proof text) returns jsonb language sql stable set search_path='' as $$
with d as (
 select * from public.family_push_subscriptions where id=device and center_hash=proof and center_test>now()-interval '10 minutes' and center_result='服務已接受'
), ids as (
 select distinct pid from d cross join lateral unnest(case when d.player_filter_mode='custom' then d.allowed_player_ids else
 array(select distinct x from public.pairing_watches w cross join lateral unnest(case when cardinality(w.player_ids)>0 then w.player_ids else array[w.player_id] end) x where w.user_id=d.owner_user_id) end) pid
), games as materialized (
 select r.tid,r.round_no n,pid,m->>'table' desk,m->>'kind' kind,case when m->'a'->>'id'=pid then m->'b' else m->'a' end opp
 from ids join public.ptcg_match_archive_rounds r on r.matches @> jsonb_build_array(jsonb_build_object('a',jsonb_build_object('id',pid))) or r.matches @> jsonb_build_array(jsonb_build_object('b',jsonb_build_object('id',pid)))
 cross join lateral jsonb_array_elements(r.matches)m where pid in(m->'a'->>'id',m->'b'->>'id')
), latest as (
 select a.tid,a.title from public.ptcg_match_archives a where a.tid in(select tid from games) order by a.first_seen_at desc,a.tid limit 1
), visible as (
 select g.*,dense_rank() over(order by n) seq from games g join latest using(tid)
), cards as (
 select pid,jsonb_agg(jsonb_build_object('round',n,'table',desk,'kind',kind,'name',opp->>'name','opponent',opp->>'id') order by n) rounds from visible,d where seq<=1+floor(extract(epoch from now()-center_test)/30) group by pid
)
select jsonb_build_object('tid',a.tid,'title',a.title,'replay',true,'players',(select jsonb_agg(jsonb_build_object('id',pid,'rounds',rounds)) from cards)) from latest a
$$;
revoke all on function public.family_test_replay(bigint,text) from public,anon,authenticated;
grant execute on function public.family_test_replay(bigint,text) to service_role;