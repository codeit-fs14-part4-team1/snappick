/**
 * 사용자 취향(추천 피드 ① 유사도의 h) 설정
 * 근거: 노션 "실서비스 추천 흐름 (초안)" · 사용자 벡터 로직 테스트 결과 (1)~(4)
 * 값은 여기서만 바꾼다
 */

const MINUTE_MS = 60 * 1000;

export const USER_PREFERENCE = {
  // 최근 좋아요 몇 장을 볼지. 좋아요 개수 실험에서 16장부터 정확도가 평평했다 (30장 대비 토큰 61%)
  likedCap: 16,
  // 이 장수부터 LLM으로 묶는다. 미만이면 좋아요 사진 벡터 평균(MEAN)
  // 2장 이상 묶음 2개가 나오려면 최소 4장이 필요하다
  llmMinLikes: 4,
  // LLM 취향은 마지막 생성 뒤 좋아요 · 좋아요 취소가 이만큼 쌓이면 다시 만든다
  // 좋아요 1장(16장 중 6%)은 같은 입력 재실행 흔들림(쌍 일치율 약 89%)보다 작아서 매번 만들면 이유 없이 출렁인다
  // MEAN은 API를 부르지 않으므로 바뀔 때마다 다시 만든다
  rebuildAfterChanges: 4,
  // 묶음 수 · 묶음의 최소 사진 수 (1장 묶음은 버린다)
  maxGroups: 2,
  minGroupSize: 2,
  // 보관: 최신 2세트 + 최근 1시간 안에 만든 세트
  // 커서가 가리키는 세트가 스크롤 도중 지워지면 안 된다 (스크롤 중 1번 전환 때 이 세트로 이미 본 사진을 계산)
  // MEAN은 좋아요마다 다시 만들어서 "최신 + 직전"만 남기면 한 번 스크롤하는 동안 좋아요 2번에 처음 세트가 지워진다
  keepVersions: 2,
  keepRecentMs: 60 * 60 * 1000,
} as const;

// 비용 장치 (API를 부르는 LLM · GROUPMEANS에 적용. MEAN · KMEANS에는 적용하지 않는다)
export const USER_PREFERENCE_LIMITS = {
  // 같은 사용자의 LLM 생성 최소 간격
  minIntervalMs: 1 * MINUTE_MS,
  // 사용자별 · 전체 하루 LLM 생성 횟수
  dailyPerUser: 20,
  dailyTotal: 200,
  // 생성 중 표시가 이보다 오래되면 실패로 보고 다시 시작할 수 있다
  buildingStaleMs: 5 * MINUTE_MS,
} as const;

// 놓친 사용자를 다시 확인하는 배치 간격 (좋아요 때 바로 만들지만, 그 사이 서버가 재시작되면 빠질 수 있다)
export const USER_PREFERENCE_SWEEP_INTERVAL_MS = 1 * MINUTE_MS;
// 배치 한 번에 처리할 최대 사용자 수
export const USER_PREFERENCE_SWEEP_BATCH = 20;

// LLM (2층 실험 · ablation과 같은 모델 · 추론 설정)
export const USER_PREFERENCE_LLM = {
  model: process.env.USER_PREFERENCE_MODEL ?? 'gpt-6-luna',
  reasoning: 'none',
  maxOutputTokens: 2500,
  maxAttempts: 3,
  retryWaitMs: 3000,
  timeoutMs: 60_000,
} as const;

// 임베딩 (사진 벡터와 같은 모델 · 차원이어야 비교된다)
export const USER_PREFERENCE_EMBEDDING = {
  model: 'text-embedding-3-small',
  dimensions: 128,
} as const;

/**
 * OpenAI를 부를지 (끄는 스위치. LLM · GROUPMEANS 임베딩 공통)
 * USER_PREFERENCE_ENABLED=true이고 OPENAI_API_KEY가 있을 때만 켠다. 꺼져 있으면 llm · groupmeans는 MEAN으로 만든다
 * 기본이 꺼짐인 이유: 배포만으로 API 비용이 나가지 않게
 */
export const isUserPreferenceLlmEnabled = () =>
  process.env.USER_PREFERENCE_ENABLED === 'true' &&
  Boolean(process.env.OPENAI_API_KEY);

/**
 * 취향을 만드는 알고리즘 (관리자가 고른다)
 * USER_PREFERENCE_ALGORITHM
 * - llm (기본, 노션 ablation B3): LLM 묶음 → 칸 채우기 → 임베딩 (method LLM)
 * - groupmeans (B2): 벡터 K-means 묶음(두 군집 모두 4장 이상 · 실루엣 0.29) → 칸 채우기 → 임베딩 (method GROUPMEANS)
 * - kmeans: 벡터 K-means 묶음 → 칸 채우기(대표 = 중심과 가장 가까운 사진) + 군집 중심 벡터, API 없음 (method KMEANS)
 * - mean (B0): 좋아요 사진 벡터 평균 1행, 캡션 없음 (method MEAN)
 * 모르는 값이면 llm으로 둔다
 *
 * llm · groupmeans는 OpenAI를 부르므로 isUserPreferenceLlmEnabled()가 켜져 있을 때만 쓰고,
 * 못 쓰면(꺼짐 · 장수 부족 · 실패 · 상한) · 묶음이 1개면 MEAN으로 저장한다 (결정 3: 취향 1개 유저는 단순 평균)
 */
export const USER_PREFERENCE_ALGORITHMS = [
  'llm',
  'groupmeans',
  'kmeans',
  'mean',
] as const;
export type PreferenceAlgorithm = (typeof USER_PREFERENCE_ALGORITHMS)[number];
export const getUserPreferenceAlgorithm = (): PreferenceAlgorithm => {
  const value = process.env.USER_PREFERENCE_ALGORITHM?.trim().toLowerCase();
  return (USER_PREFERENCE_ALGORITHMS as readonly string[]).includes(value ?? '')
    ? (value as PreferenceAlgorithm)
    : 'llm';
};

// K-means 공통 설정
export const USER_PREFERENCE_KMEANS = {
  // 배정이 바뀌지 않으면 그 전에 멈춘다
  maxIterations: 20,
} as const;

// GROUPMEANS (노션 "사용자 벡터 로직 테스트 결과(3)" B2와 같은 값)
export const USER_PREFERENCE_GROUPMEANS = {
  // 두 군집 모두 4장 이상(좋아요 16장의 25%)인 나눔만 허용. 그냥 나누면 튀는 잡음 2장만 떼어 낸다
  minClusterSize: 4,
  // 조정용 유저 실루엣: 취향 1개 0.246~0.264, 취향 2개 0.312~0.460 → 사이 중간값
  minSilhouette: 0.29,
  smallCluster: 'forbid',
} as const;

// KMEANS (군집 중심 벡터 방식)
export const USER_PREFERENCE_CENTROID = {
  // 1장 군집은 LLM처럼 버린다
  minClusterSize: USER_PREFERENCE.minGroupSize,
  // 경계가 흐린 억지 분할만 막는 낮은 문턱 (로컬 시드 사용자 190명은 모두 0.104 이상)
  minSilhouette: 0.05,
  smallCluster: 'drop',
} as const;

// 캡션 칸 (사진 캡션 v17 순서. 임베딩 글의 키 순서이기도 하다)
export const ATTRIBUTE_FIELDS = [
  'subject',
  'place',
  'time',
  'weather',
  'light_source',
  'light_direction',
  'exposure',
  'color',
  'shot_size',
  'angle',
  'people_count',
  'pose',
  'gaze',
  'mood',
  'look',
  'look_2',
  'look_3',
] as const;

export type AttributeField = (typeof ATTRIBUTE_FIELDS)[number];

export const CAPTION_FIELDS = [...ATTRIBUTE_FIELDS, 'summary'] as const;
export type CaptionField = (typeof CAPTION_FIELDS)[number];

export const isAttributeField = (field: string): field is AttributeField =>
  (ATTRIBUTE_FIELDS as readonly string[]).includes(field);

// 칸별 코드 (사진 캡션 응답 스키마 schema-v14와 같음 · v17 캡션도 이 스키마로 생성)
const LOOKS = ['VINTAGE', 'BRIGHT', 'DREAMY', 'CINEMATIC', 'MINIMAL'];
export const FIELD_CODES: Record<AttributeField, string[]> = {
  subject: ['PEOPLE', 'ANIMAL', 'PEOPLE_AND_ANIMAL', 'OBJECT_SCENE'],
  place: [
    'STUDIO',
    'INDOOR',
    'SEMI_OUTDOOR',
    'NATURE',
    'URBAN',
    'WATERSIDE',
    'UNKNOWN',
  ],
  time: ['DAY', 'BLUE_HOUR', 'GOLDEN_HOUR', 'NIGHT', 'UNKNOWN'],
  weather: ['CLEAR', 'OVERCAST', 'RAIN', 'SNOW', 'FOG', 'UNKNOWN'],
  light_source: ['NATURAL', 'STUDIO', 'INDOOR_LAMP', 'FLASH', 'UNKNOWN'],
  light_direction: ['FRONT', 'SIDE', 'BACK', 'DIFFUSE', 'UNKNOWN'],
  exposure: ['HIGH_KEY', 'NORMAL', 'LOW_KEY'],
  color: ['WARM', 'COOL', 'NEUTRAL', 'PASTEL', 'VIVID', 'MUTED', 'MONO'],
  shot_size: ['CLOSEUP', 'HALF', 'FULL', 'WIDE'],
  angle: ['EYE', 'HIGH', 'LOW'],
  people_count: ['NONE', 'ONE', 'TWO', 'SMALL_GROUP', 'LARGE_GROUP'],
  pose: ['CANDID', 'POSED', 'MOTION', 'NONE'],
  gaze: ['CAMERA', 'AWAY', 'SIDE_BACK', 'NONE'],
  mood: ['EMOTIONAL', 'CHEERFUL', 'CALM', 'ROMANTIC', 'ELEGANT', 'PLAYFUL'],
  look: LOOKS,
  look_2: LOOKS,
  look_3: LOOKS,
};

// 사진 이름표: LLM이 근거 사진을 번호 대신 이름표로 가리킨다
// 번호로 가리키면 목록을 세다가 밀리고(12장 이상에서 없는 번호), 번호에 순서 · 크기 의미가 생길 수 있다
// 요청마다 사진에 무작위로 하나씩 붙이고 응답 스키마는 이 목록 안에서만 고르게 고정한다. 저장하지 않는다
export const PHOTO_LABELS = [
  'k7',
  'q2',
  'm4',
  'x9',
  'b3',
  't6',
  'r1',
  'w8',
  'h5',
  'n2',
  'd7',
  'v4',
  'p9',
  'f3',
  'z6',
  'c8',
  'j1',
  's5',
  'g9',
  'y2',
  'u7',
  'a3',
  'e8',
  'k4',
  'q9',
  'm1',
  'x6',
  'b8',
  't3',
  'r5',
] as const;
