import {
  DEFAULT_GOAL,
  FINAL_SCORE_WEIGHTS,
  GOAL_PRESETS,
  type Goal,
} from './feed-score.config.js';

export type ValueScore = {
  photoId: string;
  photoScore: number;
  photographerScore: number;
  isNewPhotographer: boolean;
};

/**
 * 전체 중 순위 비율 (0~1): 나보다 작은 값이 몇 %인가
 * - 단위가 다른 점수(유사도 0~1, 가치 점수 0~수백)를 0~1로 맞춘다
 * - 같은 값은 같은 비율을 받는다 (반응이 없는 사진은 모두 0)
 * - 순서만 보므로 log(1 + 값)을 먼저 해도 결과가 같다. 그래서 log는 따로 하지 않는다
 */
export function percentileRanks(values: number[]): number[] {
  if (values.length <= 1) {
    return values.map(() => 0);
  }
  // 정렬했을 때 값이 처음 나오는 자리 = 나보다 작은 값의 개수
  const lessCount = new Map<number, number>();
  [...values]
    .sort((a, b) => a - b)
    .forEach((value, index) => {
      if (!lessCount.has(value)) {
        lessCount.set(value, index);
      }
    });
  return values.map(
    (value) => (lessCount.get(value) ?? 0) / (values.length - 1),
  );
}

/**
 * 취향 2개 섞기 (노션 "사용자 벡터 로직 테스트 결과(3)": 취향 2개면 5:5)
 * 취향마다 따로 정렬한 목록을 앞에서부터 한 장씩 번갈아 꺼낸다 (1번 목록부터). 이미 꺼낸 사진은 건너뛴다
 * 취향마다 유사도 기준선이 달라(흔한 스타일의 취향은 모든 사진과 가깝다) 한 점수로 합치면 한쪽 취향이 묻힌다
 */
export function interleave<T>(lists: T[][], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i += 1) {
    for (const list of lists) {
      const item = list[i];
      if (item === undefined || seen.has(keyOf(item))) continue;
      seen.add(keyOf(item));
      result.push(item);
    }
  }
  return result;
}

/**
 * ③ 같은 작가 연속 조정 (추천 기획서 vol.2 6-1)
 * 위에서부터 채우며, 바로 앞과 같은 작가면 그 아래에서 다른 작가의 첫 사진을 먼저 올린다
 * 남은 사진이 모두 같은 작가면 그대로 이어 붙인다
 * 페이지를 자르기 전에 전체 목록에 한 번 적용해야 한다 (앞 페이지의 작가를 알아야 해서)
 */
export function spreadPhotographers<T extends { photographerId: string }>(
  sorted: T[],
): T[] {
  const remaining = [...sorted];
  const result: T[] = [];
  while (remaining.length > 0) {
    const last = result.at(-1)?.photographerId;
    const index = remaining.findIndex(
      ({ photographerId }) => photographerId !== last,
    );
    result.push(...remaining.splice(Math.max(index, 0), 1));
  }
  return result;
}

// 벡터가 없는 사진의 유사도 순위 비율 (중간값)
export const MISSING_SIMILARITY_RANK = 0.5;

/**
 * 유사도 순위 비율: 벡터가 있는 사진끼리 비율을 매기고, 벡터가 없는 사진은 중간값
 * (없는 사진을 비율 계산에 넣지 않아, 새 사진 수에 따라 다른 사진의 비율이 바뀌지 않는다)
 */
function similarityPercentiles(
  scores: ValueScore[],
  similarities: Map<string, number>,
): number[] {
  const known = scores.filter((s) => similarities.has(s.photoId));
  const ranks = percentileRanks(known.map((s) => similarities.get(s.photoId)!));
  const rankById = new Map(known.map((s, i) => [s.photoId, ranks[i] ?? 0]));
  return scores.map((s) => rankById.get(s.photoId) ?? MISSING_SIMILARITY_RANK);
}

/**
 * 사진별 최종 점수 (추천 기획서 vol.2 6-5)
 * ① = 취향 유사도의 순위 비율 (취향이 없으면 모두 0)
 * ② = 프리셋 비율 × (사진 점수 순위 비율, 작가 점수 순위 비율, 새 작가 보너스 0/1)
 * 최종 = a × ① + b × ②
 * scores: 순위 비율의 기준 집합. 필터와 상관없이 전체 사진을 넘겨야 같은 사진이 늘 같은 점수를 받는다
 * similarities: 취향 하나에 대한 사진별 유사도 (코사인). 없으면(비회원 · 작가 · 취향 없음) ①은 0
 *               취향이 2개면 취향마다 따로 부르고 목록을 interleave로 섞는다
 *               벡터가 없는 사진(캡션 · 임베딩 전인 새 사진)은 순위 비율 중간값(0.5)으로 본다
 *               (최하위로 두면 캡션 스위치가 꺼져 있거나 처리 전인 동안 새 사진이 추천에서 밀린다)
 */
export function finalScores(
  scores: ValueScore[],
  goal: Goal = DEFAULT_GOAL,
  similarities?: Map<string, number>,
): Map<string, number> {
  const weights = GOAL_PRESETS[goal];
  const photoRanks = percentileRanks(scores.map((s) => s.photoScore));
  const photographerRanks = percentileRanks(
    scores.map((s) => s.photographerScore),
  );
  const similarityRanks = similarities
    ? similarityPercentiles(scores, similarities)
    : scores.map(() => 0);

  return new Map(
    scores.map((score, index) => {
      const business =
        weights.photo * (photoRanks[index] ?? 0) +
        weights.photographer * (photographerRanks[index] ?? 0) +
        weights.newPhotographer * (score.isNewPhotographer ? 1 : 0);
      return [
        score.photoId,
        FINAL_SCORE_WEIGHTS.similarity * (similarityRanks[index] ?? 0) +
          FINAL_SCORE_WEIGHTS.business * business,
      ];
    }),
  );
}
