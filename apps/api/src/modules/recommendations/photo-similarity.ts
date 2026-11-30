import { prisma } from '../../lib/prisma.js';

/**
 * 취향 벡터 하나에 대한 사진별 유사도 순위 비율 (0~1)을 DB에서 계산한다
 * - 사진 벡터를 앱으로 가져오지 않고 id와 순위 비율만 받는다 (사진 1,135장 기준 앱 메모리 약 45MB → 1MB대)
 * - pgvector(photo_features.embedding_vec, embedding에서 만드는 생성 컬럼)로 내적을 C에서 계산한다
 *   (<#>는 내적의 음수라 부호를 바꾼다. 사진 · 취향 벡터 모두 길이 1이라 내적 = 코사인)
 *   unnest로 배열을 풀어 더하던 방식보다 약 10배 빠르다 (1,135장 약 14ms → 1.5ms)
 * - 벡터가 있는 사진(embedding_vec가 있는 128차원)끼리만 비율을 매긴다
 * - percent_rank()는 feed-score.ts의 percentileRanks와 같은 값 (나보다 작은 값의 수 / (전체 − 1), 같은 값은 같은 비율)
 *   pgvector는 4바이트 실수로 저장해, 유사도가 거의 같은 사진끼리 앞뒤가 바뀔 수 있다 (1,135장 중 1장이 한 칸)
 * - baseTime 이후에 올라온 사진은 빼서, 스크롤 도중 새 사진 때문에 다른 사진의 비율이 바뀌지 않게 한다
 */
export async function similarityRanks(
  embedding: number[],
  baseTime: Date,
): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<{ photo_id: string; rank: number }[]>`
    WITH sims AS (
      SELECT f.photo_id, -(f.embedding_vec <#> ${embedding}::float8[]::vector) AS sim
      FROM photo_features f
      JOIN photos p ON p.id = f.photo_id
      WHERE f.embedding_vec IS NOT NULL
        AND p.created_at <= ${baseTime}
    )
    SELECT photo_id::text AS photo_id, percent_rank() OVER (ORDER BY sim) AS rank
    FROM sims
  `;
  return new Map(rows.map(({ photo_id, rank }) => [photo_id, Number(rank)]));
}
