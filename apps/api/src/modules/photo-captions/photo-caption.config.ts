/**
 * 사진 캡션 · 벡터 (추천 피드 ① 유사도의 사진 벡터 e) 설정
 * 결과는 photo_features에 저장한다. 사용자 취향(user-preferences)이 이 행을 읽는다
 * 값은 여기서만 바꾼다
 */

const MINUTE_MS = 60 * 1000;

export const PHOTO_CAPTION_LLM = {
  model: process.env.PHOTO_CAPTION_MODEL ?? 'gpt-6-luna',
  // high: 필름 입자처럼 작은 질감은 low에서 보이지 않아 스타일 판정이 흔들렸다 (장당 입력 약 3,000토큰)
  detail: 'high',
  maxOutputTokens: 800,
  timeoutMs: 90_000,
  // summary가 길게 나오면 자른다 (프롬프트는 40~80자)
  summaryMaxLength: 100,
} as const;

export const PHOTO_CAPTION_JOB = {
  // 대기 중인 사진을 다시 확인하는 간격 (업로드 직후에는 바로 한 번 돈다)
  intervalMs: 5 * MINUTE_MS,
  // 한 번에 처리할 사진 수 · 동시에 보내는 요청 수
  batch: 20,
  concurrency: 2,
  // 실패한 사진은 이 시간이 지나야 다시 시도한다 (시도 횟수 칸이 없어서 간격으로 비용을 막는다)
  retryAfterMs: 60 * MINUTE_MS,
  // 첫 시도(photo_features 행을 만든 때)부터 이 기간까지만 다시 시도한다. 같은 사진이 계속 실패해도 비용이 끝없이 나가지 않게 (최대 약 24번)
  retryWindowMs: 24 * 60 * MINUTE_MS,
  // 처리 중 표시(last_attempt_at)가 이보다 오래됐는데 결과가 없으면 멈춘 것으로 보고 다시 처리한다
  staleMs: 15 * MINUTE_MS,
} as const;

/**
 * 캡션 · 벡터를 만들지 (끄는 스위치)
 * PHOTO_CAPTION_ENABLED=true이고 OPENAI_API_KEY가 있을 때만 켠다
 * 기본이 꺼짐인 이유: 배포만으로 API 비용이 나가지 않게 (USER_PREFERENCE_ENABLED와 같은 방식)
 */
export const isPhotoCaptionEnabled = () =>
  process.env.PHOTO_CAPTION_ENABLED === 'true' &&
  Boolean(process.env.OPENAI_API_KEY);
