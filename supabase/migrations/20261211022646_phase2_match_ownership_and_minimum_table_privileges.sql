alter policy match_games_select_own on public.match_games to authenticated using ((select auth.uid())=user_id);
alter policy match_games_delete_own on public.match_games to authenticated using ((select auth.uid())=user_id);
alter policy match_games_insert_own on public.match_games to authenticated with check ((select auth.uid())=user_id and exists(select 1 from public.matches m where m.id=match_games.match_id and m.user_id=(select auth.uid())));
alter policy match_games_update_own on public.match_games to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id and exists(select 1 from public.matches m where m.id=match_games.match_id and m.user_id=(select auth.uid())));
revoke all on table public.decks,public.events,public.matches,public.match_games,public.environments,public.opponent_deck_history,public.pairing_deck_catalog,public.pairing_deck_scouts,public.player_attention_marks,public.push_subscriptions,public.pairing_watches from anon;
revoke truncate, references, trigger on all tables in schema public from anon,authenticated;
revoke all on table public.pairing_watches from authenticated;
