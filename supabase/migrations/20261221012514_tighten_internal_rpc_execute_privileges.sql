-- Tighten client execution for internal PTCG RPC helpers.
-- Browser push clients obtain the public VAPID key through the ptcg-push Edge Function.
REVOKE EXECUTE ON FUNCTION public.get_push_vapid_public_key() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_push_vapid_public_key() TO service_role;
COMMENT ON FUNCTION public.get_push_vapid_public_key() IS
  'Internal Edge Function helper. Browser clients obtain the public VAPID key through ptcg-push; only service_role may execute this RPC.';

-- Token validation is an internal helper, not a client-facing API.
REVOKE EXECUTE ON FUNCTION public.validate_push_sync_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validate_push_sync_token(text) TO service_role;
COMMENT ON FUNCTION public.validate_push_sync_token(text) IS
  'Internal identity-sync token validator. Only service_role may execute this helper.';

-- The identity sync script intentionally uses the publishable key plus a
-- high-entropy token derived from PLAYER_IDENTITY_PRIVATE_KEY. Keep anon for
-- that server-side script, but remove unnecessary authenticated execution.
REVOKE EXECUTE ON FUNCTION public.sync_player_identities(jsonb, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_player_identities(jsonb, text) FROM PUBLIC;
COMMENT ON FUNCTION public.sync_player_identities(jsonb, text) IS
  'Intentionally callable by anon for sync_identity_supabase.py using the publishable key and a high-entropy token derived from PLAYER_IDENTITY_PRIVATE_KEY; authenticated users do not need direct execution.';
