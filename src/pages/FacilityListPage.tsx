import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { supabase } from '../lib/supabase';
import { translateFacilities } from '../lib/facilityTranslation';
import FacilityCard from '../components/FacilityCard/FacilityCard';
import HeartIcon from '../components/HeartIcon/HeartIcon';
import FacilityRequestModal from '../components/FacilityRequestModal/FacilityRequestModal';
import { useFavorites } from '../hooks/useFavorites';
import { useRecentlyViewed } from '../hooks/useRecentlyViewed';
import { saveFacilitiesCache, loadFacilitiesCache } from '../lib/offlineCache';
import type { FacilityCategory, FacilityWithStats, SummaryLabel } from '../types';
import { toResearchedPolicy } from '../lib/researchedPolicy';
import { getEffectiveLabel, toOfficialPolicy } from '../lib/effectiveLabel';
import { c } from '../theme';

const ALL_CATEGORIES: FacilityCategory[] = ['onsen', 'gym_pool', 'outdoor'];
const ALL_LABELS: SummaryLabel[] = ['high', 'conditional', 'mixed', 'low', 'no_data'];

const REGION_ORDER = [
  'hokkaido', 'tohoku', 'kanto', 'chubu', 'kinki', 'chugoku', 'shikoku', 'kyushu_okinawa', 'other',
] as const;
type RegionKey = typeof REGION_ORDER[number];

const PREFECTURE_TO_REGION: Record<string, RegionKey> = {
  '北海道': 'hokkaido',
  '青森県': 'tohoku', '岩手県': 'tohoku', '宮城県': 'tohoku', '秋田県': 'tohoku', '山形県': 'tohoku', '福島県': 'tohoku',
  '茨城県': 'kanto', '栃木県': 'kanto', '群馬県': 'kanto', '埼玉県': 'kanto', '千葉県': 'kanto', '東京都': 'kanto', '神奈川県': 'kanto',
  '新潟県': 'chubu', '富山県': 'chubu', '石川県': 'chubu', '福井県': 'chubu', '山梨県': 'chubu', '長野県': 'chubu', '岐阜県': 'chubu', '静岡県': 'chubu', '愛知県': 'chubu',
  '三重県': 'kinki', '滋賀県': 'kinki', '京都府': 'kinki', '大阪府': 'kinki', '兵庫県': 'kinki', '奈良県': 'kinki', '和歌山県': 'kinki',
  '鳥取県': 'chugoku', '島根県': 'chugoku', '岡山県': 'chugoku', '広島県': 'chugoku', '山口県': 'chugoku',
  '徳島県': 'shikoku', '香川県': 'shikoku', '愛媛県': 'shikoku', '高知県': 'shikoku',
  '福岡県': 'kyushu_okinawa', '佐賀県': 'kyushu_okinawa', '長崎県': 'kyushu_okinawa', '熊本県': 'kyushu_okinawa', '大分県': 'kyushu_okinawa', '宮崎県': 'kyushu_okinawa', '鹿児島県': 'kyushu_okinawa', '沖縄県': 'kyushu_okinawa',
};

// 「県」「都」「府」等の1文字が地名の一部（大分県別府市の「府」、京都府京都市の「都」など）に
// 現れることがあり、正規表現での抽出では誤爆するため、既知の47都道府県との完全一致でのみ判定する
const getPrefecture = (address: string): string =>
  Object.keys(PREFECTURE_TO_REGION).find((pref) => address.startsWith(pref)) ?? '';

// 一覧のフィルターチップを多言語表示するための都道府県→キー変換
// （フィルタリング自体は日本語の都道府県名を値として使い続ける）
const PREFECTURE_KEY: Record<string, string> = {
  '北海道': 'hokkaido', '青森県': 'aomori', '岩手県': 'iwate', '宮城県': 'miyagi', '秋田県': 'akita', '山形県': 'yamagata', '福島県': 'fukushima',
  '茨城県': 'ibaraki', '栃木県': 'tochigi', '群馬県': 'gunma', '埼玉県': 'saitama', '千葉県': 'chiba', '東京都': 'tokyo', '神奈川県': 'kanagawa',
  '新潟県': 'niigata', '富山県': 'toyama', '石川県': 'ishikawa', '福井県': 'fukui', '山梨県': 'yamanashi', '長野県': 'nagano', '岐阜県': 'gifu', '静岡県': 'shizuoka', '愛知県': 'aichi',
  '三重県': 'mie', '滋賀県': 'shiga', '京都府': 'kyoto', '大阪府': 'osaka', '兵庫県': 'hyogo', '奈良県': 'nara', '和歌山県': 'wakayama',
  '鳥取県': 'tottori', '島根県': 'shimane', '岡山県': 'okayama', '広島県': 'hiroshima', '山口県': 'yamaguchi',
  '徳島県': 'tokushima', '香川県': 'kagawa', '愛媛県': 'ehime', '高知県': 'kochi',
  '福岡県': 'fukuoka', '佐賀県': 'saga', '長崎県': 'nagasaki', '熊本県': 'kumamoto', '大分県': 'oita', '宮崎県': 'miyazaki', '鹿児島県': 'kagoshima', '沖縄県': 'okinawa',
};

const getRegion = (prefecture: string): RegionKey => PREFECTURE_TO_REGION[prefecture] ?? 'other';

export default function FacilityListPage() {
  const { t, i18n } = useTranslation();

  const navigate = useNavigate();
  const { isFavorite, toggle } = useFavorites();
  const { items: recentItems } = useRecentlyViewed();
  const [facilities, setFacilities] = useState<FacilityWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState(() => sessionStorage.getItem('list_search') ?? '');
  const [activeCategories, setActiveCategories] = useState<Set<FacilityCategory>>(() => {
    try { return new Set(JSON.parse(sessionStorage.getItem('list_categories') ?? '[]') as FacilityCategory[]); }
    catch { return new Set(); }
  });
  const [activeLabels, setActiveLabels] = useState<Set<SummaryLabel>>(() => {
    try { return new Set(JSON.parse(sessionStorage.getItem('list_labels') ?? '[]') as SummaryLabel[]); }
    catch { return new Set(); }
  });
  const [activePrefecture, setActivePrefecture] = useState(() => sessionStorage.getItem('list_prefecture') ?? '');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [sortByDistance, setSortByDistance] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [offlineSavedAt, setOfflineSavedAt] = useState<number | null>(null);

  // フィルター状態をsessionStorageに保持
  useEffect(() => { sessionStorage.setItem('list_search', searchText); }, [searchText]);
  useEffect(() => { sessionStorage.setItem('list_categories', JSON.stringify([...activeCategories])); }, [activeCategories]);
  useEffect(() => { sessionStorage.setItem('list_labels', JSON.stringify([...activeLabels])); }, [activeLabels]);
  useEffect(() => { sessionStorage.setItem('list_prefecture', activePrefecture); }, [activePrefecture]);

  useEffect(() => {
    const fetchFacilities = async () => {
      setLoading(true);
      const applyOfflineCache = () => {
        const cached = loadFacilitiesCache();
        if (cached) {
          setFacilities(cached.data);
          setIsOffline(true);
          setOfflineSavedAt(cached.savedAt);
        }
        setLoading(false);
      };

      let result;
      try {
        result = await supabase
          .from('facilities')
          .select('*, facility_stats(*)')
          .order('name_ja', { ascending: true });
      } catch {
        applyOfflineCache();
        return;
      }

      const { data, error } = result;
      if (error) {
        console.error('施設データ取得エラー:', error);
        applyOfflineCache();
        return;
      }
      setIsOffline(false);

      const lang = i18n.language === 'zh-TW' ? 'zh_tw' : 'ja';
      const mapped: FacilityWithStats[] = (data ?? []).map((f) => ({
        id: f.id,
        name: lang === 'zh_tw' ? (f.name_zh_tw ?? f.name_ja) : f.name_ja,
        address: lang === 'zh_tw' ? (f.address_zh_tw ?? f.address_ja) : f.address_ja,
        address_ja: f.address_ja,
        category: f.category as FacilityCategory,
        latitude: f.lat,
        longitude: f.lng,
        website_url: f.official_url ?? undefined,
        phone: f.phone ?? undefined,
        country_code: 'JP',
        official_tattoo_policy: toOfficialPolicy(f.official_tattoo_policy),
        researched_policy: toResearchedPolicy(f),
        created_at: f.created_at,
        updated_at: f.updated_at,
        stats: f.facility_stats
          ? {
              facility_id: f.facility_stats.facility_id,
              total_reports: f.facility_stats.report_count_12mo,
              admitted_count: 0,
              conditional_count: 0,
              denied_count: 0,
              summary_label: f.facility_stats.summary_label as SummaryLabel,
              confidence: f.facility_stats.confidence_level ?? 'low',
              last_updated: f.facility_stats.last_updated,
            }
          : null,
      }));

      setFacilities(mapped);
      saveFacilitiesCache(mapped);
      setLoading(false);

      if (i18n.language === 'en' || i18n.language === 'ko') {
        const targetLang = i18n.language as 'en' | 'ko';
        const translations = await translateFacilities(mapped.map((f) => f.id), targetLang);
        if (Object.keys(translations).length > 0) {
          setFacilities((prev) => prev.map((f) =>
            translations[f.id] ? { ...f, name: translations[f.id].name, address: translations[f.id].address } : f
          ));
        }
      }
    };

    void fetchFacilities();
  }, [i18n.language]);

  // 都道府県リスト（address_jaから抽出・重複除去）
  const prefectures = useMemo(() => {
    const set = new Set<string>();
    facilities.forEach((f) => {
      const pref = getPrefecture(f.address_ja ?? f.address);
      if (pref) set.add(pref);
    });
    return Array.from(set).sort();
  }, [facilities]);

  const haversine = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const handleNearMe = () => {
    if (!navigator.geolocation) return;
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setSortByDistance(true);
        setGeoLoading(false);
      },
      () => setGeoLoading(false),
      { timeout: 8000 }
    );
  };

  const toggleCategory = (cat: FacilityCategory) => {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      next.has(cat) ? next.delete(cat) : next.add(cat);
      return next;
    });
  };

  const toggleLabel = (label: SummaryLabel) => {
    setActiveLabels((prev) => {
      const next = new Set(prev);
      next.has(label) ? next.delete(label) : next.add(label);
      return next;
    });
  };

  const filtered = facilities.filter((f) => {
    const q = searchText.toLowerCase();
    const matchSearch =
      q === '' ||
      f.name.toLowerCase().includes(q) ||
      f.address.toLowerCase().includes(q);

    const matchCategory =
      activeCategories.size === 0 || activeCategories.has(f.category);

    const matchLabel =
      activeLabels.size === 0 ||
      activeLabels.has(getEffectiveLabel(f).label);

    const matchPrefecture =
      activePrefecture === '' ||
      getPrefecture(f.address_ja ?? f.address) === activePrefecture;

    const matchFavorite = !favoritesOnly || isFavorite(f.id);

    return matchSearch && matchCategory && matchLabel && matchPrefecture && matchFavorite;
  }).sort((a, b) => {
    if (!sortByDistance || !userLocation) return 0;
    return haversine(userLocation.lat, userLocation.lng, a.latitude, a.longitude)
         - haversine(userLocation.lat, userLocation.lng, b.latitude, b.longitude);
  });

  // 地域別グルーピング（近い順ソート時は使わずフラット表示にする）
  const groupedByRegion = useMemo(() => {
    const map = new Map<RegionKey, FacilityWithStats[]>();
    for (const f of filtered) {
      const region = getRegion(getPrefecture(f.address_ja ?? f.address));
      if (!map.has(region)) map.set(region, []);
      map.get(region)!.push(f);
    }
    return map;
  }, [filtered]);

  const chipStyle = (active: boolean): React.CSSProperties => ({
    padding: '3px 12px',
    borderRadius: '9999px',
    border: '1px solid',
    borderColor: active ? c.accent : c.edge,
    backgroundColor: active ? c.accent : '#fff',
    color: active ? '#fff' : c.inkSoft,
    cursor: 'pointer',
    fontSize: '13px',
    whiteSpace: 'nowrap',
  });

  return (
    <div style={{ maxWidth: '720px', width: '100%', margin: '0 auto', padding: '16px', minWidth: 0, boxSizing: 'border-box', overflowX: 'hidden' }}>

      {/* オフラインバナー */}
      {isOffline && (
        <div style={{
          backgroundColor: c.ink, color: '#fff', padding: '6px 12px',
          borderRadius: '8px', fontSize: '12px', textAlign: 'center', marginBottom: '12px',
        }}>
          {offlineSavedAt
            ? t('map.offlineWithTime', { time: new Date(offlineSavedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) })
            : t('map.offline')}
        </div>
      )}

      {/* 最近見た施設 */}
      {recentItems.length > 0 && (
        <div style={{ marginBottom: '16px' }}>
          <p style={{ margin: '0 0 8px', fontSize: '12px', fontWeight: 600, color: c.muted, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {t('facilityList.recentlyViewed')}
          </p>
          <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px' }}>
            {recentItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(`/facility/${item.id}`)}
                style={{
                  flexShrink: 0,
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: `1px solid ${c.edge}`,
                  backgroundColor: c.bg,
                  cursor: 'pointer',
                  fontSize: '13px',
                  fontWeight: 500,
                  color: c.inkSoft,
                  whiteSpace: 'nowrap',
                  maxWidth: '160px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  textAlign: 'left',
                }}
              >
                {item.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 検索ボックス */}
      <input
        type="text"
        placeholder={t('facilityList.searchPlaceholder')}
        value={searchText}
        onChange={(e) => setSearchText(e.target.value)}
        style={{
          width: '100%',
          padding: '10px 14px',
          border: `1px solid ${c.edge}`,
          borderRadius: '8px',
          fontSize: '16px',
          marginBottom: '12px',
          boxSizing: 'border-box',
        }}
      />

      {/* ⑧ 都道府県フィルター */}
      {prefectures.length > 0 && (
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'nowrap', overflowX: 'auto', marginBottom: '8px', paddingBottom: '4px' }}>
          <button
            type="button"
            onClick={() => setActivePrefecture('')}
            style={chipStyle(activePrefecture === '')}
          >
            {t('map.allAreas')}
          </button>
          {prefectures.map((pref) => (
            <button
              key={pref}
              type="button"
              onClick={() => setActivePrefecture(activePrefecture === pref ? '' : pref)}
              style={chipStyle(activePrefecture === pref)}
            >
              {PREFECTURE_KEY[pref] ? t(`facilityList.prefectures.${PREFECTURE_KEY[pref]}`) : pref}
            </button>
          ))}
        </div>
      )}

      {/* カテゴリフィルター */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
        {ALL_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => toggleCategory(cat)}
            style={chipStyle(activeCategories.has(cat))}
          >
            {t(`facility.categories.${cat}`)}
          </button>
        ))}
      </div>

      {/* 許可レベルフィルター */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
        {ALL_LABELS.map((label) => (
          <button
            key={label}
            type="button"
            onClick={() => toggleLabel(label)}
            style={chipStyle(activeLabels.has(label))}
          >
            {t(`facility.summaryLabel.${label}`)}
          </button>
        ))}
      </div>

      {/* お気に入り・近い順フィルター */}
      <div style={{ marginBottom: '16px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setFavoritesOnly((v) => !v)}
          style={{
            ...chipStyle(favoritesOnly),
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            borderColor: favoritesOnly ? '#ef4444' : c.edge,
            backgroundColor: favoritesOnly ? '#ef4444' : '#fff',
          }}
        >
          <HeartIcon filled={favoritesOnly} color={favoritesOnly ? '#fff' : c.inkSoft} size={14} />
          {t('common.favoriteOnly')}
        </button>
        <button
          type="button"
          onClick={sortByDistance ? () => { setSortByDistance(false); setUserLocation(null); } : handleNearMe}
          disabled={geoLoading}
          style={{
            ...chipStyle(sortByDistance),
            borderColor: sortByDistance ? '#f97316' : c.edge,
            backgroundColor: sortByDistance ? '#f97316' : '#fff',
            opacity: geoLoading ? 0.6 : 1,
          }}
        >
          📍 {geoLoading ? t('common.loading') : t('facilityList.nearMe')}
        </button>
      </div>

      {/* 件数 */}
      <p style={{ margin: '0 0 12px', fontSize: '13px', color: c.muted }}>
        {loading ? t('common.loading') : `${filtered.length} ${t('map.facilityCount')}`}
      </p>

      {/* 施設一覧 */}
      {loading ? (
        <p style={{ textAlign: 'center', color: c.muted, padding: '32px 0' }}>
          {t('common.loading')}
        </p>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '32px 16px' }}>
          <p style={{ color: c.muted, marginBottom: '8px' }}>{t('common.noData')}</p>
          <p style={{ color: c.muted, fontSize: '13px', marginBottom: '16px', lineHeight: 1.6 }}>
            {t('facilityList.noResultsHint')}
          </p>
          <button
            type="button"
            onClick={() => setShowRequestModal(true)}
            style={{
              padding: '10px 20px', backgroundColor: c.accent, color: '#fff',
              border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: 600, cursor: 'pointer',
            }}
          >
            ＋ {t('facilityRequest.title')}
          </button>
        </div>
      ) : sortByDistance ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {filtered.map((facility) => (
            <FacilityCard
              key={facility.id}
              facility={facility}
              isFavorite={isFavorite(facility.id)}
              onToggleFavorite={toggle}
            />
          ))}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {REGION_ORDER.filter((region) => groupedByRegion.has(region)).map((region) => (
            <div key={region}>
              <h2
                style={{
                  fontSize: '15px', fontWeight: 700, color: c.inkSoft,
                  margin: '0 0 10px', paddingBottom: '4px',
                  borderBottom: `2px solid ${c.edge}`,
                }}
              >
                {t(`facilityList.regions.${region}`)}
                <span style={{ marginLeft: '8px', fontSize: '12px', fontWeight: 400, color: c.muted }}>
                  ({groupedByRegion.get(region)!.length})
                </span>
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {groupedByRegion.get(region)!.map((facility) => (
                  <FacilityCard
                    key={facility.id}
                    facility={facility}
                    isFavorite={isFavorite(facility.id)}
                    onToggleFavorite={toggle}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {showRequestModal && <FacilityRequestModal onClose={() => setShowRequestModal(false)} />}
    </div>
  );
}
