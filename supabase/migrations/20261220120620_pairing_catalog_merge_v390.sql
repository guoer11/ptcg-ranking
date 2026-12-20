create function private.merge_pairing_deck_v390(p_id bigint,p_expected_name text,p_target_id bigint,p_expected_target text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); old_name text; new_name text; ns integer; np integer; sr jsonb; pr jsonb;
begin
 if uid is null or not private.pairing_is_admin(uid) then raise exception '僅管理者可合併共用牌組名稱' using errcode='42501'; end if;
 if p_id=p_target_id then raise exception '不可合併至自己'; end if;
 -- Serialize the short rename with scouting writes and conflict decisions.
 lock table public.pairing_deck_catalog,public.pairing_deck_scouts,public.pairing_deck_pair_observations,public.pairing_scout_resolutions,public.pairing_pair_resolutions,public.official_deck_entries,public.official_deck_rules in share row exclusive mode;
 select name into old_name from public.pairing_deck_catalog where id=p_id and user_id=uid;
 if not found or old_name is distinct from p_expected_name then raise exception '牌組清單已變更，請重新讀取'; end if;
 select name into new_name from public.pairing_deck_catalog where id=p_target_id and user_id=uid;
 if not found or new_name is distinct from p_expected_target then raise exception '目標牌組已變更，請重新讀取'; end if;
 if exists(select 1 from public.official_deck_rules where catalog_id=p_id) and exists(select 1 from public.official_deck_rules where catalog_id=p_target_id) then raise exception '兩個名稱都有官方辨識規則，請先確認並保留一組規則再合併'; end if;
 -- Existing resolution invalidation triggers run on rename. Restore exactly the
 -- affected decisions with the corrected label, keeping the decision maker/time.
 select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into sr from public.pairing_scout_resolutions r
 where exists(select 1 from public.pairing_deck_scouts s where s.tid=r.tid and s.player_id=r.player_id and s.deck_name=old_name and private.pairing_is_contributor(s.user_id));
 select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into pr from public.pairing_pair_resolutions r
 where exists(select 1 from public.pairing_deck_pair_observations s where s.tid=r.tid and s.round_no=r.round_no and s.table_no=r.table_no and old_name in(s.deck_a,s.deck_b) and private.pairing_is_contributor(s.user_id));
 -- Keep the destination catalog ID and transfer any existing source rule/override.
 update public.official_deck_entries set override_catalog_id=p_target_id where override_catalog_id=p_id;
 update public.official_deck_rules set catalog_id=p_target_id where catalog_id=p_id;
 update public.pairing_deck_scouts set deck_name=new_name where deck_name=old_name and private.pairing_is_contributor(user_id);
 get diagnostics ns=row_count;
 update public.pairing_deck_pair_observations set deck_a=case when deck_a=old_name then new_name else deck_a end,deck_b=case when deck_b=old_name then new_name else deck_b end where old_name in(deck_a,deck_b) and private.pairing_is_contributor(user_id);
 get diagnostics np=row_count;
 insert into public.pairing_scout_resolutions(tid,player_id,deck_name,resolved_by,resolved_at)
 select r.tid,r.player_id,case when r.deck_name=old_name then new_name else r.deck_name end,r.resolved_by,r.resolved_at
 from jsonb_populate_recordset(null::public.pairing_scout_resolutions,sr) r
 on conflict(tid,player_id) do nothing;
 insert into public.pairing_pair_resolutions(tid,round_no,table_no,chosen_user_id,deck_a,deck_b,player_a_id,player_b_id,resolved_by,resolved_at)
 select r.tid,r.round_no,r.table_no,r.chosen_user_id,case when r.deck_a=old_name then new_name else r.deck_a end,case when r.deck_b=old_name then new_name else r.deck_b end,r.player_a_id,r.player_b_id,r.resolved_by,r.resolved_at
 from jsonb_populate_recordset(null::public.pairing_pair_resolutions,pr) r
 on conflict(tid,round_no,table_no) do nothing;
 delete from public.pairing_deck_catalog where id=p_id and user_id=uid;
 insert into private.pairing_scout_audit(table_name,op,actor,old_row,new_row) values('pairing_deck_catalog','MERGE',uid,jsonb_build_object('id',p_id,'name',old_name),jsonb_build_object('id',p_target_id,'name',new_name,'scouts',ns,'pairs',np));
 return jsonb_build_object('name',new_name,'scouts',ns,'pairs',np);
end $$;
revoke all on function private.merge_pairing_deck_v390(bigint,text,bigint,text) from public,anon,authenticated;
grant execute on function private.merge_pairing_deck_v390(bigint,text,bigint,text) to authenticated;
create function public.merge_pairing_deck(p_id bigint,p_expected_name text,p_target_id bigint,p_expected_target text) returns jsonb
language sql security invoker set search_path=''
begin atomic
 select private.merge_pairing_deck_v390(p_id,p_expected_name,p_target_id,p_expected_target);
end;
revoke all on function public.merge_pairing_deck(bigint,text,bigint,text) from public,anon,authenticated;
grant execute on function public.merge_pairing_deck(bigint,text,bigint,text) to authenticated;
