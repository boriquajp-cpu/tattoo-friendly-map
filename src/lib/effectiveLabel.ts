import type { FacilityWithStats, OfficialTattooPolicy, SummaryLabel } from '../types';

/**
 * 表示用ラベルの根拠。
 * - `official`   : 施設からの公式回答（official_tattoo_policy, 011）
 * - `reports`    : ユーザー報告の集計（facility_stats.summary_label）
 * - `researched` : 運営調べの公開情報（researched_policy_*, 019）
 * - `none`       : 根拠なし
 */
export type LabelSource = 'official' | 'reports' | 'researched' | 'none';

export interface EffectiveLabel {
  readonly label: SummaryLabel;
  readonly source: LabelSource;
}

/**
 * 施設の公式回答 → 表示ラベル。
 * private_only（貸切風呂・個室のみ可）は「条件付きで入れる」として conditional 扱い。
 * not_allowed は施設自身の回答なのでそのまま low。
 */
const OFFICIAL_TO_LABEL: Record<OfficialTattooPolicy, SummaryLabel> = {
  allowed: 'high',
  conditional: 'conditional',
  private_only: 'conditional',
  not_allowed: 'low',
};

/** DB 行の official_tattoo_policy を型付きで取り出す（null・不正値は undefined） */
export function toOfficialPolicy(value: unknown): OfficialTattooPolicy | undefined {
  return typeof value === 'string' && value in OFFICIAL_TO_LABEL
    ? (value as OfficialTattooPolicy)
    : undefined;
}

/**
 * 地図ピン・一覧バッジ・ラベル絞り込みで使う「実効ラベル」。根拠の強い順に採用する:
 * 1. 施設からの公式回答
 * 2. ユーザー報告の集計（no_data 以外）
 * 3. 運営調べの公開情報（allowed → high、conditional → conditional）
 * 4. どれもなければ no_data
 *
 * 施設詳細の「ユーザーの報告」集計表示には使わない（報告の集計はそのまま見せる）。
 */
export function getEffectiveLabel(
  facility: Pick<FacilityWithStats, 'official_tattoo_policy' | 'stats' | 'researched_policy'>,
): EffectiveLabel {
  if (facility.official_tattoo_policy) {
    const label = OFFICIAL_TO_LABEL[facility.official_tattoo_policy];
    if (label) return { label, source: 'official' };
  }
  const reported = facility.stats?.summary_label;
  if (reported && reported !== 'no_data') {
    return { label: reported, source: 'reports' };
  }
  if (facility.researched_policy) {
    return {
      label: facility.researched_policy.type === 'allowed' ? 'high' : 'conditional',
      source: 'researched',
    };
  }
  return { label: 'no_data', source: 'none' };
}
