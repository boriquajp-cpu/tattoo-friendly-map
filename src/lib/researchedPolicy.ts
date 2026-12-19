import type { ResearchedPolicy } from '../types';

/** facilities 行のうち researched_policy_* 列だけを表す（Supabase の行は型なしで返るため） */
interface ResearchedPolicyRow {
  researched_policy_type?: string | null;
  researched_policy_note_ja?: string | null;
  researched_policy_note_zh_tw?: string | null;
  researched_policy_note_en?: string | null;
  researched_policy_source_url?: string | null;
  researched_policy_checked_on?: string | null;
}

/**
 * DB 行から「運営調べの公開情報」を取り出す。
 * 列が存在しない（019 未適用）・null・不正値の場合は undefined を返し、画面には何も出さない。
 */
export function toResearchedPolicy(row: ResearchedPolicyRow): ResearchedPolicy | undefined {
  const type = row.researched_policy_type;
  if (type !== 'allowed' && type !== 'conditional') return undefined;
  const url = row.researched_policy_source_url;
  // 出典はリンクとして描画するので http(s) 以外は受け付けない（DB の CHECK 制約と二重化）
  if (!url || !/^https?:\/\//i.test(url)) return undefined;
  if (!row.researched_policy_checked_on) return undefined;
  return {
    type,
    note_ja: row.researched_policy_note_ja ?? undefined,
    note_zh_tw: row.researched_policy_note_zh_tw ?? undefined,
    note_en: row.researched_policy_note_en ?? undefined,
    source_url: url,
    checked_on: row.researched_policy_checked_on,
  };
}

/**
 * 表示言語に合う条件説明を返す。ko は英語、未設定の言語は ja → en の順にフォールバック。
 */
export function researchedPolicyNote(policy: ResearchedPolicy, i18nLanguage: string): string | undefined {
  if (i18nLanguage === 'zh-TW') return policy.note_zh_tw ?? policy.note_en ?? policy.note_ja;
  if (i18nLanguage === 'ja') return policy.note_ja ?? policy.note_en;
  return policy.note_en ?? policy.note_ja;
}
