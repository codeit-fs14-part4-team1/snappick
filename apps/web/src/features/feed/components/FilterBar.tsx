//filterBar : filters/setFilters를 받아서 각 필터 컨트롤의 value/onChange로 나눠준다
//초기화는 필터를 골랐을 때만 칩 줄 오른쪽 끝 · AI 추천 배지는 추천순 + 로그인 일반 회원만

import Image from 'next/image';
import { Category, Region, Style } from '@snappick/shared';
import {
  CategoryLabel,
  RegionLabel,
  StyleLabel,
} from '@/constants/enum-labels';
import Tabs, { TabItem } from '@/components/ui/Tabs';
import type { FeedFilters } from '../hooks/useExploreFeed';
import type { FiltersUpdate } from '../hooks/useExploreParams';
import { KEYWORD_MAX_LENGTH } from '../types';
import styles from './FilterBar.module.css';
import SortSelect from './SortSelect';
import { FEED_SORTS, FeedSort } from '../types';
import StyleChips from './StyleChips';
import SearchBar from './SearchBar';
import RegionFilter from './RegionFilter';
import AiRecommendBadge from './AiRecommendBadge';
import type { FeedMetrics } from '../types';
import { useAuth } from '@/features/auth/context/AuthContext';

type FilterBarProps = {
  filters: FeedFilters;
  setFilters: (update: FiltersUpdate) => void;
  totalCount: string | undefined;
  onReset: () => void;
  resetCount: number;
  //추천순 피드를 처음 불러오는 중 (AI 추천 배지 로딩)
  isRecommendLoading: boolean;
  // 추천 측정값 (API가 붙여 줄 때만, 첫 페이지 = 새로고침 기준)
  recommendMetrics?: FeedMetrics;
};

//카테고리
const CATEGORIES = Object.values(Category);
const ALL_CATEGORY = 'ALL';
const CATEGORY_TABS: TabItem[] = [
  { value: ALL_CATEGORY, label: '전체' },
  ...CATEGORIES.map((category) => ({
    value: category,
    label: CategoryLabel[category],
  })),
];
//정렬
const SORT_LABEL = {
  recommended: '추천순',
  latest: '최신순',
  popular: '인기순',
} satisfies Record<FeedSort, string>;
const SORT_ITEMS = FEED_SORTS.map((sort) => ({
  value: sort,
  label: SORT_LABEL[sort],
}));
//스타일
const STYLES = Object.values(Style);
const STYLE_CHIPS: TabItem[] = STYLES.map((chip) => ({
  value: chip,
  label: StyleLabel[chip],
}));
//지역필터
const REGIONS = Object.values(Region);
const REGION_ITEMS: TabItem[] = REGIONS.map((region) => ({
  value: region,
  label: RegionLabel[region],
}));

export default function FilterBar({
  filters,
  setFilters,
  totalCount,
  onReset,
  resetCount,
  isRecommendLoading,
  recommendMetrics,
}: FilterBarProps) {
  const { user } = useAuth();
  const sort = filters.sort ?? 'recommended';
  const showAiBadge = user?.accountType === 'USER' && sort === 'recommended';
  //초기화 기준과 같음 (주소에 남는 조건이 하나라도 있으면, 추천순은 기본값이라 제외)
  const hasFilters = Boolean(
    filters.category ||
    filters.regions?.length ||
    filters.styles?.length ||
    filters.keyword ||
    sort !== 'recommended',
  );

  //카테고리 변경
  function changeCategory(value: string) {
    const category = CATEGORIES.find((item) => item === value);
    setFilters({ category });
  }
  function changeSort(value: string) {
    const sort = FEED_SORTS.find((item) => item === value);
    setFilters({ sort });
  }
  //기존 filters
  //스타일칩은 객체로 들어온 값에 대해서 이미 있으면 제거, 없으면 추가하여 다시 setFilters
  function toggleStyle(value: string) {
    const style = STYLES.find((item) => item === value);
    if (!style) return;

    //연속 클릭 시 URL 반영 전이라 filters가 낡음 → prev(최신값) 기준으로 계산
    setFilters((prev) => {
      const current = prev.styles ?? [];
      const next = current.includes(style)
        ? current.filter((item) => item !== style)
        : [...current, style];
      return { styles: next };
    });
  }
  function submitKeyword(value: string) {
    setFilters({ keyword: value });
  }
  function applyRegions(values: string[]) {
    const regions = REGIONS.filter((region) => values.includes(region));
    setFilters({ regions });
  }
  return (
    <section className={styles.bar} aria-label="사진 탐색 조건">
      <SearchBar
        key={resetCount}
        initialKeyword={filters.keyword ?? ''}
        maxLength={KEYWORD_MAX_LENGTH}
        onSubmit={submitKeyword}
      />
      <Tabs
        className={styles.categories}
        items={CATEGORY_TABS}
        value={filters.category ?? ALL_CATEGORY}
        onValueChange={changeCategory}
        aria-label="카테고리"
      />

      <div className={styles.row}>
        <RegionFilter
          items={REGION_ITEMS}
          values={filters.regions ?? []}
          onApply={applyRegions}
        />
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.chipsArea}>
          <StyleChips
            items={STYLE_CHIPS}
            selectedValues={filters.styles ?? []}
            onToggle={toggleStyle}
          />
        </div>
        {hasFilters && (
          <button
            type="button"
            className={styles.reset}
            aria-label="필터 초기화"
            onClick={onReset}
          >
            <span className={styles.resetText}>초기화</span>
            <Image
              src="/reset.svg"
              alt=""
              width={20}
              height={20}
              className={styles.resetIcon}
            />
          </button>
        )}
      </div>

      <div className={styles.summaryRow}>
        {totalCount !== undefined && (
          <p className={styles.count}>총 {totalCount}장</p>
        )}
        <div className={styles.sortArea}>
          {showAiBadge && (
            <AiRecommendBadge
              isLoading={isRecommendLoading}
              metrics={recommendMetrics}
            />
          )}
          <SortSelect
            items={SORT_ITEMS}
            value={sort}
            onValueChange={changeSort}
          />
        </div>
      </div>
    </section>
  );
}
