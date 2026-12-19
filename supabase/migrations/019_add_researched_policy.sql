-- =============================================================================
-- 019_add_researched_policy.sql
-- タトゥーフレンドリー施設マップ - 運営が調べた「公開情報」の方針カラム
--
-- 運営（施設データ担当）が施設の公式サイト・自治体/観光協会の公式サイトなど
-- 公開されている情報で確認したタトゥー方針を保持する。
--
-- 以下とは出所が異なるため、混ぜずに別カラムで持つ:
--   - official_tattoo_policy 系（011）: 施設がアンケートで直接回答した一次情報
--   - reports / facility_stats         : ユーザーの体験報告とその集計
--
-- 方針区分は「全面OK」「条件付きOK」の2値のみ。NG 区分は作らない
-- （施設の「入れない」断定は名誉毀損リスクがあるため、公開情報で不可と
--   書かれている施設はそもそも掲載候補にしない運用）。
--
-- facility_stats（集計）には一切影響しない。集計は reports のトリガー
-- （003 の trigger_refresh_facility_stats）のみで更新され、本カラムは参照しない。
--
-- RLS: facilities の既存ポリシー（001）で足りる。
--   - SELECT: facilities_select_all（USING true）→ anon/authenticated とも読み取り可
--   - INSERT/UPDATE/DELETE: service_role のみ → クライアントからは書き込み不可のまま
--   新しいポリシーは追加しない。
-- =============================================================================

ALTER TABLE facilities
  ADD COLUMN researched_policy_type        text,
  ADD COLUMN researched_policy_note_ja     text,
  ADD COLUMN researched_policy_note_zh_tw  text,
  ADD COLUMN researched_policy_note_en     text,
  ADD COLUMN researched_policy_source_url  text,
  ADD COLUMN researched_policy_checked_on  date;

-- 区分は2値のみ（NG 区分なし）
ALTER TABLE facilities
  ADD CONSTRAINT facilities_researched_policy_type_check
  CHECK (researched_policy_type IS NULL OR researched_policy_type IN ('allowed', 'conditional'));

-- 区分を入れるときは、根拠（出典URL・確認日）を必ず一緒に入れる
ALTER TABLE facilities
  ADD CONSTRAINT facilities_researched_policy_evidence_check
  CHECK (
    researched_policy_type IS NULL
    OR (researched_policy_source_url IS NOT NULL AND researched_policy_checked_on IS NOT NULL)
  );

-- 出典は http(s) のURLのみ（javascript: 等をリンクとして描画しないため）
ALTER TABLE facilities
  ADD CONSTRAINT facilities_researched_policy_source_url_check
  CHECK (researched_policy_source_url IS NULL OR researched_policy_source_url ~* '^https?://');

COMMENT ON COLUMN facilities.researched_policy_type IS
  '運営が公開情報（施設・自治体等の公式サイト）で確認したタトゥー方針。allowed=全面OK / conditional=条件付きOK。NG区分は持たない。施設からの直接回答（official_*）やユーザー報告集計（facility_stats）とは別物。';
COMMENT ON COLUMN facilities.researched_policy_note_ja IS '運営調べの条件・補足（日本語・短文）';
COMMENT ON COLUMN facilities.researched_policy_note_zh_tw IS '運営調べの条件・補足（繁體中文・短文）';
COMMENT ON COLUMN facilities.researched_policy_note_en IS '運営調べの条件・補足（英語・短文）';
COMMENT ON COLUMN facilities.researched_policy_source_url IS '根拠とした公開情報のURL';
COMMENT ON COLUMN facilities.researched_policy_checked_on IS '運営が出典を確認した日';

-- -----------------------------------------------------------------------------
-- 戻し方（必要な場合のみ手動で実行）
-- ALTER TABLE facilities
--   DROP CONSTRAINT IF EXISTS facilities_researched_policy_source_url_check,
--   DROP CONSTRAINT IF EXISTS facilities_researched_policy_evidence_check,
--   DROP CONSTRAINT IF EXISTS facilities_researched_policy_type_check,
--   DROP COLUMN IF EXISTS researched_policy_checked_on,
--   DROP COLUMN IF EXISTS researched_policy_source_url,
--   DROP COLUMN IF EXISTS researched_policy_note_en,
--   DROP COLUMN IF EXISTS researched_policy_note_zh_tw,
--   DROP COLUMN IF EXISTS researched_policy_note_ja,
--   DROP COLUMN IF EXISTS researched_policy_type;
-- -----------------------------------------------------------------------------
