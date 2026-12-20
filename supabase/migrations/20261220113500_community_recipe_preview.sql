create table private.community_recipe_cache(code text primary key, request_id bigint, requested_at timestamptz default now(), cards jsonb);
revoke all on private.community_recipe_cache from public,anon,authenticated;
create function private.read_community_recipe(p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare rec private.community_recipe_cache; html text; items jsonb; total int;
begin
 if p_code is null or p_code !~ '^[A-Za-z0-9]{6}-[A-Za-z0-9]{6}-[A-Za-z0-9]{6}$' or not (coalesce(private.pairing_is_admin(auth.uid()),false) or (coalesce(private.pairing_is_member(auth.uid()),false) and exists(select 1 from public.ranking_community_decks where code=p_code and shared))) then raise exception 'denied'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_code,12345));
 select * into rec from private.community_recipe_cache where code=p_code;
 if rec.cards is not null then return rec.cards; end if;
 if rec.request_id is not null then
 select content into html from net._http_response where id=rec.request_id and status_code=200;
 if html is not null then
 select jsonb_agg(jsonb_build_array(m[1],m[2]::int)),sum(m[2]::int) into items,total from regexp_matches(html,'data-original="https://asia[.]pokemon-card[.]com/tw/card-img/([a-zA-Z0-9_-]+[.]png)"[^>]*>\s*<p class="count">([0-9]+)</p>','g') m;
 if total=60 then update private.community_recipe_cache set cards=items where code=p_code;return items;end if;
 end if;
 end if;
 if rec.request_id is null or rec.requested_at<now()-interval '1 minute' then
 insert into private.community_recipe_cache(code,request_id) values(p_code,net.http_get('https://asia.pokemon-card.com/tw/deck-build/recipe/'||p_code||'/',timeout_milliseconds:=12000)) on conflict(code) do update set request_id=excluded.request_id,requested_at=now();
 end if;
 return null;
end $$;
create function public.community_recipe_cards(p_code text) returns jsonb language sql security invoker set search_path='' as $$select private.read_community_recipe(p_code)$$;
revoke all on function private.read_community_recipe(text), public.community_recipe_cards(text) from public,anon;
grant execute on function private.read_community_recipe(text),public.community_recipe_cards(text) to authenticated;
create or replace function public.community_recipe_cards(p_code text) returns jsonb language sql security invoker set search_path='' return private.read_community_recipe(p_code);