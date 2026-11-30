'use client';

//AI 추천 배지: 추천순 + 로그인 일반 회원에게만 (FilterBar에서 판단)
//기본(AI 추천 ⓘ) / 로딩(AI 추천 + 스피너) → 누르면 "✦ AI 추천이란?" 팝오버
//팝오버 닫기는 usePopover (바깥 클릭 · ESC · Tab으로 나감)

import Image from 'next/image';
import { useId, useRef, useState } from 'react';
import { usePopover } from '@/hooks/usePopover';
import styles from './AiRecommendBadge.module.css';
import type { FeedMetrics } from '../types';

type AiRecommendBadgeProps = {
  isLoading: boolean;
  // 추천 측정값 (API의 FEED_METRICS_ENABLED=true일 때만 있음, 개발 · 시연용)
  metrics?: FeedMetrics;
};

// 측정 단계 이름 (API feeds.service · user-preference.service의 단계 이름)
const STEP_LABEL: Record<string, string> = {
  'pref-load': '행동 기록 읽기',
  'pref-cluster': '군집 나누기 (K-means)',
  'pref-llm': 'LLM 취향 묶기',
  'pref-caption': '취향 캡션 채우기',
  'pref-embed': '취향 임베딩',
  'pref-mean': '평균 벡터 계산',
  'pref-save': '취향 저장',
  candidates: '후보 사진 읽기',
  'preference-read': '취향 읽기',
  similarity: '전체 사진과 유사도 비교',
  score: '최종 점수 계산',
  sort: '정렬 · 5:5 섞기',
  spread: '같은 작가 연속 조정',
};

// MEAN 참고값 칸 이름
const MEAN_FIELD_LABEL = {
  look: '스타일',
  exposure: '노출',
  color: '색감',
  mood: '분위기',
} as const;

const formatMs = (ms: number) =>
  ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms.toFixed(1)}ms`;

//안내 문구
const GUIDE_ITEMS = [
  '회원님이 좋아요한 사진 등 관심 데이터를 바탕으로, 취향에 맞는 사진을 먼저 보여 드려요.',
  '새로 누른 좋아요는 피드를 새로고침하면 반영돼요.',
  '작가의 활동과 리뷰 정보도 함께 반영해 추천 순서를 정해요.',
  'AI가 분석한 결과라 실제 취향과 다를 수 있어요.',
];

export default function AiRecommendBadge({
  isLoading,
  metrics,
}: AiRecommendBadgeProps) {
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();
  const titleId = useId();

  const containerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const { closeAndRestoreFocus } = usePopover({
    isOpen,
    onClose: () => setIsOpen(false),
    containerRef,
    panelRef,
    triggerRef,
  });

  return (
    <div className={styles.badge} ref={containerRef}>
      {/* 배지 (로딩 중에도 눌러서 안내를 볼 수 있음) */}
      <button
        type="button"
        className={styles.trigger}
        ref={triggerRef}
        aria-expanded={isOpen}
        aria-controls={panelId}
        aria-label={isLoading ? 'AI 추천 불러오는 중, 안내 보기' : undefined}
        onClick={() => setIsOpen((prev) => !prev)}
      >
        {/* ⓘ도 글자로 두어 그라데이션 한 장을 글자와 함께 씀 */}
        <span className={styles.label}>
          AI 추천
          {!isLoading && (
            <span className={styles.infoIcon} aria-hidden="true">
              ⓘ
            </span>
          )}
        </span>
        {/* 로딩 중에는 ⓘ 자리만 스피너로 (배지 폭 유지) */}
        {isLoading && <span className={styles.spinner} aria-hidden="true" />}
      </button>

      {/* 안내 팝오버 */}
      {isOpen && (
        <div
          id={panelId}
          className={styles.panel}
          ref={panelRef}
          role="dialog"
          aria-labelledby={titleId}
        >
          <div className={styles.header}>
            <p id={titleId} className={styles.title}>
              <Image src="/ai-sparkle.svg" alt="" width={14} height={14} />
              AI 추천이란?
            </p>
            <button
              type="button"
              className={styles.close}
              aria-label="닫기"
              onClick={closeAndRestoreFocus}
            >
              ✕
            </button>
          </div>
          <ul className={styles.list}>
            {GUIDE_ITEMS.map((item) => (
              <li key={item} className={styles.item}>
                {item}
              </li>
            ))}
          </ul>
          {metrics && <RecommendMetrics metrics={metrics} />}
        </div>
      )}
    </div>
  );
}

// 개발 · 시연용 측정값: 요청을 받은 뒤 취향 분석 → 유사도 비교 → 정렬까지
function RecommendMetrics({ metrics }: { metrics: FeedMetrics }) {
  const { usage } = metrics;
  const tokens =
    usage.llmInputTokens + usage.llmOutputTokens + usage.embeddingTokens;
  return (
    <section className={styles.metrics} aria-label="추천 계산 측정값">
      <p className={styles.metricsTitle}>추천 계산 측정값 (개발용)</p>
      <dl className={styles.metricsSummary}>
        <dt>알고리즘</dt>
        <dd>{metrics.algorithm}</dd>
        <dt>사용한 취향</dt>
        <dd>
          {metrics.method ?? '없음'}
          {metrics.sides > 0 && ` · ${metrics.sides}개`}
        </dd>
        <dt>이번에 취향 계산</dt>
        <dd>
          {metrics.rebuilt ? '새로 계산함' : '기존 취향 사용'}
          {metrics.rebuilt &&
            metrics.likes &&
            ` · 좋아요 ${metrics.likes.used}개 사용 (전체 ${metrics.likes.total.toLocaleString('ko-KR')}개)`}
        </dd>
        <dt>비교한 사진</dt>
        <dd>{metrics.photos.toLocaleString('ko-KR')}장</dd>
      </dl>
      {metrics.captions.length > 0 && (
        <div className={styles.captions}>
          <p className={styles.captionsTitle}>참고한 취향 캡션</p>
          <ul className={styles.captionList}>
            {metrics.captions.map((caption) => {
              const codes = [
                caption.look,
                caption.exposure,
                caption.color,
                caption.mood,
              ].filter(Boolean);
              // MEAN(평균 벡터)은 캡션이 없어 취향 번호 없이 안내만
              if (codes.length === 0) {
                const reference = metrics.meanReference;
                return (
                  <li key={caption.side} className={styles.captionEmpty}>
                    {reference ? (
                      <MeanReference reference={reference} />
                    ) : (
                      '평균 벡터라 캡션 없음'
                    )}
                  </li>
                );
              }
              return (
                <li key={caption.side} className={styles.captionItem}>
                  <span className={styles.captionSide}>
                    취향 {caption.side}
                  </span>
                  <span>
                    {codes.join(' · ')}
                    {caption.summary && (
                      <span className={styles.captionSummary}>
                        {caption.summary}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <ul className={styles.steps}>
        {metrics.steps.map((step, index) => (
          <li key={`${step.name}-${index}`} className={styles.step}>
            <span>{STEP_LABEL[step.name] ?? step.name}</span>
            <span className={styles.stepValue}>{formatMs(step.ms)}</span>
          </li>
        ))}
        <li className={`${styles.step} ${styles.stepTotal}`}>
          <span>합계</span>
          <span className={styles.stepValue}>{formatMs(metrics.totalMs)}</span>
        </li>
      </ul>
      <p className={styles.metricsNote}>
        {tokens > 0
          ? `토큰 LLM 입력 ${usage.llmInputTokens.toLocaleString('ko-KR')} · 출력 ${usage.llmOutputTokens.toLocaleString('ko-KR')} · 임베딩 ${usage.embeddingTokens.toLocaleString('ko-KR')}`
          : '토큰 사용 없음'}
        {` · 힙 증가 약 ${metrics.heapDeltaMB}MB`}
      </p>
    </section>
  );
}

// MEAN(평균 벡터)이 참고한 좋아요 사진 요약
function MeanReference({
  reference,
}: {
  reference: NonNullable<FeedMetrics['meanReference']>;
}) {
  return (
    <div className={styles.meanReference}>
      <span>평균 벡터 · 좋아요 {reference.photos}장</span>
      <dl className={styles.meanFields}>
        {(
          Object.keys(MEAN_FIELD_LABEL) as (keyof typeof MEAN_FIELD_LABEL)[]
        ).map((field) => (
          <div key={field} className={styles.meanField}>
            <dt>{MEAN_FIELD_LABEL[field]}</dt>
            <dd>
              {reference.fields[field]
                .map(({ value, count }) => `${value} ${count}`)
                .join(' · ') || '-'}
            </dd>
          </div>
        ))}
      </dl>
      {reference.nearestSummary && (
        <span className={styles.captionSummary}>
          평균과 가장 가까운 사진: {reference.nearestSummary}
        </span>
      )}
    </div>
  );
}
