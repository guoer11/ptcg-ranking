-- Authorized guests may append to the canonical shared catalog; only admins can rename/delete.
create unique index pairing_deck_catalog_owner_normalized_name_uidx on public.pairing_deck_catalog(user_id,lower(btrim(name)));
create function private.pairing_catalog_append_owner() returns trigger
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); owner_id uuid; owners integer;
begin
 if uid is null then return new; end if;
 if not private.pairing_is_member(uid) or new.user_id is distinct from uid then
   raise exception '牌組清單新增僅限授權帳號' using errcode='42501';
 end if;
 new.name:=btrim(new.name);
 if new.name is null or char_length(new.name) not between 1 and 40 then
   raise exception '請輸入 1 至 40 字的牌組名稱';
 end if;
 if private.pairing_is_admin(uid) then return new; end if;
 select count(*), (array_agg(a.user_id))[1] into owners,owner_id from private.player_identity_authorized_users a;
 if owners<>1 then raise exception '共用牌組清單管理者設定異常'; end if;
 new.user_id:=owner_id;
 select coalesce(max(c.sort_order)+1,0) into new.sort_order from public.pairing_deck_catalog c where c.user_id=owner_id;
 new.created_at:=now();
 return new;
end $$;
revoke all on function private.pairing_catalog_append_owner() from public,anon,authenticated;
create trigger pairing_catalog_append_owner before insert on public.pairing_deck_catalog
for each row execute function private.pairing_catalog_append_owner();
alter policy "pairing deck catalog select own" on public.pairing_deck_catalog
 using ((select auth.uid())=user_id and private.pairing_is_admin((select auth.uid())));
alter policy "pairing deck catalog insert own" on public.pairing_deck_catalog
 with check ((select auth.uid())=user_id and private.pairing_is_admin((select auth.uid())));
alter policy "pairing deck catalog update own" on public.pairing_deck_catalog
 using ((select auth.uid())=user_id and private.pairing_is_admin((select auth.uid())))
 with check ((select auth.uid())=user_id and private.pairing_is_admin((select auth.uid())));
alter policy "pairing deck catalog delete own" on public.pairing_deck_catalog
 using ((select auth.uid())=user_id and private.pairing_is_admin((select auth.uid())));
create policy shared_catalog_append on public.pairing_deck_catalog for insert to authenticated
 with check (private.pairing_is_member((select auth.uid())) and private.pairing_is_admin(user_id));
