import StateMessage from '@/components/ui/StateMessage';
import type { PhotographerReviewSummaryResponse } from '../types';
import SectionLoadState from './SectionLoadState';
import stateStyles from './ProfileStateMessage.module.css';
import styles from './PhotographerReviewSummary.module.css';

// AI 리뷰 요약 컴포넌트에서 사용할 Props를 정의함
type PhotographerReviewSummaryProps = {
  data?: PhotographerReviewSummaryResponse;
  isPending?: boolean;
  isError?: boolean;

  // 조회 실패 시 다시 불러오기 (없으면 다시 시도 버튼을 표시하지 않음)
  onRetry?: () => void;
  isRetrying?: boolean;
};

// 실제 API 응답에 따라 AI 리뷰 요약 카드를 표시함
export default function PhotographerReviewSummary({
  data,
  isPending = false,
  isError = false,
  onRetry,
  isRetrying = false,
}: PhotographerReviewSummaryProps) {
  // API 연결 전에는 예시 데이터나 빈 카드를 표시하지 않음
  if (!data && !isPending && !isError) {
    return null;
  }

  // 사용 가능한 AI 요약 데이터가 있는지 확인함
  const hasSummary =
    (data?.status === 'READY' || data?.status === 'UPDATING') &&
    Boolean(data.summary?.trim());

  return (
    <section className={styles.summary} aria-labelledby="review-summary-title">
      {/* AI 리뷰 요약 제목을 표시함 */}
      <h2 id="review-summary-title" className={styles.title}>
        AI 리뷰 요약
      </h2>

      {/* API 조회 상태와 실제 요약 데이터에 따라 내용을 표시함 */}
      {isPending || isError ? (
        <SectionLoadState
          subject="AI 리뷰 요약을"
          isPending={isPending}
          isError={isError}
          onRetry={onRetry}
          isRetrying={isRetrying}
        />
      ) : data && hasSummary ? (
        <>
          {/* AI가 생성한 실제 리뷰 요약 문장을 표시함 */}
          <p className={styles.description}>{data.summary}</p>

          {/* 주요 키워드가 있는 경우에만 키워드 목록을 표시함 */}
          {data.highlights.length > 0 && (
            <ul className={styles.keywords} aria-label="주요 리뷰 키워드">
              {data.highlights.map((keyword) => (
                <li key={keyword.label} className={styles.keyword}>
                  {keyword.label} · {keyword.count}
                </li>
              ))}
            </ul>
          )}

          {/* 실제 요약에 사용된 리뷰 개수를 표시함 */}
          <p className={styles.note}>
            리뷰 {data.sourceReviewCount.toLocaleString('ko-KR')}개를 AI가
            요약했어요.
            {data.status === 'UPDATING' && ' 최신 리뷰를 반영하고 있어요.'}
          </p>
        </>
      ) : data?.status === 'UPDATING' ? (
        <StateMessage
          className={stateStyles.section}
          role="status"
          title="AI가 리뷰를 분석하고 있어요"
          description="잠시 후 요약을 확인할 수 있어요."
        />
      ) : data?.status === 'NOT_ENOUGH' ? (
        <StateMessage
          className={stateStyles.section}
          title="아직 요약할 리뷰가 부족해요"
          description="리뷰가 3개 이상 등록되면 AI 요약을 생성할 수 있어요."
        />
      ) : (
        <StateMessage
          className={stateStyles.section}
          title="현재 AI 리뷰 요약을 제공할 수 없어요"
        />
      )}
    </section>
  );
}
