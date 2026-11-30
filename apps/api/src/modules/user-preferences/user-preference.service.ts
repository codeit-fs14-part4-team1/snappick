import type {
  FeatureAnalysisResult,
  PreferenceMethod,
} from '../../generated/prisma/client.js';
import { prisma } from '../../lib/prisma.js';
import {
  CAPTION_FIELDS,
  getUserPreferenceAlgorithm,
  isUserPreferenceLlmEnabled,
  type PreferenceAlgorithm,
  USER_PREFERENCE,
  USER_PREFERENCE_CLUSTER,
  USER_PREFERENCE_EMBEDDING,
  USER_PREFERENCE_LIMITS,
  USER_PREFERENCE_LLM,
  USER_PREFERENCE_SWEEP_BATCH,
} from './user-preference.config.js';
import {
  embedPreferenceTexts,
  type LlmUsage,
  requestPreferenceGroups,
} from './user-preference-ai.js';
import {
  completePreferenceCaption,
  toEmbeddingText,
} from './user-preference-caption.js';
import {
  assignPhotoLabels,
  buildPreferenceInput,
  type Caption,
  PROMPT_VERSION,
} from './user-preference-prompt.js';
import {
  type ClusterResult,
  clusterPhotoVectors,
  normalizedMean,
} from './user-preference-kmeans.js';
import { parsePreferenceResponse } from './user-preference-response.js';

/**
 * 사용자 취향 만들기 (추천 피드 ① 유사도의 h)
 *
 * 최근 좋아요 16장 → USER_PREFERENCE_ALGORITHM에 따라 (노션 "사용자 벡터 로직 테스트 결과(3)"의 이름)
 *   llm (기본, B3): (4장 이상 · API 켜짐) LLM 묶음 → 2장 이상 묶음만 → 칸 채우기 + 대표 사진 summary → 임베딩 (LLM)
 *   groupmeans (B2): (8장 이상 · API 켜짐) 벡터 K-means 묶음(두 군집 모두 4장 이상 · 실루엣 0.29) → 칸 채우기 → 임베딩 (GROUPMEANS)
 *   kmeans (B1): (8장 이상) 벡터 K-means 묶음(B2와 같은 기준) → 군집별 벡터 평균, API 없음 (KMEANS)
 *   mean (B0): 좋아요 사진 벡터 평균 (MEAN)
 * llm · groupmeans를 못 쓰거나(꺼짐 · 장수 부족 · 실패 · 상한) 어느 방식이든 묶음이 1개면 MEAN (결정 3: 취향 1개 유저는 단순 평균)
 * → user_preferences에 한 세트(1~2행) 저장 (최신 2세트 + 최근 1시간 세트 보관) → 로그 1줄
 *
 * 언제 만드나: 좋아요 · 취소 직후(requestUserPreferenceBuild) + 놓친 사용자를 1분마다 확인(refreshUserPreferences)
 * - MEAN · KMEANS는 API 호출이 없어 바뀔 때마다 다시 만든다
 * - LLM · GROUPMEANS는 마지막 생성 뒤 좋아요 · 취소가 4건 쌓이면 다시 만든다 (다른 방식에서 넘어오면 바로)
 * - 비용 장치(LLM · GROUPMEANS 공통): 같은 사용자 1분 간격, 사용자별 하루 20회, 전체 하루 200회. 걸리면 마지막 취향을 그대로 쓴다
 *
 * 사진 캡션 · 벡터는 photo_features에서 읽는다. 캡션이 없는 사진(분석 전 · 실패)은 빼고 센다
 * 저장 작가는 넣지 않는다 (priority를 쓸 곳이 없음)
 * - 피드는 취향 2개를 5:5로 섞는다 (노션 "사용자 벡터 로직 테스트 결과(3)"의 평가 방식, priority KEEP과 같음)
 * - 결정 5는 취향 2개를 MAX로 합치는 방식이었으나, 흔한 스타일의 취향이 모든 사진과 가까워 다른 취향이 묻혀 5:5로 바꿨다
 */

type PhotoForPreference = {
  photo_id: string;
  caption: Caption;
  embedding: number[];
};

type LatestSet = {
  version: Date;
  method: PreferenceMethod;
  source_interaction_at: Date;
};

// 만들 방식 (저장 method와 같은 이름). LLM · GROUPMEANS는 OpenAI를 부른다
export type BuildPlan = 'NONE' | 'CLEAR' | PreferenceMethod;

// API를 부르는 방식: 변화가 쌓였을 때만 다시 만들고 비용 장치를 거친다
const isApiMethod = (method: PreferenceMethod) =>
  method === 'LLM' || method === 'GROUPMEANS';

export type BuildOutcome =
  | { result: 'SKIPPED'; reason: string }
  | { result: 'CLEARED' }
  | {
      result: 'SAVED';
      method: PreferenceMethod;
      version: Date;
      sides: number;
      // LLM · 임베딩을 시도했다가 실패해 MEAN으로 저장했으면 그 이유
      llmFailure?: FeatureAnalysisResult;
    };

const LIKE_TYPES = ['LIKE', 'UNLIKE'] as const;

// ---------------------------------------------------------------------------
// 판단 (DB 없음, 테스트 대상)

/**
 * 알고리즘 · 장수로 이번에 쓸 방식을 고른다
 * llm · groupmeans는 API가 꺼져 있거나 장수가 모자라면 MEAN
 * (groupmeans · kmeans는 두 군집 모두 4장 이상이어야 나뉘므로 8장 미만이면 묶음 1개 → MEAN)
 */
function wantedMethod(
  algorithm: PreferenceAlgorithm,
  usableLikes: number,
  llmEnabled: boolean,
): PreferenceMethod {
  switch (algorithm) {
    case 'llm':
      return llmEnabled && usableLikes >= USER_PREFERENCE.llmMinLikes
        ? 'LLM'
        : 'MEAN';
    case 'groupmeans':
      return llmEnabled &&
        usableLikes >= 2 * USER_PREFERENCE_CLUSTER.minClusterSize
        ? 'GROUPMEANS'
        : 'MEAN';
    case 'kmeans':
      return usableLikes >= 2 * USER_PREFERENCE_CLUSTER.minClusterSize
        ? 'KMEANS'
        : 'MEAN';
    case 'mean':
      return 'MEAN';
  }
}

/**
 * 다시 만들지 정한다
 * usableLikes: 캡션 · 벡터가 있는 최근 좋아요 수 (최대 16)
 * changes: 마지막 생성 이후 좋아요 · 취소 수
 * algorithm: USER_PREFERENCE_ALGORITHM (없으면 llm)
 */
export function planUserPreferenceBuild(input: {
  usableLikes: number;
  latest: Pick<LatestSet, 'method'> | null;
  changes: number;
  llmEnabled: boolean;
  algorithm?: PreferenceAlgorithm;
}): BuildPlan {
  const { usableLikes, latest, changes, llmEnabled } = input;
  if (usableLikes === 0) return latest ? 'CLEAR' : 'NONE';
  const wanted = wantedMethod(
    input.algorithm ?? 'llm',
    usableLikes,
    llmEnabled,
  );
  if (!latest) return wanted;
  if (changes === 0) return 'NONE';
  // API를 부르지 않는 방식(MEAN · KMEANS)은 바뀔 때마다 다시 만든다
  if (!isApiMethod(wanted)) return wanted;
  // 최신이 다른 방식이면(MEAN에서 문턱을 넘음 · 알고리즘을 바꿈) 바로, 같은 방식끼리는 변화가 쌓였을 때만
  if (latest.method !== wanted) return wanted;
  return changes >= USER_PREFERENCE.rebuildAfterChanges ? wanted : 'NONE';
}

// 좋아요 사진 벡터 평균 → 길이 1 (사진 벡터도 길이 1)
export const meanVector = normalizedMean;

// LLM 실패 분류 (user_preference_states.last_attempt_result)
function classifyFailure(error: unknown): FeatureAnalysisResult {
  const message = error instanceof Error ? error.message : String(error);
  if (/flagged|refus/i.test(message)) return 'REFUSED';
  if (/형식|JSON|객체|이름표|묶음/.test(message)) return 'INVALID';
  return 'ERROR';
}

// 하루 상한의 "하루"는 한국 시간 날짜다 (한국 자정에 초기화). build_date에는 그 날짜를 저장한다
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const kstDate = (now: Date) => {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  return new Date(
    Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()),
  );
};

// ---------------------------------------------------------------------------
// 읽기

// 최근 좋아요 중 캡션 · 벡터가 있는 사진 (최신순, 최대 16장)
async function loadLikedPhotos(userId: string): Promise<PhotoForPreference[]> {
  const likes = await prisma.photo_likes.findMany({
    where: { user_id: userId },
    orderBy: [{ created_at: 'desc' }, { photo_id: 'desc' }],
    take: USER_PREFERENCE.likedCap,
    select: { photo_id: true, photo: { select: { feature: true } } },
  });
  return likes.flatMap(({ photo_id, photo }) => {
    const feature = photo.feature;
    if (
      !feature ||
      feature.embedding.length !== USER_PREFERENCE_EMBEDDING.dimensions ||
      CAPTION_FIELDS.some((field) => typeof feature[field] !== 'string')
    ) {
      return [];
    }
    const caption = Object.fromEntries(
      CAPTION_FIELDS.map((field) => [field, feature[field]]),
    ) as Caption;
    return [{ photo_id, caption, embedding: feature.embedding }];
  });
}

async function loadLatestSet(userId: string): Promise<LatestSet | null> {
  return prisma.user_preferences.findFirst({
    where: { user_id: userId },
    orderBy: { version: 'desc' },
    select: { version: true, method: true, source_interaction_at: true },
  });
}

/**
 * 피드에서 쓸 취향 (팀원 ① 유사도 연결용)
 * version을 주면 그 세트(커서에 적힌 버전), 없으면 최신 세트
 * 없으면 null → 취향이 없는 사람 (군집 골고루 노출)
 */
export async function getUserPreferences(userId: string, version?: Date) {
  const target = version ?? (await loadLatestSet(userId))?.version ?? null;
  if (!target) return null;
  const rows = await prisma.user_preferences.findMany({
    where: { user_id: userId, version: target },
    orderBy: { side: 'asc' },
    select: { side: true, method: true, embedding: true },
  });
  if (rows.length === 0) return null;
  return {
    version: target,
    method: rows[0]!.method,
    embeddings: rows.map(({ embedding }) => embedding),
  };
}

/**
 * 피드 기준 시각(baseTime) 당시의 취향: at 이전에 만든 세트 중 가장 최근
 * 추천 피드는 첫 페이지 시각을 커서에 담아 순서를 고정하므로, 같은 시각이면 스크롤 내내 같은 세트를 쓴다
 * (스크롤 중 좋아요로 새 세트가 생겨도 새로고침 전까지는 반영하지 않음. 보관 규칙이 1시간 동안 세트를 남긴다)
 */
export async function getUserPreferencesAt(userId: string, at: Date) {
  const latest = await prisma.user_preferences.findFirst({
    where: { user_id: userId, version: { lte: at } },
    orderBy: { version: 'desc' },
    select: { version: true },
  });
  return latest ? getUserPreferences(userId, latest.version) : null;
}

// ---------------------------------------------------------------------------
// 만들기

/**
 * 생성 중 표시를 잡는다 (같은 사용자를 동시에 두 번 만들지 않게)
 * 잡았으면 true. 오래된 표시는 실패로 보고 다시 잡을 수 있다
 */
async function claimBuilding(userId: string, now: Date): Promise<boolean> {
  await prisma.user_preference_states.upsert({
    where: { user_id: userId },
    create: { user_id: userId },
    update: {},
  });
  const staleBefore = new Date(
    now.getTime() - USER_PREFERENCE_LIMITS.buildingStaleMs,
  );
  const { count } = await prisma.user_preference_states.updateMany({
    where: {
      user_id: userId,
      OR: [{ building_since: null }, { building_since: { lt: staleBefore } }],
    },
    data: { building_since: now },
  });
  return count === 1;
}

const releaseBuilding = (userId: string) =>
  prisma.user_preference_states.update({
    where: { user_id: userId },
    data: { building_since: null },
  });

/**
 * LLM 비용 장치 확인. 걸렸으면 이유, 아니면 null
 * last_attempt_at은 LLM · GROUPMEANS 임베딩을 시도한 시각이다 (MEAN · KMEANS는 기록하지 않음)
 */
async function llmLimitReason(
  userId: string,
  now: Date,
): Promise<string | null> {
  const today = kstDate(now);
  const [state, total] = await Promise.all([
    prisma.user_preference_states.findUniqueOrThrow({
      where: { user_id: userId },
      select: { build_date: true, build_count: true, last_attempt_at: true },
    }),
    prisma.user_preference_states.aggregate({
      where: { build_date: today },
      _sum: { build_count: true },
    }),
  ]);
  if (
    state.last_attempt_at &&
    now.getTime() - state.last_attempt_at.getTime() <
      USER_PREFERENCE_LIMITS.minIntervalMs
  ) {
    return '같은 사용자 최소 간격';
  }
  const userCount =
    state.build_date?.getTime() === today.getTime() ? state.build_count : 0;
  if (userCount >= USER_PREFERENCE_LIMITS.dailyPerUser) {
    return '사용자 하루 상한';
  }
  if ((total._sum.build_count ?? 0) >= USER_PREFERENCE_LIMITS.dailyTotal) {
    return '전체 하루 상한';
  }
  return null;
}

// LLM 시도 기록 (성공 · 실패 모두 하루 횟수에 센다)
async function recordLlmAttempt(
  userId: string,
  now: Date,
  result: FeatureAnalysisResult,
) {
  const today = kstDate(now);
  const state = await prisma.user_preference_states.findUniqueOrThrow({
    where: { user_id: userId },
    select: { build_date: true, build_count: true },
  });
  const sameDay = state.build_date?.getTime() === today.getTime();
  await prisma.user_preference_states.update({
    where: { user_id: userId },
    data: {
      build_date: today,
      build_count: (sameDay ? state.build_count : 0) + 1,
      last_attempt_at: now,
      last_attempt_result: result,
    },
  });
}

type SideToSave = { caption: Caption | null; embedding: number[] };

// 새 세트 저장 + 오래된 세트 정리
async function saveSet(
  userId: string,
  version: Date,
  method: PreferenceMethod,
  sides: SideToSave[],
  sourceInteractionAt: Date,
) {
  await prisma.$transaction(async (tx) => {
    await tx.user_preferences.createMany({
      data: sides.map(({ caption, embedding }, i) => ({
        user_id: userId,
        version,
        side: i + 1,
        method,
        ...(caption ?? {}),
        embedding,
        embedding_model: USER_PREFERENCE_EMBEDDING.model,
        model: method === 'LLM' ? USER_PREFERENCE_LLM.model : null,
        prompt_version: method === 'LLM' ? PROMPT_VERSION : null,
        source_interaction_at: sourceInteractionAt,
      })),
    });
    // 최신 2세트와 최근 1시간 안의 세트를 빼고 지운다
    const versions = await tx.user_preferences.findMany({
      where: { user_id: userId },
      distinct: ['version'],
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const keepAfter = version.getTime() - USER_PREFERENCE.keepRecentMs;
    const old = versions
      .slice(USER_PREFERENCE.keepVersions)
      .map(({ version: v }) => v)
      .filter((v) => v.getTime() < keepAfter);
    if (old.length > 0) {
      await tx.user_preferences.deleteMany({
        where: { user_id: userId, version: { in: old } },
      });
    }
  });
}

// 생성 로그 1줄 (근거 사진은 DB에 저장하지 않고 여기에만 남긴다 → CloudWatch 7일)
function logBuild(entry: Record<string, unknown>) {
  console.log(`[user-preference] ${JSON.stringify(entry)}`);
}

type LlmSides = {
  sides: SideToSave[];
  log: Record<string, unknown>;
};

const clusterLog = (photos: PhotoForPreference[], result: ClusterResult) => {
  const photoId = (n: number) => photos[n - 1]!.photo_id;
  return {
    groups: result.clusters.map((cluster) => ({
      photo_ids: cluster.photo_numbers.map(photoId),
    })),
    silhouette: result.silhouette,
    iterations: result.iterations,
  };
};

// GROUPMEANS 군집 (API 없음). 묶음이 2개일 때만 임베딩으로 넘어간다
const clusterForGroupmeans = (photos: PhotoForPreference[]) =>
  clusterPhotoVectors(photos.map(({ embedding }) => embedding));

// GROUPMEANS (노션 B2): K-means 군집 → 칸 채우기(LLM 묶음과 같은 대표 사진 기준) → 임베딩. 실패하면 Error
async function buildGroupmeansSides(
  photos: PhotoForPreference[],
  result: ClusterResult,
): Promise<LlmSides> {
  const captions = photos.map(({ caption }) => caption);
  const completed = result.clusters.map((cluster, i) =>
    completePreferenceCaption(
      {
        group_name: `groupmeans-${i + 1}`,
        photo_numbers: cluster.photo_numbers,
        dominant_fields: {},
      },
      captions,
    ),
  );
  const { vectors } = await embedPreferenceTexts(
    completed.map(({ caption }) => toEmbeddingText(caption)),
  );
  const photoId = (n: number) => photos[n - 1]!.photo_id;
  return {
    sides: completed.map(({ caption }, i) => ({
      caption,
      embedding: vectors[i]!,
    })),
    log: {
      ...clusterLog(photos, result),
      representative_photo_ids: completed.map(({ review }) =>
        photoId(review.representative_photo_number),
      ),
    },
  };
}

// KMEANS (노션 B1): K-means 군집 → 군집별 벡터 평균. API 호출 없음
// 캡션은 설명용으로 LLM 흐름과 같은 칸 채우기 (대표 = 중심과 가장 가까운 사진)
// 묶음이 1개면 sides를 비워 돌려준다 → MEAN (결정 3)
function buildCentroidSides(photos: PhotoForPreference[]): LlmSides {
  const captions = photos.map(({ caption }) => caption);
  const result = clusterPhotoVectors(photos.map(({ embedding }) => embedding));
  if (result.clusters.length < 2) {
    return {
      sides: [],
      log: { ...clusterLog(photos, result), single_group: true },
    };
  }
  const completed = result.clusters.map((cluster, i) => ({
    cluster,
    ...completePreferenceCaption(
      {
        group_name: `kmeans-${i + 1}`,
        photo_numbers: cluster.photo_numbers,
        dominant_fields: {},
      },
      captions,
      { representative: cluster.representative_photo_number },
    ),
  }));
  const photoId = (n: number) => photos[n - 1]!.photo_id;
  return {
    sides: completed.map(({ caption, cluster }) => ({
      caption,
      embedding: cluster.centroid,
    })),
    log: {
      ...clusterLog(photos, result),
      representative_photo_ids: completed.map(({ cluster }) =>
        photoId(cluster.representative_photo_number),
      ),
    },
  };
}

// LLM 묶음 → 취향 캡션 → 임베딩. 실패하면 Error
// 2장 이상 묶음이 1개뿐이면 임베딩하지 않고 sides를 비워 돌려준다 → MEAN (결정 3)
async function buildLlmSides(photos: PhotoForPreference[]): Promise<LlmSides> {
  const captions = photos.map(({ caption }) => caption);
  const labels = assignPhotoLabels(photos.length);
  const { result, usage, attempts, ms } = await requestPreferenceGroups(
    buildPreferenceInput(captions, labels),
    (text) => parsePreferenceResponse(text, labels),
  );
  const kept = result.groups
    .filter(
      ({ photo_numbers }) =>
        photo_numbers.length >= USER_PREFERENCE.minGroupSize,
    )
    .slice(0, USER_PREFERENCE.maxGroups);
  if (kept.length === 0) {
    throw new Error('2장 이상인 묶음이 없습니다.');
  }
  const photoId = (n: number) => photos[n - 1]!.photo_id;
  const llmLog = { usage: usage satisfies LlmUsage, attempts, ms };
  if (kept.length === 1) {
    return {
      sides: [],
      log: {
        single_group: kept[0]!.photo_numbers.map(photoId),
        dropped_singletons: result.groups.length - kept.length,
        ...llmLog,
      },
    };
  }
  const completed = kept.map((group) =>
    completePreferenceCaption(group, captions),
  );
  const { vectors } = await embedPreferenceTexts(
    completed.map(({ caption }) => toEmbeddingText(caption)),
  );
  return {
    sides: completed.map(({ caption }, i) => ({
      caption,
      embedding: vectors[i]!,
    })),
    log: {
      groups: completed.map(({ review }) => ({
        photo_ids: review.photo_numbers.map(photoId),
        representative_photo_id: photoId(review.representative_photo_number),
        dominant_accepted: review.dominant_check.accepted,
      })),
      dropped_singletons: result.groups.length - kept.length,
      ...llmLog,
    },
  };
}

/**
 * 한 사용자의 취향을 필요하면 다시 만든다
 * now: 이번 생성의 기준 시각 (세트 version)
 */
export async function buildUserPreference(
  userId: string,
  now: Date = new Date(),
): Promise<BuildOutcome> {
  const [photos, latest, lastChange] = await Promise.all([
    loadLikedPhotos(userId),
    loadLatestSet(userId),
    prisma.user_interactions.findFirst({
      where: { user_id: userId, type: { in: [...LIKE_TYPES] } },
      orderBy: { created_at: 'desc' },
      select: { created_at: true },
    }),
  ]);
  const changes = latest
    ? await prisma.user_interactions.count({
        where: {
          user_id: userId,
          type: { in: [...LIKE_TYPES] },
          created_at: { gt: latest.source_interaction_at },
        },
      })
    : 0;
  const plan = planUserPreferenceBuild({
    usableLikes: photos.length,
    latest,
    changes,
    llmEnabled: isUserPreferenceLlmEnabled(),
    algorithm: getUserPreferenceAlgorithm(),
  });
  if (plan === 'NONE') return { result: 'SKIPPED', reason: '바뀐 것 없음' };

  if (!(await claimBuilding(userId, now))) {
    return { result: 'SKIPPED', reason: '이미 만드는 중' };
  }
  try {
    if (plan === 'CLEAR') {
      await prisma.user_preferences.deleteMany({ where: { user_id: userId } });
      logBuild({ user_id: userId, result: 'CLEARED' });
      return { result: 'CLEARED' };
    }

    // 이번 세트가 반영한 마지막 좋아요 · 취소 (기록이 없으면 지금: 시드처럼 좋아요만 있는 경우)
    const sourceInteractionAt = lastChange?.created_at ?? now;
    const meanSide = (): SideToSave[] => [
      { caption: null, embedding: meanVector(photos.map((p) => p.embedding)) },
    ];

    let method: PreferenceMethod = 'MEAN';
    let sides: SideToSave[] = [];
    let llmFailure: FeatureAnalysisResult | undefined;
    let llmLog: Record<string, unknown> = {};

    if (plan === 'KMEANS') {
      const built = buildCentroidSides(photos);
      if (built.sides.length > 0) {
        method = 'KMEANS';
        sides = built.sides;
      }
      llmLog = { kmeans: built.log };
    }

    if (plan === 'LLM' || plan === 'GROUPMEANS') {
      // GROUPMEANS는 군집부터 만든다 (API 없음). 묶음이 1개면 API를 부르지 않고 MEAN
      const clusters =
        plan === 'GROUPMEANS' ? clusterForGroupmeans(photos) : null;
      if (clusters && clusters.clusters.length < 2) {
        llmLog = {
          groupmeans: clusterLog(photos, clusters),
          single_group: true,
        };
      } else {
        const limit = await llmLimitReason(userId, now);
        if (limit) {
          // 상한에 걸리면 같은 방식의 마지막 취향을 그대로 쓴다. 취향이 없거나 다른 방식이면 MEAN으로 갱신한다
          if (latest?.method === plan) {
            logBuild({ user_id: userId, result: 'SKIPPED', reason: limit });
            return { result: 'SKIPPED', reason: limit };
          }
          llmLog = { llm_skipped: limit };
        } else {
          try {
            const built =
              plan === 'LLM'
                ? await buildLlmSides(photos)
                : await buildGroupmeansSides(photos, clusters!);
            // LLM 묶음이 1개면 sides가 비어 있다 → MEAN
            if (built.sides.length > 0) {
              method = plan;
              sides = built.sides;
            }
            // LLM 로그는 기존 모양 그대로 (CloudWatch에서 같은 키로 찾게)
            llmLog = plan === 'LLM' ? built.log : { groupmeans: built.log };
            await recordLlmAttempt(userId, now, 'OK');
          } catch (error) {
            llmFailure = classifyFailure(error);
            llmLog = {
              llm_failure: llmFailure,
              error: error instanceof Error ? error.message : String(error),
            };
            await recordLlmAttempt(userId, now, llmFailure);
          }
        }
      }
    }
    if (method === 'MEAN') sides = meanSide();

    await saveSet(userId, now, method, sides, sourceInteractionAt);
    logBuild({
      user_id: userId,
      result: 'SAVED',
      method,
      version: now.toISOString(),
      liked: photos.length,
      sides: sides.length,
      prompt_version: method === 'LLM' ? PROMPT_VERSION : null,
      ...llmLog,
    });
    return {
      result: 'SAVED',
      method,
      version: now,
      sides: sides.length,
      ...(llmFailure && { llmFailure }),
    };
  } finally {
    await releaseBuilding(userId);
  }
}

/**
 * 좋아요 · 취소 직후 호출 (응답을 기다리게 하지 않는다)
 * 실패해도 좋아요 요청에는 영향이 없고, 1분마다 도는 배치가 다시 확인한다
 */
export function requestUserPreferenceBuild(userId: string): void {
  void buildUserPreference(userId).catch((error: unknown) => {
    console.error('[user-preference] build failed', userId, error);
  });
}

/**
 * 놓친 사용자 다시 확인 (1분마다)
 * 다시 만들 후보만 고른다: 취향이 없거나, 최신이 MEAN · KMEANS이거나, LLM · GROUPMEANS 이후 좋아요 · 취소가 4건 이상
 * (최종 판단은 buildUserPreference → planUserPreferenceBuild. 상한에 걸린 사용자는 남을 수 있어 최근 활동 순으로 고른다)
 */
export async function refreshUserPreferences(now: Date = new Date()) {
  const rows = await prisma.$queryRaw<{ user_id: string }[]>`
    WITH latest AS (
      SELECT DISTINCT ON (user_id) user_id, method, source_interaction_at
      FROM user_preferences
      ORDER BY user_id, version DESC
    )
    SELECT i.user_id::text AS user_id
    FROM user_interactions i
    LEFT JOIN latest p ON p.user_id = i.user_id
    WHERE i.type IN ('LIKE', 'UNLIKE')
      AND (p.user_id IS NULL OR i.created_at > p.source_interaction_at)
      -- 취향이 없고 좋아요도 없는 사용자(전부 취소해 지운 경우)는 다시 고르지 않는다
      AND (
        p.user_id IS NOT NULL
        OR EXISTS (SELECT 1 FROM photo_likes l WHERE l.user_id = i.user_id)
      )
    GROUP BY i.user_id, p.method
    HAVING p.method IS NULL
      OR p.method NOT IN ('LLM', 'GROUPMEANS')
      OR COUNT(*) >= ${USER_PREFERENCE.rebuildAfterChanges}
    ORDER BY MAX(i.created_at) DESC
    LIMIT ${USER_PREFERENCE_SWEEP_BATCH}
  `;
  const counts: Record<string, number> = {};
  for (const { user_id } of rows) {
    const outcome = await buildUserPreference(user_id, now);
    const key =
      outcome.result === 'SAVED' ? `SAVED_${outcome.method}` : outcome.result;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return { checked: rows.length, ...counts };
}
