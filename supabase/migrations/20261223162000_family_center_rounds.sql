alter table public.family_push_subscriptions add column center_hash text, add column center_seen timestamptz, add column center_test timestamptz, add column center_result text, add column center_received timestamptz;
create function public.family_repair_v1(device bigint, proof text, dest text, pub text, secret text) returns void language plpgsql set search_path='' as $$
declare d public.family_push_subscriptions;
begin
select * into strict d from public.family_push_subscriptions where id=device and center_hash=proof for update;
if exists(select 1 from public.push_subscriptions where endpoint=dest and (endpoint<>d.endpoint or user_id<>d.owner_user_id or auth<>d.auth)) then raise exception 'already bound';end if;
delete from public.push_subscriptions where endpoint=d.endpoint and user_id=d.owner_user_id and auth=d.auth;
insert into public.push_subscriptions(user_id,endpoint,p256dh,auth,notify_ranking,notify_great,notify_ultra,notify_premier,notify_master,notify_results,notify_pairing,updated_at)
values(d.owner_user_id,dest,pub,secret,false,false,false,false,false,false,true,now());
update public.family_push_subscriptions set endpoint=dest,p256dh=pub,auth=secret,active=true,updated_at=now(),center_result=null,center_received=null where id=device;
end $$;
create function public.family_rounds_v1(device bigint,proof text) returns jsonb language sql stable set search_path='' as $$
with w as (
 select a.*,d.allowed_player_ids,d.player_filter_mode from public.family_push_subscriptions d join public.pairing_watches a on a.user_id=d.owner_user_id
 where d.id=device and d.center_hash=proof and (a.active or a.updated_at>now()-interval '24 hours') order by a.active desc,a.updated_at desc limit 1
), players as (
 select w.*,pid from w cross join lateral unnest(case when cardinality(w.player_ids)>0 then w.player_ids else array[w.player_id] end) pid
 where player_filter_mode='all' or pid=any(allowed_player_ids)
), games as (
 select p.pid,r.round_no n,m->>'table' t,case when lower(m->'a'->>'id')=p.pid then m->'b' else m->'a' end opp,m->>'kind' kind
 from players p join public.ptcg_match_archive_rounds r on p.tid=r.tid cross join lateral jsonb_array_elements(r.matches) m
 where p.pid in(lower(m->'a'->>'id'),lower(m->'b'->>'id'))
), combined as (
 select * from games union all
 select pid,current_round,last_match->>'table',jsonb_build_object('id',last_match->>'opponent','name',last_match->>'opponent_name'),'match'
 from players p where lower(last_match->>'player')=pid and not exists(select 1 from games g where g.pid=p.pid and g.n=p.current_round)
)
select jsonb_build_object('tid',w.tid,'title',a.title,'active',w.active,'players',(select jsonb_agg(jsonb_build_object('id',p.pid,'rank',coalesce(p.multi_state->'finals'->p.pid->>'rank',case when p.pid=p.player_id then p.final_result->>'rank' end,(select x->>'rank' from jsonb_array_elements(f.standings) x where lower(x->>'id')=p.pid limit 1)),'rounds',(select jsonb_agg(jsonb_build_object('round',n,'table',t,'opponent',opp->>'id','name',opp->>'name','kind',kind) order by n desc) from combined g where g.pid=p.pid))) from players p))
from w left join public.ptcg_match_archives a on a.tid=w.tid left join public.ptcg_match_archive_finals f on f.tid=w.tid where exists(select 1 from players)
$$;
revoke all on function public.family_rounds_v1(bigint,text),public.family_repair_v1(bigint,text,text,text,text) from public,anon,authenticated;
grant execute on function public.family_rounds_v1(bigint,text),public.family_repair_v1(bigint,text,text,text,text) to service_role;