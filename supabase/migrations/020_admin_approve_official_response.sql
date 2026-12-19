-- =============================================================================
-- 020_admin_approve_official_response.sql
-- 管理画面の「公式回答を承認」を、管理者だけが実行できる RPC に移す
-- ＋ 一般ユーザーが自分の users.role を書き換えられる穴を塞ぐ
--
-- 背景:
--   1. AdminPage はクライアント（authenticated）から facilities を UPDATE していたが、
--      facilities の UPDATE ポリシーは service_role 限定（001）のため、RLS で 0 行更新に
--      なりエラーも出ずに失敗していた（official_facility_responses 側だけ approved になる）。
--      2026-12-19 時点の本番では official_facility_responses は 0 件で、取りこぼしはない。
--   2. users には users_update_own（本人の行を UPDATE 可）があり、authenticated に
--      テーブル単位の UPDATE 権限があるため、本人が role を 'admin' に変更できてしまう。
--      管理者判定（users.role = 'admin'）を使う全ポリシー（006/007/011/014）と、
--      下の RPC の管理者チェックの前提が崩れるので、ここで塞ぐ。
--      2026-12-19 時点の本番の admin は 1 名（最初に作成されたアカウント）のみ。
--
-- 方針:
--   - facilities の RLS ポリシーは変更しない（一般ユーザー・管理者とも直接 UPDATE 不可のまま）。
--   - 承認は SECURITY DEFINER 関数で行い、関数内で管理者チェックをする。
--     更新するのは facilities の official_* 4 列だけ。
--   - users.role の変更は service_role / DB 管理者（postgres 等）からのみ許可する。
-- =============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. users.role の自己昇格を防ぐ
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_user_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role
     AND coalesce(auth.role(), '') <> 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'users.role can only be changed by service_role'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_prevent_role_change ON users;
CREATE TRIGGER users_prevent_role_change
  BEFORE UPDATE OF role ON users
  FOR EACH ROW
  EXECUTE FUNCTION prevent_user_role_change();

-- ----------------------------------------------------------------------------
-- 2. 管理者判定（RPC 内で使用）
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_admin() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. 公式回答の承認 RPC
--    回答を approved にし、対象施設の official_* 列に反映する（1 トランザクション）。
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION admin_approve_official_response(
  p_response_id uuid,
  p_facility_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_resp official_facility_responses%ROWTYPE;
  v_now  timestamptz := now();
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_resp
  FROM official_facility_responses
  WHERE id = p_response_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'official response % not found', p_response_id USING ERRCODE = 'P0002';
  END IF;

  IF v_resp.review_status <> 'pending' THEN
    RAISE EXCEPTION 'official response % is already %', p_response_id, v_resp.review_status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE facilities
  SET official_tattoo_policy        = v_resp.policy,
      official_conditions           = v_resp.conditions,
      official_guidance_text        = v_resp.guidance_text,
      official_response_verified_at = v_now
  WHERE id = p_facility_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'facility % not found', p_facility_id USING ERRCODE = 'P0002';
  END IF;

  UPDATE official_facility_responses
  SET facility_id   = p_facility_id,
      review_status = 'approved',
      reviewed_at   = v_now
  WHERE id = p_response_id;
END;
$$;

REVOKE ALL ON FUNCTION admin_approve_official_response(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_approve_official_response(uuid, uuid) TO authenticated;

COMMENT ON FUNCTION admin_approve_official_response(uuid, uuid) IS
  '管理者（users.role = admin）専用。公式回答を承認し facilities.official_* に反映する。';

COMMIT;

-- =============================================================================
-- 適用後の確認（読み取りのみ）
--   SELECT has_function_privilege('anon', 'admin_approve_official_response(uuid,uuid)', 'EXECUTE');  -- false
--   SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND NOT tgisinternal;   -- users_prevent_role_change
--
-- 戻し方:
--   DROP FUNCTION IF EXISTS admin_approve_official_response(uuid, uuid);
--   DROP FUNCTION IF EXISTS is_admin();
--   DROP TRIGGER IF EXISTS users_prevent_role_change ON users;
--   DROP FUNCTION IF EXISTS prevent_user_role_change();
-- =============================================================================
