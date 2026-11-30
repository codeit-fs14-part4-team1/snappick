import {
  ATTRIBUTE_FIELDS,
  type AttributeField,
  CAPTION_FIELDS,
  isAttributeField,
} from './user-preference.config.js';
import type { Caption } from './user-preference-prompt.js';
import type { PreferenceGroup } from './user-preference-response.js';

/**
 * 묶음 → 취향 캡션 (LLM 재호출 없음. LLM 묶음 · K-means 군집 모두 이 함수로 채운다)
 * 칸마다: 공통값 → 우세 조합(근거 사진 과반에서 함께 나타날 때만) → 대표 사진 값
 * summary: 대표 사진의 summary (ablation B3. LLM summary보다 검색 정확도가 같거나 높았다)
 */

export type FieldSource = {
  type: 'shared' | 'dominant' | 'representative';
  photo_numbers: number[];
};

// 칸 채우기에 쓰는 묶음 정보 (LLM 묶음이든 코드 묶음이든)
export type CaptionGroup = Pick<
  PreferenceGroup,
  'group_name' | 'photo_numbers' | 'dominant_fields'
>;

/**
 * photos: 좋아요 사진 캡션 (좋아요 순서, group.photo_numbers가 이 순서의 번호)
 * representative: 대표 사진을 밖에서 정했으면 그 번호 (K-means는 군집 중심과 가장 가까운 사진)
 *                 없으면 아래 일치 횟수로 고른다 (LLM 묶음)
 */
export function completePreferenceCaption(
  group: CaptionGroup,
  photos: Caption[],
  options: { representative?: number } = {},
) {
  const numbers = [...group.photo_numbers].sort((a, b) => a - b);
  const value = (n: number, field: AttributeField) => photos[n - 1]![field];
  const first = numbers[0]!;

  // 공통값
  const shared = ATTRIBUTE_FIELDS.filter((field) =>
    numbers.every((n) => value(n, field) === value(first, field)),
  );
  const varying = ATTRIBUTE_FIELDS.filter((field) => !shared.includes(field));

  // 우세 조합 후보
  const ignored: { field: string; value: unknown; reason: string }[] = [];
  const proposed: [AttributeField, string][] = [];
  for (const [field, fieldValue] of Object.entries(group.dominant_fields)) {
    const reason = !isAttributeField(field)
      ? '알 수 없는 필드'
      : typeof fieldValue !== 'string'
        ? '문자열이 아님'
        : fieldValue === 'UNKNOWN'
          ? 'UNKNOWN'
          : shared.includes(field)
            ? value(first, field) === fieldValue
              ? '공통값과 같아 공통값으로 처리'
              : '공통값과 다름'
            : null;
    if (reason) ignored.push({ field, value: fieldValue, reason });
    else proposed.push([field as AttributeField, fieldValue as string]);
  }

  // 근거 사진 과반에서 함께 나타나는지
  const joint = numbers.filter((n) =>
    proposed.every(([field, fieldValue]) => value(n, field) === fieldValue),
  );
  const accepted = proposed.length > 0 && joint.length * 2 > numbers.length;
  const dominant = new Map(accepted ? proposed : []);
  const eligible = accepted ? joint : numbers;

  // 대표 사진: 공통이 아닌 칸에서 다른 근거 사진과 값이 같은 횟수가 가장 많은 사진
  // UNKNOWN은 세지 않고, 동점이면 좋아요 순서가 앞인 사진
  const score = (n: number) =>
    varying.reduce(
      (sum, field) =>
        value(n, field) === 'UNKNOWN'
          ? sum
          : sum +
            numbers.filter(
              (other) => other !== n && value(other, field) === value(n, field),
            ).length,
      0,
    );
  const scores = eligible
    .map((n) => ({ photo_number: n, score: score(n) }))
    .sort((a, b) => b.score - a.score || a.photo_number - b.photo_number);
  const representative = options.representative ?? scores[0]!.photo_number;

  const caption = Object.fromEntries([
    ...ATTRIBUTE_FIELDS.map((field) => [
      field,
      shared.includes(field)
        ? value(first, field)
        : (dominant.get(field) ?? value(representative, field)),
    ]),
    ['summary', photos[representative - 1]!.summary],
  ]) as Caption;

  const fields = Object.fromEntries(
    ATTRIBUTE_FIELDS.map((field): [string, FieldSource] => [
      field,
      shared.includes(field)
        ? { type: 'shared', photo_numbers: numbers }
        : dominant.has(field)
          ? { type: 'dominant', photo_numbers: joint }
          : { type: 'representative', photo_numbers: [representative] },
    ]),
  ) as Record<AttributeField, FieldSource>;

  return {
    caption,
    review: {
      group_name: group.group_name,
      photo_numbers: numbers,
      representative_photo_number: representative,
      representative_scores: scores,
      dominant_check: {
        proposed: group.dominant_fields,
        considered: Object.fromEntries(proposed),
        ignored,
        joint_photo_numbers: joint,
        accepted,
      },
      fields,
    },
  };
}

/**
 * 임베딩 입력 글: 캡션을 칸 순서(17칸 + summary)대로 JSON 한 줄로
 * 사진 벡터(photo_features.embedding)와 같은 형식이어야 유사도가 맞는다 (id · 카테고리 없음, 공백 없음, UNKNOWN 포함)
 */
export const toEmbeddingText = (caption: Caption): string =>
  JSON.stringify(
    Object.fromEntries(CAPTION_FIELDS.map((field) => [field, caption[field]])),
  );
