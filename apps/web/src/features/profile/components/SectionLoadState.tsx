'use client';

import StateMessage from '@/components/ui/StateMessage';
import stateStyles from './ProfileStateMessage.module.css';

// 작가 프로필 섹션(포트폴리오·상품·리뷰·AI 요약)의 조회 상태
export type SectionLoadStatus = {
  isPending?: boolean;
  isError?: boolean;

  // 조회 실패 시 다시 불러오기 (없으면 다시 시도 버튼을 표시하지 않음)
  onRetry?: () => void;
  isRetrying?: boolean;
};

type SectionLoadStateProps = SectionLoadStatus & {
  // 문구에 들어갈 대상 (조사 포함): "촬영 상품을" → "촬영 상품을 불러오는 중이에요."
  subject: string;
};

/**
 * 섹션 제목은 그대로 두고 그 아래에 로딩·조회 실패 안내를 표시합니다.
 * 로딩·실패가 아니면 아무것도 그리지 않으므로, 섹션은 null일 때 원래 내용을 표시하면 됩니다.
 */
// 섹션 안 상태 크기는 유지하고 배경만 투명하게 표시함
const loadStateClassName = `${stateStyles.section} ${stateStyles.sectionLoad}`;

export default function SectionLoadState({
  subject,
  isPending = false,
  isError = false,
  onRetry,
  isRetrying = false,
}: SectionLoadStateProps) {
  if (isPending) {
    return (
      <StateMessage
        className={loadStateClassName}
        role="status"
        title={`${subject} 불러오는 중이에요.`}
      />
    );
  }

  if (isError) {
    return (
      <StateMessage
        className={loadStateClassName}
        role="alert"
        title={`${subject} 불러오지 못했어요`}
        button={
          onRetry
            ? { label: '다시 시도', onClick: onRetry, disabled: isRetrying }
            : undefined
        }
      />
    );
  }

  return null;
}

// 섹션이 로딩·실패 안내를 보여야 하는지 확인함
export function isSectionLoading(status?: SectionLoadStatus) {
  return Boolean(status?.isPending || status?.isError);
}
