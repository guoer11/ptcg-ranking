create table public.ranking_community_decks(
tid text not null check(tid ~ '^[0-9]+$'), player_id text not null check(player_id ~ '^tw[0-9]{1,16}$'), event_date date not null, title text not null, deck_name text not null check(length(deck_name) between 1 and 100), code text check(code ~ '^[A-Za-z0-9]{6}-[A-Za-z0-9]{6}-[A-Za-z0-9]{6}$'), picture text check(length(picture)<=2000000 and picture like 'data:image/jpeg;base64,%'), source text not null, link text, shared boolean not null default false, primary key(tid,player_id),check(code is not null or picture is not null));
create index ranking_community_history on public.ranking_community_decks(player_id,event_date desc);
alter table public.ranking_community_decks enable row level security;
revoke all on public.ranking_community_decks from public,anon,authenticated;
grant select,insert,update,delete on public.ranking_community_decks to authenticated;
create policy manage on public.ranking_community_decks for all to authenticated using ((select private.pairing_is_admin(auth.uid()))) with check ((select private.pairing_is_admin(auth.uid())));
create policy shared_read on public.ranking_community_decks for select to authenticated using (shared and (select private.pairing_is_member(auth.uid())));