import { prisma } from '../../lib/prisma.js';
import { toImageUrl } from '../../utils/asset-url.js';
import { nextCursor, readOffset } from '../../utils/cursor.js';

type PageQuery = { cursor?: string | undefined; limit: number };

// 작가 프로필·피드와 같은 방식으로 평균 별점을 소수 첫째 자리로 반올림
const roundRating = (value: number | null): number | null =>
  value === null ? null : Math.round(value * 10) / 10;

/**
 * MY 픽 > 좋아요한 사진 (GET /me/liked-photos)
 * 좋아요한 시각 최신순. 작가가 준비 중이어도 사용자가 고른 사진이라 그대로 보여 준다
 */
export async function getLikedPhotos(userId: string, query: PageQuery) {
  const key = 'liked-photos';
  const offset = readOffset(query.cursor, key);
  const where = { user_id: userId };

  const [totalCount, rows] = await Promise.all([
    prisma.photo_likes.count({ where }),
    prisma.photo_likes.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { photo_id: 'desc' }],
      skip: offset,
      take: query.limit + 1,
      select: {
        created_at: true,
        photo: {
          select: {
            id: true,
            storage_location: true,
            width: true,
            height: true,
            photographer: {
              select: {
                id: true,
                auth_account: { select: { nickname: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  return {
    items: rows.slice(0, query.limit).map(({ created_at, photo }) => ({
      photoId: photo.id,
      imageUrl: toImageUrl(photo.storage_location),
      width: photo.width,
      height: photo.height,
      photographer: {
        id: photo.photographer.id,
        nickname: photo.photographer.auth_account.nickname,
      },
      likedAt: created_at.toISOString(),
    })),
    totalCount,
    nextCursor:
      rows.length > query.limit ? nextCursor(offset + query.limit, key) : null,
  };
}

/**
 * MY 픽 > 저장한 작가 (GET /me/saved-photographers)
 * 저장한 시각 최신순. 카드 커버는 대표 사진(PF-12), 없으면 null
 * 카드의 평균 별점·리뷰 수는 이번 페이지 작가들의 리뷰를 한 번에 묶어 계산 (리뷰가 없으면 null · 0)
 */
export async function getSavedPhotographers(userId: string, query: PageQuery) {
  const key = 'saved-photographers';
  const offset = readOffset(query.cursor, key);
  const where = { user_id: userId };

  const [totalCount, rows] = await Promise.all([
    prisma.photographer_saves.count({ where }),
    prisma.photographer_saves.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { photographer_id: 'desc' }],
      skip: offset,
      take: query.limit + 1,
      select: {
        created_at: true,
        photographer: {
          select: {
            id: true,
            auth_account: { select: { nickname: true } },
            profile_image_url: true,
            categories: true,
            regions: true,
            representativePhoto: {
              select: { photo: { select: { storage_location: true } } },
            },
          },
        },
      },
    }),
  ]);

  const pageRows = rows.slice(0, query.limit);

  // 작가마다 따로 조회하지 않고 이번 페이지 작가들의 리뷰 통계를 한 번에 가져옴 (삭제된 리뷰 제외)
  const reviewStats = pageRows.length
    ? await prisma.reviews.groupBy({
        by: ['photographer_id'],
        where: {
          photographer_id: { in: pageRows.map((r) => r.photographer.id) },
          deleted_at: null,
        },
        _avg: { rating: true },
        _count: { _all: true },
      })
    : [];
  const statsByPhotographer = new Map(
    reviewStats.map((stat) => [stat.photographer_id, stat]),
  );

  return {
    items: pageRows.map(({ created_at, photographer }) => {
      const stats = statsByPhotographer.get(photographer.id);
      return {
        photographerId: photographer.id,
        nickname: photographer.auth_account.nickname,
        profileImageUrl: toImageUrl(photographer.profile_image_url),
        coverImageUrl: toImageUrl(
          photographer.representativePhoto?.photo.storage_location ?? null,
        ),
        categories: photographer.categories,
        regions: photographer.regions,
        ratingAvg: roundRating(stats?._avg.rating ?? null),
        reviewCount: stats?._count._all ?? 0,
        savedAt: created_at.toISOString(),
      };
    }),
    totalCount,
    nextCursor:
      rows.length > query.limit ? nextCursor(offset + query.limit, key) : null,
  };
}
