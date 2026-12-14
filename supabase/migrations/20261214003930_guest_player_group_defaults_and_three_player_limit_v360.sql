ALTER TABLE public.pairing_guest_grants ADD COLUMN default_player_id text, ADD COLUMN default_group text;
ALTER TABLE public.pairing_guest_grants ADD CONSTRAINT pairing_guest_default_player_check CHECK (default_player_id IS NULL OR default_player_id ~ '^tw[0-9]{1,16}$'), ADD CONSTRAINT pairing_guest_default_group_check CHECK (default_group IS NULL OR default_group IN ('Junior','Senior','Master'));
ALTER TABLE public.pairing_watches ADD CONSTRAINT pairing_watches_three_player_limit CHECK (player_ids IS NULL OR cardinality(player_ids) <= 3);
CREATE OR REPLACE FUNCTION public.pairing_my_guest_defaults()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT jsonb_build_object('player_id',g.default_player_id,'group',g.default_group)
 FROM public.pairing_guest_grants g WHERE auth.uid() IS NOT NULL AND g.active AND g.email=private.pairing_guest_email(auth.uid())), '{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION public.pairing_my_guest_defaults() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pairing_my_guest_defaults() TO authenticated;
