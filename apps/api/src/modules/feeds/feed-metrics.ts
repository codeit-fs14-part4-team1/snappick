import type { StepTimer } from '../../utils/step-timer.js';

/**
 * 추천 피드 측정값 (개발 · 시연용)
 * FEED_METRICS_ENABLED=true일 때만 GET /photos?sort=recommended 응답 본문에 metrics를 붙인다
 * 꺼져 있으면 측정하지 않고 응답도 지금과 같다 (API 명세 변화 없음)
 *
 * 측정 구간: 요청을 받은 뒤 취향 분석(다시 만들 때 LLM · 임베딩 포함) → 전체 사진과 비교 → 정렬 결과까지
 * (페이지에 보여 줄 사진 상세를 읽는 부분은 넣지 않는다)
 * 메모리는 요청 시작과 끝의 힙 차이라 근삿값이다 (같은 서버의 다른 요청 · GC가 섞인다)
 */
export const isFeedMetricsEnabled = () =>
  process.env.FEED_METRICS_ENABLED === 'true';

export type FeedMetrics = {
  algorithm: string; // USER_PREFERENCE_ALGORITHM
  method: string | null; // 이번 정렬에 쓴 취향 (LLM · GROUPMEANS · KMEANS · MEAN, 취향 없으면 null)
  rebuilt: boolean; // 이번 요청에서 취향을 새로 만들었는지
  likes: StepTimer['likes']; // 취향 계산에 쓴 좋아요 수 · 전체 좋아요 수 (첫 페이지에서만, 다음 페이지는 null)
  // 이번 정렬에 쓴 취향 캡션의 대표 칸 (MEAN은 칸이 비어 있음)
  captions: {
    side: number;
    look: string | null;
    exposure: string | null;
    color: string | null;
    mood: string | null;
    summary: string | null;
  }[];
  // MEAN일 때만: 평균을 만든 좋아요 사진 수 · 칸별 상위 값 · 평균과 가장 가까운 사진 summary
  meanReference: {
    photos: number;
    fields: Record<
      'look' | 'exposure' | 'color' | 'mood',
      { value: string; count: number }[]
    >;
    nearestSummary: string | null;
  } | null;
  sides: number; // 비교에 쓴 취향 벡터 수
  photos: number; // 비교한 사진 수
  steps: { name: string; ms: number }[];
  totalMs: number;
  usage: StepTimer['usage'];
  heapDeltaMB: number;
};

/** Server-Timing 헤더 값 (개발자 도구 Network 탭에서 단계별로 보인다) */
export const toServerTiming = (metrics: FeedMetrics) =>
  [
    ...metrics.steps.map(({ name, ms }) => `${name};dur=${ms}`),
    `total;dur=${metrics.totalMs}`,
  ].join(', ');
