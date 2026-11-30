import { prisma } from '../../lib/prisma.js';

/**
 * 취향 벡터 하나에 대한 사진별 유사도 순위 비율 (0~1)을 DB에서 계산한다
 * - 사진 벡터를 앱으로 가져오지 않고 id와 순위 비율만 받는다 (사진 1,135장 기준 앱 메모리 약 45MB → 1MB대, 약 74ms → 13ms)
 * - 사진 · 취향 벡터 모두 길이 1이라 내적 = 코사인. 벡터가 있는 사진(128차원)끼리만 비율을 매긴다
 * - percent_rank()는 feed-score.ts의 percentileRanks와 같은 값 (나보다 작은 값의 수 / (전체 − 1), 같은 값은 같은 비율)
 * - baseTime 이후에 올라온 사진은 빼서, 스크롤 도중 새 사진 때문에 다른 사진의 비율이 바뀌지 않게 한다
 *
 * pgvector로 바꿀 때는 내적 식만 바꾸면 된다 (예: -(embedding_vec <#> h::vector))
 */
export async function similarityRanks(
  embedding: number[],
  baseTime: Date,
): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<{ photo_id: string; rank: number }[]>`
    WITH sims AS (
      SELECT
        f.photo_id,
        (SELECT sum(a * b) FROM unnest(f.embedding, ${embedding}::float8[]) AS t(a, b)) AS sim
      FROM photo_features f
      JOIN photos p ON p.id = f.photo_id
      WHERE cardinality(f.embedding) = ${embedding.length}
        AND p.created_at <= ${baseTime}
    )
    SELECT photo_id::text AS photo_id, percent_rank() OVER (ORDER BY sim) AS rank
    FROM sims
  `;
  return new Map(rows.map(({ photo_id, rank }) => [photo_id, Number(rank)]));
}
