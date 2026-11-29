CREATE OR REPLACE FUNCTION baseball_online.api(op text, args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid:=auth.uid(); r baseball_online.rooms%rowtype; sv baseball_online.saves%rowtype;
 c text:=upper(trim(coalesce(args->>'code',''))); nick text; pitch text; zone int; guess int; swing text;
 batter uuid; pitcher uuid; outcome text; hit int:=0; run_count int:=0; p float8; prob float8;
 resolved boolean:=false; pa_done boolean:=false; force_base integer:=1; added_outs integer:=1; training baseball_online.progress%rowtype; selected jsonb; bat_card jsonb; pitch_card jsonb; field_err float8; season_key text:=to_char(timezone('Asia/Taipei',now()),'YYYY-MM'); reward boolean:=false;
 timing_error float8; timing_grade text; prev_rev int; old_bases int; i int; dest int; advance_out boolean:=false; finish_game boolean:=false; answer jsonb;
begin
 if u is null then raise exception '需要登入'; end if;
 if op='catalog' then
  select * into training from baseball_online.progress where uid=u;
  return jsonb_build_object('xp',coalesce(training.xp,0),'levels',coalesce(training.levels,'{}'::jsonb),'players',(select jsonb_agg(to_jsonb(x) order by x.role,x.team,x.name) from baseball_online.catalog x));
 elsif op='train' then
  if not exists(select 1 from baseball_online.catalog where id=args->>'id') then raise exception '球員不存在';end if;
  if exists(select 1 from baseball_online.rooms where (host=u or guest=u) and status in ('waiting','playing') and updated_at>now()-interval '24 hours') then raise exception '房間進行中不能升級';end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text||':baseball-progress',0));
  insert into baseball_online.progress(uid) values(u) on conflict do nothing;
  select * into training from baseball_online.progress where uid=u for update;
  i:=coalesce((training.levels->>(args->>'id'))::int,1);
  if i>=5 or training.xp<i*30 then raise exception '已滿級或線上 XP 不足';end if;
  update baseball_online.progress set xp=xp-i*30,levels=jsonb_set(levels,array[args->>'id'],to_jsonb(i+1),true) where uid=u returning * into training;
  return jsonb_build_object('xp',training.xp,'levels',training.levels);
 elsif op='season_rank' then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into answer from (
   select nickname,games,wins,losses,ties,points,case when points>=120 then '傳奇' when points>=60 then '鑽石' when points>=30 then '黃金' when points>=12 then '白銀' else '青銅' end as tier
   from (select uid,(array_agg(nickname order by finished_at desc))[1] nickname,count(*) games,count(*) filter(where winner=uid) wins,count(*) filter(where winner is not null and winner<>uid) losses,count(*) filter(where winner is null) ties,sum(case when winner=uid then 3 when winner is null then 1 else 0 end) points
    from (select host uid,host_name nickname,winner,finished_at from baseball_online.results where season=season_key and not forfeit union all select guest,guest_name,winner,finished_at from baseball_online.results where season=season_key and not forfeit) a group by uid) b
   order by points desc,wins desc,games desc,nickname limit 50) t;
  return jsonb_build_object('season',season_key,'rows',answer);
 elsif op='history' then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into answer from (
   select code,case when host=u then guest_name else host_name end opponent,case when host=u then home_score else away_score end my_score,case when host=u then away_score else home_score end rival_score,
    case when winner is null then '和' when winner=u then '勝' else '敗' end outcome,innings,forfeit,season,finished_at
   from baseball_online.results where host=u or guest=u order by finished_at desc limit 50) t;
  return answer;
 elsif op='rank' then
  select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into answer from
   (select nickname,games,wins,losses,ties from baseball_online.ranking where games>0 order by wins desc, wins::numeric/games desc, games desc limit 50) x;
  return answer;
 elsif op='save_get' then
  select * into sv from baseball_online.saves where uid=u;
  if not found then return jsonb_build_object('revision',0); end if;
  return jsonb_build_object('revision',sv.revision,'payload',sv.payload,'updated_at',sv.updated_at);
 elsif op='save_put' then
  if jsonb_typeof(args->'payload') is distinct from 'object' or octet_length((args->'payload')::text)>262144 then raise exception '備份格式或大小不符'; end if;
  prev_rev:=(args->>'revision')::int;
  perform pg_advisory_xact_lock(hashtextextended(u::text||':baseball-save',0));
  select * into sv from baseball_online.saves where uid=u for update;
  if coalesce(sv.revision,0) is distinct from prev_rev then raise exception '備份版本已變更，請重新讀取'; end if;
  insert into baseball_online.saves(uid,payload,revision) values(u,args->'payload',prev_rev+1)
  on conflict(uid) do update set payload=excluded.payload,revision=excluded.revision,updated_at=now();
  return jsonb_build_object('revision',prev_rev+1);
 elsif op='resume' then
  select * into r from baseball_online.rooms where (host=u or guest=u) and status in ('waiting','playing') and updated_at>now()-interval '24 hours' order by updated_at desc limit 1;
  if not found then return null; end if;
 elsif op='create' then
  nick:=left(trim(coalesce(args->>'name','')),20);
  if nick='' then raise exception '請輸入暱稱'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text||':baseball-room',0));
  if exists(select 1 from baseball_online.rooms where (host=u or guest=u) and status in ('waiting','playing') and updated_at>now()-interval '24 hours') then raise exception '已有進行中的房間，請繼續或離開'; end if;
  if (select count(*) from baseball_online.rooms where host=u and created_at>now()-interval '1 hour')>=12 then raise exception '建立房間過於頻繁'; end if;
  i:=coalesce((args->>'innings')::int,3);if i not in (3,6,9) then raise exception '局數須為3、6或9';end if;
  selected:=case when args->>'advanced'='true' then baseball_online.team_snapshot(u,args->'team') else null end;
  insert into baseball_online.rooms(host,host_name,mode,advanced,max_innings,manual_field,manual_run,home_team)
  values(u,nick,case when args->>'mode'='3d' then '3d' else 'strategy' end,coalesce(args->>'advanced'='true',false),i,coalesce(args->>'field'='manual' and args->>'advanced'='true',false),coalesce(args->>'run'='manual' and args->>'advanced'='true',false),selected) returning * into r;
 elsif op='join' then
  nick:=left(trim(coalesce(args->>'name','')),20);
  if nick='' then raise exception '請輸入暱稱'; end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text||':baseball-room',0));
  select * into r from baseball_online.rooms where code=c and updated_at>now()-interval '24 hours' for update;
  if not found or r.host=u or r.status<>'waiting' or r.guest is not null then raise exception '房間不存在、已滿或不能加入自己'; end if;
  if exists(select 1 from baseball_online.rooms where (host=u or guest=u) and status in ('waiting','playing') and updated_at>now()-interval '24 hours') then raise exception '已有進行中的房間'; end if;
  if r.advanced and coalesce(args->>'advanced','false')<>'true' then raise exception '請更新至 v5.5 後加入';end if;
  selected:=case when r.advanced then baseball_online.team_snapshot(u,args->'team') else null end;
  update baseball_online.rooms set guest=u,guest_name=nick,away_team=selected,status='playing',rev=rev+1,last_result='開賽！客隊進攻',updated_at=now() where code=c returning * into r;
 else
  select * into r from baseball_online.rooms where code=c and (host=u or guest=u) and updated_at>now()-interval '24 hours' for update;
  if not found then raise exception '房間不存在或無權存取'; end if;
  if op='get' then null;
  elsif op='forfeit' then
   if r.rev is distinct from (args->>'rev')::int or r.status not in ('waiting','playing') then raise exception '房間狀態已變更'; end if;
   -- Waiting rooms can be cancelled; active games count as a forfeit.
   if r.status='waiting' then r.status:='cancelled';
   else r.status:='finished';r.winner:=case when r.host=u then r.guest else r.host end;finish_game:=true; end if;
   r.last_result:='玩家離開比賽';
  else
   if r.status<>'playing' or r.rev is distinct from (args->>'rev')::int then raise exception '房間狀態已變更'; end if;
   batter:=case when r.half=0 then r.guest else r.host end;
   pitcher:=case when r.half=0 then r.host else r.guest end;
   if r.advanced then
     bat_card:=case when r.half=0 then r.away_team->'hitters'->r.away_order else r.home_team->'hitters'->r.home_order end;
     pitch_card:=case when r.half=0 then r.home_team->'pitcher' else r.away_team->'pitcher' end;
   end if;
   if op='field_ready' then
     if not r.advanced or r.phase<>'field' or u<>pitcher or r.field_at is not null then raise exception '尚未輪到你接球';end if;
     r.field_at:=clock_timestamp()+interval '2.2 seconds';r.last_result:='準備接球';
   elsif op='catch' then
     if not r.advanced or r.phase<>'field' or u<>pitcher or r.field_at is null or clock_timestamp()<r.field_at then raise exception '尚未到接球時間';end if;
     field_err:=abs(extract(epoch from (clock_timestamp()-r.field_at))*1000-1090);
     r.field_grade:=case when field_err<=230 then 'PERFECT' when field_err<=480 then 'GOOD' else 'MISS' end;
     if r.field_grade='MISS' then hit:=1;outcome:='接球失誤';resolved:=true;
     elsif r.field_kind='fly' then advance_out:=true;outcome:='飛球接殺！';resolved:=true;
     else r.phase:='throw';r.field_at:=null;r.last_result:='接球成功・選擇傳球壘包';end if;
   elsif op='throw_ready' then
     if r.phase<>'throw' or u<>pitcher or r.field_at is not null then raise exception '尚未輪到你傳球';end if;
     i:=(args->>'base')::int;
     if i is null or i not between 1 and 4 or (i>=2 and (r.bases&((1<<(i-1))-1))<>((1<<(i-1))-1)) then raise exception '只能傳向可封殺的壘包';end if;
     r.field_target:=i;r.field_at:=clock_timestamp()+interval '2.2 seconds';r.last_result:='準備傳球';
   elsif op='field_throw' then
     if r.phase<>'throw' or u<>pitcher or r.field_at is null or clock_timestamp()<r.field_at then raise exception '尚未到傳球時間';end if;
     field_err:=abs(extract(epoch from (clock_timestamp()-r.field_at))*1000-1090);
     if field_err>480 then hit:=1;outcome:='傳球失誤';
     else
       force_base:=r.field_target;advance_out:=true;outcome:='封殺出局！';
       if force_base=2 and r.outs<2 and r.field_grade='PERFECT' and field_err<=230 then added_outs:=2;outcome:='雙殺！';end if;
     end if;resolved:=true;
   elsif op='field_auto' then
     if not r.advanced or r.phase not in ('field','throw') or u<>pitcher then raise exception '尚未輪到你守備';end if;
     if random()<.86 then advance_out:=true;outcome:='自動守備出局';else hit:=1;outcome:='自動守備失誤';end if;resolved:=true;
   elsif op='run' then
     if not r.advanced or r.phase<>'run' or u<>batter or r.run_base not in (2,3) then raise exception '尚未輪到你跑壘';end if;
     if args->>'choice'='hold' then outcome:='保守停壘';
     elsif args->>'choice'='advance' then
       i:=r.run_base;r.bases:=r.bases& ~(1<<(i-1));
       prob:=case when i=3 then .72 else .82 end;
       if random()<prob then
         if i=3 then run_count:=1;else r.bases:=r.bases|4;end if;outcome:='積極進壘成功！';
       else r.outs:=r.outs+1;outcome:='跑壘出局';end if;
     else raise exception '跑壘指令不正確';end if;
     resolved:=true;
   elsif op='pitch' then
    pitch:=args->>'pitch';zone:=(args->>'zone')::int;
    if u<>pitcher or r.phase<>'pitch' then raise exception '尚未輪到你投球'; end if;
    if pitch is null or pitch not in ('FF','SL','CH','CU') or zone is null or zone not between 0 and 9 then raise exception '球種或位置不正確'; end if;
    r.secret_pitch:=pitch;r.secret_zone:=zone;r.phase:='swing';r.pitch_at:=null;r.flight_ms:=case pitch when 'FF' then 1500 when 'SL' then 1660 when 'CH' then 1900 else 1810 end;r.last_timing:=null;r.last_result:='投手已出手，等待打者';
   elsif op='arm' then
    if r.mode<>'3d' or u<>batter or r.phase<>'swing' or r.pitch_at is not null then raise exception '尚未輪到你準備打擊'; end if;
    r.pitch_at:=clock_timestamp()+interval '2.6 seconds';r.last_result:='即將投球';
   elsif op='swing' then
    if u<>batter or r.phase<>'swing' then raise exception '尚未輪到你打擊'; end if;
    swing:=args->>'swing';guess:=(args->>'zone')::int;pitch:=args->>'pitch';
    if swing is null or swing not in ('contact','power','take') or guess is null or guess not between 1 and 9 or pitch is null or pitch not in ('FF','SL','CH','CU') then raise exception '打擊指令不正確'; end if;
    if r.mode='3d' then
      if r.pitch_at is null or clock_timestamp()<r.pitch_at then raise exception '球尚未出手'; end if;
      timing_error:=abs(extract(epoch from (clock_timestamp()-r.pitch_at))*1000-r.flight_ms*.90-90);
      if swing='take' then
        if clock_timestamp()<r.pitch_at+make_interval(secs=>r.flight_ms*.001*.90) then raise exception '來球尚未抵達'; end if;
        timing_grade:='選球';
      elsif timing_error<=170 then timing_grade:='PERFECT';
      elsif timing_error<=340 then timing_grade:='GOOD';
      else timing_grade:='MISS';end if;
      r.last_timing:=timing_grade;
    end if;
    r.last_pitch:=r.secret_pitch;r.last_zone:=r.secret_zone;
    resolved:=true;
    p:=random();
    if swing='take' then
      if r.secret_zone=0 then r.balls:=r.balls+1;outcome:='壞球';
      else r.strikes:=r.strikes+1;outcome:='好球'; end if;
    elsif r.secret_zone=0 or (r.mode='3d' and timing_grade='MISS') then
      r.strikes:=r.strikes+1;outcome:='揮空';
    else
      prob:=case when swing='power' then .20 else .34 end;
      if r.mode='3d' then
        prob:=prob+case when timing_grade='PERFECT' then .32 else .11 end;
      elsif pitch=r.secret_pitch then prob:=prob+.23; end if;
      if r.advanced then
        prob:=greatest(.08,least(.78,prob+(coalesce((bat_card->>'contact')::int,58)-58)*.0025+(coalesce((bat_card->>'level')::int,1)-1)*.012-(coalesce((pitch_card->>'rating')::int,72)-72)*.002-(coalesce((pitch_card->>'level')::int,1)-1)*.010));
      end if;
      if guess=r.secret_zone then prob:=prob+.24;
      elsif abs((guess-1)/3-(r.secret_zone-1)/3)+abs((guess-1)%3-(r.secret_zone-1)%3)=1 then prob:=prob+.10; end if;
      if r.advanced then prob:=least(.68,prob);end if;
      if p<prob then
        p:=random();hit:=case when p<greatest(.03,least(.36,(case when swing='power' then .28 else .08 end)+case when r.advanced then (coalesce((bat_card->>'power')::int,55)-55)*.002+(coalesce((bat_card->>'level')::int,1)-1)*.006 else 0 end)) then 4 when p<.38 then 2 when p<.41 then 3 else 1 end;
        outcome:=case hit when 4 then '全壘打！' when 3 then '三壘安打' when 2 then '二壘安打' else '一壘安打' end;
      elsif p<prob+.18 then r.strikes:=r.strikes+1;outcome:='揮空';
      elsif p<prob+.28 then r.strikes:=least(2,r.strikes+1);outcome:='界外球';
      else
        if r.advanced and r.manual_field then
          r.phase:='field';r.field_kind:=case when random()<.67 then 'ground' else 'fly' end;r.field_at:=null;r.field_grade:=null;r.field_target:=null;
          r.last_result:=case when r.field_kind='ground' then '滾地球・守備機會' else '飛球・守備機會' end;
          resolved:=false;
        else advance_out:=true;outcome:='打者出局';end if;
      end if;
    end if;
    r.secret_pitch:=null;r.secret_zone:=null;r.pitch_at:=null;
   else raise exception '不支援的操作';end if;
   if resolved then
    if r.strikes>=3 then advance_out:=true;outcome:='三振出局'; end if;
    if advance_out then
      r.outs:=least(3,r.outs+added_outs);r.balls:=0;r.strikes:=0;pa_done:=true;
      if force_base=2 then
        old_bases:=r.bases;
        -- Runner from first is forced out at second; any forced lead runners advance.
        r.bases:=case when added_outs=2 then 0 else 1 end;
        if (old_bases&2)<>0 then
          r.bases:=r.bases|4;
          if (old_bases&4)<>0 and r.outs<3 then run_count:=1;end if;
        elsif (old_bases&4)<>0 then r.bases:=r.bases|4;end if;
      elsif force_base=3 then
        old_bases:=r.bases;r.bases:=3;
        if (old_bases&4)<>0 and r.outs<3 then run_count:=1;end if;
      elsif force_base=4 then r.bases:=7;
      end if;
    elsif r.balls>=4 then
      outcome:='四壞保送';pa_done:=true;
      if (r.bases&1)=0 then r.bases:=r.bases|1;
      elsif (r.bases&2)=0 then r.bases:=r.bases|2;
      elsif (r.bases&4)=0 then r.bases:=r.bases|4;
      else run_count:=1;end if;
      r.balls:=0;r.strikes:=0;
    elsif hit>0 then
      pa_done:=true;old_bases:=r.bases;r.bases:=0;
      for i in 1..3 loop
        if (old_bases&(1<<(i-1)))<>0 then dest:=i+hit;
          if dest>=4 then run_count:=run_count+1;else r.bases:=r.bases|(1<<(dest-1));end if;
        end if;
      end loop;
      if hit=4 then run_count:=run_count+1;else r.bases:=r.bases|(1<<(hit-1));end if;
      r.balls:=0;r.strikes:=0;
    end if;
    if pa_done then
      if r.half=0 then r.away_order:=(r.away_order+1)%9;else r.home_order:=(r.home_order+1)%9;end if;
    end if;
    if r.half=0 then r.away_score:=r.away_score+run_count;else r.home_score:=r.home_score+run_count;end if;
    r.last_result:=outcome||case when run_count>0 then '・'||run_count||' 分' else '' end;
    if r.inning=r.max_innings and r.half=1 and r.home_score>r.away_score then finish_game:=true;
    elsif r.outs>=3 then
      if r.inning=r.max_innings and (r.half=1 or r.home_score>r.away_score) then finish_game:=true;
      else r.half:=1-r.half;if r.half=0 then r.inning:=r.inning+1;end if;r.outs:=0;r.bases:=0;r.balls:=0;r.strikes:=0;end if;
    end if;
    r.phase:='pitch';r.secret_pitch:=null;r.secret_zone:=null;r.pitch_at:=null;r.field_at:=null;r.field_target:=null;r.field_kind:=null;r.run_base:=null;
    if not finish_game and r.advanced and r.manual_run and hit in (1,2) and (r.bases&6)<>0 then
      r.run_base:=case when (r.bases&4)<>0 then 3 else 2 end;r.phase:='run';r.last_result:=r.last_result||'・是否積極進壘？';
    end if;
    if finish_game then r.status:='finished';r.winner:=case when r.home_score>r.away_score then r.host when r.away_score>r.home_score then r.guest else null end; end if;
   end if;
  end if;
  if op<>'get' then
    r.rev:=r.rev+1;r.updated_at:=now();
    update baseball_online.rooms set status=r.status,rev=r.rev,inning=r.inning,half=r.half,outs=r.outs,balls=r.balls,strikes=r.strikes,bases=r.bases,home_score=r.home_score,away_score=r.away_score,phase=r.phase,secret_pitch=r.secret_pitch,secret_zone=r.secret_zone,last_result=r.last_result,last_pitch=r.last_pitch,last_zone=r.last_zone,winner=r.winner,updated_at=r.updated_at,pitch_at=r.pitch_at,flight_ms=r.flight_ms,last_timing=r.last_timing,home_order=r.home_order,away_order=r.away_order,field_kind=r.field_kind,field_at=r.field_at,field_target=r.field_target,field_grade=r.field_grade,run_base=r.run_base where code=r.code;
    if finish_game then
      insert into baseball_online.results(code,host,guest,host_name,guest_name,home_score,away_score,winner,innings,forfeit,season)
       values(r.code,r.host,r.guest,r.host_name,r.guest_name,r.home_score,r.away_score,r.winner,r.max_innings,op='forfeit',season_key)
       on conflict(code) do nothing;
      if r.advanced and op<>'forfeit' then
       reward:=not exists(select 1 from baseball_online.results x where x.code<>r.code and not x.forfeit and ((x.host=r.host and x.guest=r.guest) or (x.host=r.guest and x.guest=r.host)) and timezone('Asia/Taipei',x.finished_at)::date=timezone('Asia/Taipei',now())::date);
       if reward then insert into baseball_online.progress(uid,xp) values(r.host,30),(r.guest,30) on conflict(uid) do update set xp=baseball_online.progress.xp+30;end if;
      end if;
      insert into baseball_online.ranking(uid,nickname,games,wins,losses,ties)
      values(r.host,r.host_name,1,case when r.winner=r.host then 1 else 0 end,case when r.winner=r.guest then 1 else 0 end,case when r.winner is null then 1 else 0 end),
            (r.guest,r.guest_name,1,case when r.winner=r.guest then 1 else 0 end,case when r.winner=r.host then 1 else 0 end,case when r.winner is null then 1 else 0 end)
      on conflict(uid) do update set nickname=excluded.nickname,games=baseball_online.ranking.games+1,wins=baseball_online.ranking.wins+excluded.wins,losses=baseball_online.ranking.losses+excluded.losses,ties=baseball_online.ranking.ties+excluded.ties;
    end if;
  end if;
 end if;
 return (to_jsonb(r)-'host'-'guest'-'winner'-'secret_pitch'-'secret_zone')||jsonb_build_object('me',case when r.host=u then 'home' else 'away' end,'winner_side',case when r.winner=r.host then 'home' when r.winner=r.guest then 'away' else null end,'server_now',clock_timestamp(),'live_pitch',case when r.mode='3d' and r.status='playing' and r.pitch_at is not null then r.secret_pitch else null end,'live_zone',case when r.mode='3d' and r.status='playing' and r.pitch_at is not null then r.secret_zone else null end);
end; $function$
;
