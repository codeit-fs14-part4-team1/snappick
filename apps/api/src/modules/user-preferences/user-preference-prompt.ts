import { createHash, randomInt } from 'node:crypto';
import {
  ATTRIBUTE_FIELDS,
  type CaptionField,
  FIELD_CODES,
  PHOTO_LABELS,
} from './user-preference.config.js';

/**
 * 취향 묶음 LLM의 지시문 · 응답 스키마 · 입력
 * 지시문은 실험에서 검증한 v17(T507) + 저장 작가 0명 규칙 그대로다 (2층 · ablation과 같은 글, 버전 f414fcee)
 * 바꾸면 PROMPT_VERSION이 바뀌어 어떤 지시문으로 만든 취향인지 user_preferences.prompt_version에 남는다
 */

// 사진 캡션 한 장 (17칸 + summary)
export type Caption = Record<CaptionField, string>;

// 저장 작가 0명 규칙: 작가 목록이 비면 지시문의 작가 전제와 어긋나 응답 형식이 깨지고 없는 작가를 지어낸다
// 2층 비교 실험에서 이 문장을 붙인 쪽이 완료 2/9 → 9/9 (출력 토큰은 그대로)
// 서비스는 지금 저장 작가를 넣지 않으므로(결정 5) 항상 이 규칙이 적용된다
const NO_ARTIST_RULE =
  'artist_interactions may be empty. When it is empty there is no artist evidence: do not describe or invent any photographer or portfolio, set priority to KEEP, and state briefly in artist_review that no saved photographer was given.';

export const INSTRUCTIONS = `Infer distinct photo preferences from the liked photo records. Target two genuinely distinct preferences and return fewer if the photo evidence cannot support two. Propose each preference from the liked photos, cite the photo_id of every source photo, and write its summary as standalone Korean photo-caption prose. Do not introduce unsupported concrete details. Include only photos supporting all elements named for a preference. A lower-ranked look may support a broad style when the rest of the photo evidence is compatible; verify specific traits from their own evidence.

For each group, optionally propose a single dominant visual combination as dominant_fields. This must be a set of exact field codes jointly supported by more than half of the group's cited photos; omit stylistic details you cannot verify. The saved photographer is an independent interest signal and is not the author of the liked photos by assumption. Use the portfolio summary only to record whether one already photo-grounded preference receives distinctly stronger support; keep priority neutral if both or neither receive specific support. Keep artist-only directions separate in artist_review, without changing photo-derived captions or their source photo membership.

Return one JSON object: captions is an array of objects with group_name, summary, source_photo_ids, and dominant_fields (a list of field and value pairs, possibly empty). priority is FIRST, SECOND, or KEEP. artist_review is a short explanation. Return only JSON.

${NO_ARTIST_RULE}`;

// 지시문 버전 (sha256 앞 8자리)
export const PROMPT_VERSION = createHash('sha256')
  .update(INSTRUCTIONS)
  .digest('hex')
  .slice(0, 8);

/**
 * 응답 형식 강제 (Structured Outputs, strict)
 * - source_photo_ids: 사진 이름표(PHOTO_LABELS 중 하나)
 * - dominant_fields: 제안하는 칸만 담는 [{ field, value }] 목록 (빈 목록 가능)
 *   17칸 객체로 두면 칸이 다 보여 모델이 10칸 이상 채워 과반 검사에서 늘 탈락했다 → 목록으로 바꿈
 *   항목은 칸마다 따로 정의(anyOf)해서 그 칸의 코드만 고를 수 있다
 * - 개수(묶음 1~2개)와 "이번 요청에 붙인 이름표인지"는 user-preference-response.ts에서 검증한다
 * - priority · artist_review는 지시문 형식을 유지하려고 받지만 지금은 쓰지 않는다 (작가 입력 없음 → 항상 KEEP)
 */
export const RESPONSE_FORMAT = {
  type: 'json_schema',
  name: 'user_preference_inference',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['captions', 'priority', 'artist_review'],
    properties: {
      captions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'group_name',
            'summary',
            'source_photo_ids',
            'dominant_fields',
          ],
          properties: {
            group_name: { type: 'string' },
            summary: { type: 'string' },
            source_photo_ids: {
              type: 'array',
              items: { type: 'string', enum: [...PHOTO_LABELS] },
            },
            dominant_fields: {
              type: 'array',
              items: {
                anyOf: ATTRIBUTE_FIELDS.map((field) => ({
                  type: 'object',
                  additionalProperties: false,
                  required: ['field', 'value'],
                  properties: {
                    field: { type: 'string', enum: [field] },
                    value: { type: 'string', enum: FIELD_CODES[field] },
                  },
                })),
              },
            },
          },
        },
      },
      priority: { type: 'string', enum: ['FIRST', 'SECOND', 'KEEP'] },
      artist_review: { type: 'string' },
    },
  },
} as const;

/**
 * 요청 한 번에 쓸 사진 이름표 (고정 목록에서 무작위로 count개, 겹치지 않게)
 * labels[i] = 좋아요 i+1번째 사진의 이름표
 */
export function assignPhotoLabels(count: number): string[] {
  if (count > PHOTO_LABELS.length) {
    throw new Error(
      `좋아요 ${count}장은 이름표 수(${PHOTO_LABELS.length})보다 많습니다.`,
    );
  }
  const labels: string[] = [...PHOTO_LABELS];
  for (let i = labels.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [labels[i], labels[j]] = [labels[j]!, labels[i]!];
  }
  return labels.slice(0, count);
}

/**
 * LLM 입력: 사진마다 photo_id(이름표)를 맨 앞에 붙인다
 * artist_interactions는 실험과 같은 모양을 유지하려고 빈 배열로 보낸다 (저장 작가 0명 규칙)
 */
export function buildPreferenceInput(
  photos: Caption[],
  labels: readonly string[],
): string {
  if (labels.length !== photos.length) {
    throw new Error('사진 수와 이름표 수가 다릅니다.');
  }
  return JSON.stringify(
    {
      photos: photos.map((photo, i) => ({ photo_id: labels[i], ...photo })),
      artist_interactions: [],
    },
    null,
    2,
  );
}
