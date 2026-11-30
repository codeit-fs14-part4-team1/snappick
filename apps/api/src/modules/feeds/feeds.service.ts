import type { Prisma } from '../../generated/prisma/client.js';
import { Category, Region, Style } from '../../generated/prisma/enums.js';
import { prisma } from '../../lib/prisma.js';
import { toImageUrl } from '../../utils/asset-url.js';
import { nextCursor, readCursorTime, readOffset } from '../../utils/cursor.js';
import { HttpError } from '../../utils/http-error.js';
import {
  finalScores,
  interleave,
  spreadPhotographers,
} from '../recommendations/feed-score.js';
import { similarityRanks } from '../recommendations/photo-similarity.js';
import { measure, measureSync, StepTimer } from '../../utils/step-timer.js';
import { getUserPreferenceAlgorithm } from '../user-preferences/user-preference.config.js';
import { type FeedMetrics, isFeedMetricsEnabled } from './feed-metrics.js';
import {
  buildUserPreference,
  getMeanPreferenceReference,
  getUserPreferenceCaptions,
  getUserPreferencesAt,
} from '../user-preferences/user-preference.service.js';
import type { PhotosQuery } from './feeds.schema.js';
import {
  getListedPhotographerIds,
  isListedPhotographer,
} from './listed-photographers.js';

/**
 * 조회하는 계정. 비회원이면 둘 다 null
 * liked·saved는 일반 사용자(userId)일 때만 계산하고, 그 밖에는 false
 */
export type Viewer = {
  userId: string | null;
  photographerId: string | null;
};

const roundRating = (value: number | null): number | null =>
  value === null ? null : Math.round(value * 10) / 10;

async function likedPhotoIds(
  viewer: Viewer,
  photoIds: string[],
): Promise<Set<string>> {
  if (!viewer.userId || photoIds.length === 0) {
    return new Set();
  }
  const likes = await prisma.photo_likes.findMany({
    where: { user_id: viewer.userId, photo_id: { in: photoIds } },
    select: { photo_id: true },
  });
  return new Set(likes.map(({ photo_id }) => photo_id));
}

// ---------------------------------------------------------------------------
// GET /photos/{photoId}

export async function getPhotoDetail(photoId: string, viewer: Viewer) {
  const photo = await prisma.photos.findUnique({
    where: { id: photoId },
    include: {
      photographer: {
        select: {
          id: true,
          auth_account: { select: { nickname: true } },
          profile_image_url: true,
        },
      },
      photoKeyword: { select: { keyword: true }, orderBy: { id: 'asc' } },
      _count: { select: { photoLike: true } },
    },
  });
  if (!photo) {
    throw new HttpError(404, 'PHOTO_NOT_FOUND', '사진을 찾을 수 없어요.');
  }

  const { photographer } = photo;
  const [reviews, liked, save] = await Promise.all([
    prisma.reviews.aggregate({
      where: { photographer_id: photographer.id, deleted_at: null },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    likedPhotoIds(viewer, [photo.id]),
    viewer.userId
      ? prisma.photographer_saves.findUnique({
          where: {
            photographer_id_user_id: {
              photographer_id: photographer.id,
              user_id: viewer.userId,
            },
          },
          select: { user_id: true },
        })
      : null,
  ]);

  return {
    photoId: photo.id,
    imageUrl: toImageUrl(photo.storage_location),
    width: photo.width,
    height: photo.height,
    categories: photo.categories,
    styles: photo.styles,
    keywords: photo.photoKeyword.map(({ keyword }) => keyword),
    description: photo.description,
    likeCount: photo._count.photoLike,
    liked: liked.has(photo.id),
    createdAt: photo.created_at.toISOString(),
    photographer: {
      id: photographer.id,
      nickname: photographer.auth_account.nickname,
      profileImageUrl: toImageUrl(photographer.profile_image_url),
      ratingAvg: roundRating(reviews._avg.rating),
      reviewCount: reviews._count._all,
      saved: save !== null,
    },
  };
}

// ---------------------------------------------------------------------------
// GET /photographers/{photographerId}/photos

export async function getPhotographerPhotos(
  photographerId: string,
  query: {
    excludePhotoId?: string | undefined;
    cursor?: string | undefined;
    limit: number;
  },
  viewer: Viewer,
) {
  const photographer = await prisma.photographers.findUnique({
    where: { id: photographerId },
    select: { id: true, representativePhoto: { select: { photo_id: true } } },
  });
  if (!photographer) {
    throw new HttpError(
      404,
      'PHOTOGRAPHER_NOT_FOUND',
      '작가를 찾을 수 없어요.',
    );
  }
  // 노출 기준 미달 작가는 본인만 볼 수 있다 (PF-11)
  const isSelf = viewer.photographerId === photographerId;
  if (!isSelf && !(await isListedPhotographer(photographerId))) {
    throw new HttpError(403, 'PHOTOGRAPHER_NOT_READY', '준비 중인 작가예요.');
  }

  const key = `pg:${photographerId}:${query.excludePhotoId ?? ''}`;
  const offset = readOffset(query.cursor, key);
  const where: Prisma.photosWhereInput = {
    photographer_id: photographerId,
    ...(query.excludePhotoId && { id: { not: query.excludePhotoId } }),
  };

  const photoSelect = {
    id: true,
    storage_location: true,
    width: true,
    height: true,
    _count: { select: { photoLike: true } },
  } satisfies Prisma.photosSelect;

  // 대표 사진은 목록 맨 앞에 두고, 나머지는 최신순으로 이어 붙인다
  // (제외한 사진이 대표면 대표 없이 최신순)
  const representativeId = photographer.representativePhoto?.photo_id;
  const pinnedId =
    representativeId && representativeId !== query.excludePhotoId
      ? representativeId
      : undefined;
  const [totalCount, pinned] = await Promise.all([
    prisma.photos.count({ where }),
    pinnedId
      ? prisma.photos.findFirst({
          where: { ...where, id: pinnedId },
          select: photoSelect,
        })
      : null,
  ]);

  // 목록 = [대표, ...나머지 최신순]이라고 보고 offset을 나눠 계산한다
  // 첫 페이지는 대표 1장 + 나머지 limit-1장, 다음 페이지부터는 나머지에서 대표 1장만큼 앞당겨 가져옴
  const includePinned = pinned !== null && offset === 0;
  const restTake = includePinned ? query.limit - 1 : query.limit;
  const rest = await prisma.photos.findMany({
    where: pinned ? { AND: [where, { id: { not: pinned.id } }] } : where,
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    skip: pinned ? Math.max(0, offset - 1) : offset,
    take: restTake + 1,
    select: photoSelect,
  });
  const hasMore = rest.length > restTake;
  const page = [...(includePinned ? [pinned] : []), ...rest.slice(0, restTake)];
  const liked = await likedPhotoIds(
    viewer,
    page.map(({ id }) => id),
  );

  return {
    items: page.map((photo) => ({
      photoId: photo.id,
      imageUrl: toImageUrl(photo.storage_location),
      width: photo.width,
      height: photo.height,
      likeCount: photo._count.photoLike,
      liked: liked.has(photo.id),
      isRepresentative: photo.id === representativeId,
    })),
    totalCount,
    nextCursor: hasMore ? nextCursor(offset + query.limit, key) : null,
  };
}

// ---------------------------------------------------------------------------
// GET /photos

const CATEGORY_VALUES = new Set<string>(Object.values(Category));
const STYLE_VALUES = new Set<string>(Object.values(Style));
const REGION_VALUES = new Set<string>(Object.values(Region));

function assertValues(
  values: string[],
  allowed: Set<string>,
  code: string,
  message: string,
): void {
  if (values.some((value) => !allowed.has(value))) {
    throw new HttpError(400, code, message);
  }
}

const unique = <T>(values: T[]): T[] => [...new Set(values)];

/**
 * 추천순 점수 (사진 id → 최종 점수). 취향이 2개면 취향마다 하나씩 (1번 취향부터)
 * 순위 비율이 필터마다 달라지지 않게 필터와 상관없이 전체 사진으로 계산한다
 * baseTime 이후에 올라온 사진은 빼서, 스크롤 도중 새 사진 때문에 다른 사진의 비율이 바뀌지 않게 한다
 * 가치 점수 행이 없는 사진(등록 때 행을 못 만든 경우)은 같은 작가의 다른 사진 값으로 채운다
 * (작가 점수·새 작가 여부는 같은 작가 사진끼리 같은 값)
 * userId: 일반 사용자면 기준 시각 당시 취향으로 ① 유사도를 넣는다 (스크롤 중 좋아요는 새로고침 때 반영)
 */
async function recommendedScores(
  baseTime: Date,
  userId: string | null,
  timer?: StepTimer,
) {
  // ① 취향 유사도: 일반 사용자이고 기준 시각 당시 취향이 있을 때만
  const preference = userId
    ? await measure(timer, 'preference-read', () =>
        getUserPreferencesAt(userId, baseTime),
      )
    : null;
  // 취향마다 따로 유사도 순위 비율을 DB에서 구한다 (사진 벡터는 앱으로 가져오지 않는다)
  // 2개를 한 점수로 합치지 않고 취향별 목록을 5:5로 섞는다 (getPhotos의 interleave)
  const [photos, ...similarityRanksBySide] = await measure(
    timer,
    'similarity',
    () =>
      Promise.all([
        prisma.photos.findMany({
          where: { created_at: { lte: baseTime } },
          select: {
            id: true,
            photographer_id: true,
            valueScore: {
              select: {
                photo_score: true,
                photographer_score: true,
                is_new_photographer: true,
              },
            },
          },
        }),
        ...(preference?.embeddings ?? []).map((h) =>
          similarityRanks(h, baseTime),
        ),
      ]),
  );
  const byPhotographer = new Map(
    photos.flatMap(({ photographer_id, valueScore }) =>
      valueScore ? [[photographer_id, valueScore]] : [],
    ),
  );
  const valueScores = photos.map((photo) => {
    const score = photo.valueScore ?? byPhotographer.get(photo.photographer_id);
    return {
      photoId: photo.id,
      photoScore: photo.valueScore?.photo_score ?? 0,
      photographerScore: score?.photographer_score ?? 0,
      isNewPhotographer: score?.is_new_photographer ?? false,
    };
  });
  const scoreMaps = measureSync(timer, 'score', () =>
    similarityRanksBySide.length > 0
      ? similarityRanksBySide.map((ranks) =>
          finalScores(valueScores, undefined, ranks),
        )
      : [finalScores(valueScores)],
  );
  return {
    scoreMaps,
    method: preference?.method ?? null,
    version: preference?.version ?? null,
    photos: photos.length,
  };
}

export async function getPhotos(query: PhotosQuery, viewer: Viewer) {
  if (query.category !== undefined) {
    assertValues(
      [query.category],
      CATEGORY_VALUES,
      'INVALID_CATEGORY',
      '선택할 수 없는 카테고리예요.',
    );
  }
  assertValues(
    query.styles,
    STYLE_VALUES,
    'INVALID_STYLE',
    '선택할 수 없는 스타일이에요.',
  );
  assertValues(
    query.regions,
    REGION_VALUES,
    'INVALID_REGION',
    '선택할 수 없는 지역이에요.',
  );

  const category = query.category as Category | undefined;
  const styles = unique(query.styles) as Style[];
  const regions = unique(query.regions) as Region[];
  const keyword = query.keyword || undefined;
  const isRecommended = query.sort === 'recommended';
  // 추천순은 사용자 유형마다 목록이 달라진다 (1단계부터). 스크롤 도중 로그인·로그아웃하면 INVALID_CURSOR
  const viewerType = viewer.userId
    ? 'user'
    : viewer.photographerId
      ? 'photographer'
      : 'guest';

  const key = JSON.stringify([
    query.sort,
    isRecommended ? viewerType : null,
    category ?? null,
    [...styles].sort(),
    [...regions].sort(),
    keyword ?? null,
  ]);
  const offset = readOffset(query.cursor, key);
  // 추천순 첫 페이지(새로고침)에서만 사용자 취향을 만든다 (반영 안 된 좋아요 · 취소가 있을 때만, 규칙은 취향 모듈이 판단)
  // 기준 시각보다 먼저 끝내야 이번 목록부터 새 취향이 쓰인다. 실패해도 피드는 이전 취향으로 보여 준다
  // 측정값: FEED_METRICS_ENABLED=true이고 추천순일 때만 (feed-metrics.ts)
  const timer =
    isRecommended && isFeedMetricsEnabled() ? new StepTimer() : undefined;
  const started = performance.now();
  const heapBefore = process.memoryUsage().heapUsed;
  let rebuilt = false;
  if (isRecommended && viewer.userId && !query.cursor) {
    const outcome = await buildUserPreference(
      viewer.userId,
      new Date(),
      timer,
    ).catch((error: unknown) => {
      console.error('[user-preference] build failed', viewer.userId, error);
      return null;
    });
    rebuilt = outcome?.result === 'SAVED' || outcome?.result === 'CLEARED';
  }
  // 추천순은 첫 페이지 시각(기준 시각)을 커서에 담아 순서를 고정한다
  // 그 뒤에 올라온 사진은 이번 목록에서 빼서, 앞에 끼어들어 사진이 중복되지 않게 한다
  // 취향도 이 시각 이전에 만든 세트를 스크롤 내내 쓴다 (스크롤 중에는 만들지 않음)
  const baseTime = isRecommended
    ? (readCursorTime(query.cursor) ?? new Date())
    : null;

  const where: Prisma.photosWhereInput = {
    photographer_id: { in: await getListedPhotographerIds() },
    ...(baseTime && { created_at: { lte: baseTime } }),
    ...(category && { categories: { has: category } }),
    ...(styles.length > 0 && { styles: { hasSome: styles } }),
    ...(regions.length > 0 && {
      photographer: { regions: { hasSome: regions } },
    }),
    ...(keyword && {
      OR: [
        { description: { contains: keyword, mode: 'insensitive' } },
        {
          photographer: {
            auth_account: {
              nickname: { contains: keyword, mode: 'insensitive' },
            },
          },
        },
        {
          photoKeyword: {
            some: { keyword: { contains: keyword, mode: 'insensitive' } },
          },
        },
      ],
    }),
  };

  // 정렬 후보를 가볍게 가져와 서버에서 정렬한다
  // 사진 수가 수천 장을 넘으면 정렬을 SQL로 옮기기
  const candidates = await measure(timer, 'candidates', () =>
    prisma.photos.findMany({
      where,
      select: {
        id: true,
        photographer_id: true,
        created_at: true,
        _count: { select: { photoLike: true } },
      },
    }),
  );
  let scored: Awaited<ReturnType<typeof recommendedScores>> | null = null;
  const byLatest = (
    a: (typeof candidates)[number],
    b: (typeof candidates)[number],
  ) =>
    b.created_at.getTime() - a.created_at.getTime() || b.id.localeCompare(a.id);
  if (query.sort === 'latest') {
    candidates.sort(byLatest);
  } else if (query.sort === 'popular') {
    candidates.sort(
      (a, b) => b._count.photoLike - a._count.photoLike || byLatest(a, b),
    );
  } else if (baseTime) {
    // 취향이 2개면 취향별로 정렬한 목록을 한 장씩 번갈아 섞는다 (5:5)
    scored = await recommendedScores(baseTime, viewer.userId, timer);
    const { scoreMaps } = scored;
    measureSync(timer, 'sort', () => {
      const sorted = scoreMaps.map((scores) => {
        const scoreOf = (id: string) => scores.get(id) ?? 0;
        return [...candidates].sort(
          (a, b) => scoreOf(b.id) - scoreOf(a.id) || byLatest(a, b),
        );
      });
      candidates.splice(
        0,
        candidates.length,
        ...interleave(sorted, ({ id }) => id),
      );
    });
  }
  // 추천순은 정렬한 전체 목록에서 같은 작가가 연달아 나오지 않게 한 번 더 조정한다
  const ordered = isRecommended
    ? measureSync(timer, 'spread', () =>
        spreadPhotographers(
          candidates.map((photo) => ({
            id: photo.id,
            photographerId: photo.photographer_id,
          })),
        ),
      )
    : candidates;
  // 측정값을 켰을 때만: 이번 정렬에 쓴 취향 캡션 (시간 측정에는 넣지 않는다)
  const captions =
    timer && viewer.userId && scored?.version
      ? await getUserPreferenceCaptions(viewer.userId, scored.version)
      : [];
  // MEAN은 캡션이 없어, 평균을 만든 좋아요 사진들의 요약을 대신 보여 준다
  const meanReference =
    timer && viewer.userId && scored?.version && scored.method === 'MEAN'
      ? await getMeanPreferenceReference(viewer.userId, scored.version)
      : null;
  const metrics: FeedMetrics | undefined = timer && {
    algorithm: getUserPreferenceAlgorithm(),
    method: scored?.method ?? null,
    rebuilt,
    likes: timer.likes,
    captions,
    meanReference,
    sides: scored?.scoreMaps.length ?? 0,
    photos: scored?.photos ?? 0,
    steps: timer.steps,
    totalMs: Math.round((performance.now() - started) * 10) / 10,
    usage: timer.usage,
    heapDeltaMB:
      Math.round(
        ((process.memoryUsage().heapUsed - heapBefore) / 1024 / 1024) * 10,
      ) / 10,
  };

  const pageIds = ordered
    .slice(offset, offset + query.limit)
    .map(({ id }) => id);
  const [rows, liked] = await Promise.all([
    prisma.photos.findMany({
      where: { id: { in: pageIds } },
      select: {
        id: true,
        storage_location: true,
        width: true,
        height: true,
        photographer: {
          select: {
            id: true,
            auth_account: { select: { nickname: true } },
            profile_image_url: true,
          },
        },
        _count: { select: { photoLike: true } },
      },
    }),
    likedPhotoIds(viewer, pageIds),
  ]);
  const rowById = new Map(rows.map((row) => [row.id, row]));

  return {
    items: pageIds.flatMap((id) => {
      const photo = rowById.get(id);
      return photo
        ? [
            {
              photoId: photo.id,
              imageUrl: toImageUrl(photo.storage_location),
              width: photo.width,
              height: photo.height,
              photographer: {
                id: photo.photographer.id,
                nickname: photo.photographer.auth_account.nickname,
                profileImageUrl: toImageUrl(
                  photo.photographer.profile_image_url,
                ),
              },
              likeCount: photo._count.photoLike,
              liked: liked.has(photo.id),
            },
          ]
        : [];
    }),
    totalCount: candidates.length,
    nextCursor:
      offset + query.limit < candidates.length
        ? nextCursor(offset + query.limit, key, baseTime)
        : null,
    // 측정값을 켰을 때만 붙는다 (꺼져 있으면 응답 모양이 지금과 같음)
    ...(metrics && { metrics }),
  };
}
