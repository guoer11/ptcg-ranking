alter table public.family_push_subscriptions add column center_target jsonb;
create function public.family_center_cards(device bigint,proof text) returns jsonb language sql stable set search_path='' as $$
with d as (
 select *,case when center_test>now()-interval '10 minutes' then center_target end target
 from public.family_push_subscriptions where id=device and center_hash=proof
), live as (select public.family_rounds_v1(device,proof) ev),
ctx as (
 select d.*,ev,case when coalesce((ev->>'active')::boolean,false) then null else target end test from d cross join live
), event as (
 select ctx.*,coalesce(test->>'tid',ev->>'tid') tid from ctx
), players as (
 select e.tid,p->>'id' pid,p from event e cross join lateral jsonb_array_elements(ev->'players') p where test is null
 union all
 select e.tid,idval,null::jsonb from event e cross join lateral jsonb_array_elements_text(test->'players') idval
 where player_filter_mode='all' or idval=any(allowed_player_ids)
), games as materialized (
 select p.pid,r.round_no n,m->>'table' desk,m->>'kind' kind,
 case when m->'a'->>'id'=pid then m->'b' else m->'a' end opp,
 case when m->'a'->>'id'=pid then m->'a' else m->'b' end me
 from players p join public.ptcg_match_archive_rounds r using(tid) cross join lateral jsonb_array_elements(r.matches)m
 where pid in(m->'a'->>'id',m->'b'->>'id')
), combined as (
 select * from games union all
 select p.pid,(x->>'round')::integer,x->>'table',x->>'kind',jsonb_build_object('id',x->>'opponent','name',x->>'name'),null::jsonb
 from players p cross join lateral jsonb_array_elements(p.p->'rounds')x where not exists(select 1 from games g where g.pid=p.pid and g.n=(x->>'round')::integer)
), cards as (
 select p.pid,jsonb_build_object('id',p.pid,'name',i.real_name,'rank',coalesce(p.p->>'rank',(select x->>'rank' from jsonb_array_elements(f.standings)x where x->>'id'=p.pid limit 1)),
 'rounds',(select jsonb_agg(jsonb_build_object('round',g.n,'table',g.desk,'kind',g.kind,'playerName',g.me->>'name','score',g.me#>>'{record,points}','opponent',g.opp->>'id','name',coalesce(nullif(g.opp->>'name',''),o.real_name),
 'deck',(select s.deck_name from public.pairing_shared_scouts s where s.tid=p.tid and s.player_id=g.opp->>'id' and not s.conflict limit 1),
 'history',(select jsonb_build_object('code',h.code,'name',h.deck_name,'date',h.event_date,'title',h.title) from public.official_deck_index h where h.player_id=g.opp->>'id' and h.event_date<coalesce((a.first_seen_at at time zone 'Asia/Taipei')::date,current_date) order by h.event_date desc limit 1)
 ) order by g.n desc) from combined g left join public.player_identities o on o.player_id=g.opp->>'id' where g.pid=p.pid)) card
 from players p left join public.player_identities i on i.player_id=p.pid left join public.ptcg_match_archives a on a.tid=p.tid left join public.ptcg_match_archive_finals f on f.tid=p.tid
)
select jsonb_build_object('tid',e.tid,'title',a.title,'active',coalesce((ev->>'active')::boolean,false),'requested',test->'round','players',(select jsonb_agg(card) from cards)) from event e left join public.ptcg_match_archives a on a.tid=e.tid where e.tid is not null
$$;
revoke all on function public.family_center_cards(bigint,text) from public,anon,authenticated;
grant execute on function public.family_center_cards(bigint,text) to service_role;