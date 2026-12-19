-- Allow a verified member to see their own first upsert before contributor registration is visible to the statement snapshot.
alter policy shared_select on public.pairing_deck_scouts
 using (private.pairing_is_member((select auth.uid())) and (user_id=(select auth.uid()) or private.pairing_is_contributor(user_id)));
alter policy shared_select on public.pairing_deck_pair_observations
 using (private.pairing_is_member((select auth.uid())) and (user_id=(select auth.uid()) or private.pairing_is_contributor(user_id)));
