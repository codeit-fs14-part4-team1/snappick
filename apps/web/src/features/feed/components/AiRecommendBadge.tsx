'use client';

//AI 추천 배지: 추천순 + 로그인 일반 회원에게만 (FilterBar에서 판단)
//기본(AI 추천 ⓘ) / 로딩(AI 추천 + 스피너) → 누르면 "✦ AI 추천이란?" 팝오버
//팝오버 닫기는 usePopover (바깥 클릭 · ESC · Tab으로 나감)

import Image from 'next/image';
import { useId, useRef, useState } from 'react';
import { usePopover } from '@/hooks/usePopover';
import styles from './AiRecommendBadge.module.css';

type AiRecommendBadgeProps = {
  isLoading: boolean;
};

//안내 문구
const GUIDE_ITEMS = [
  '회원님이 좋아요한 사진 등 관심 데이터를 바탕으로, 취향에 맞는 사진을 먼저 보여 드려요.',
  '새로 누른 좋아요는 피드를 새로고침하면 반영돼요.',
  '작가의 활동과 리뷰 정보도 함께 반영해 추천 순서를 정해요.',
  'AI가 분석한 결과라 실제 취향과 다를 수 있어요.',
];

export default function AiRecommendBadge({ isLoading }: AiRecommendBadgeProps) {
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
        </div>
      )}
    </div>
  );
}
