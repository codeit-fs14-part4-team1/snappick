/**
 * 취향 묶음 LLM 응답 검증
 * 바깥에서 온 값이라 스키마를 강제했더라도 한 번 더 검사한다 (이번 요청에 없는 이름표, 중복, 개수)
 * 근거 사진 이름표는 여기서 바로 좋아요 순서 번호(1부터)로 되돌린다. 이름표는 저장하지 않는다
 */

export type PreferenceGroup = {
  group_name: string;
  summary: string; // LLM이 쓴 요약. 서비스 취향 캡션에는 대표 사진 summary를 쓴다 (ablation B3)
  photo_numbers: number[]; // 근거 사진의 좋아요 순서 번호 (1부터)
  dominant_fields: Record<string, unknown>; // { 칸: 값 } 제안 (검증은 칸 채우기에서)
};

export type PreferenceResponse = {
  groups: PreferenceGroup[];
  priority: 'FIRST' | 'SECOND' | 'KEEP';
  artist_review: string;
};

const PRIORITIES = ['FIRST', 'SECOND', 'KEEP'] as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// dominant_fields [{ field, value }] → { 칸: 값 }. 같은 칸이 두 번 나오면 처음 값만 쓴다
function toFieldMap(value: unknown): Record<string, unknown> {
  const map: Record<string, unknown> = {};
  if (!Array.isArray(value)) return map;
  for (const item of value) {
    if (
      isObject(item) &&
      typeof item.field === 'string' &&
      !(item.field in map)
    ) {
      map[item.field] = item.value;
    }
  }
  return map;
}

/**
 * 응답 문자열 → 묶음 목록
 * labels: 이번 요청에 붙인 이름표 (labels.length = 좋아요 수)
 * 1장 묶음도 받는다. 버리는 건 서비스에서 한다 (실험에서 1장 묶음 수를 따로 세기 위해)
 * 형식이 다르면 Error를 던진다
 */
export function parsePreferenceResponse(
  text: string,
  labels: readonly string[],
): PreferenceResponse {
  let raw: unknown;
  try {
    raw = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  } catch {
    throw new Error('취향 응답이 JSON이 아닙니다.');
  }
  if (!isObject(raw)) {
    throw new Error('취향 응답이 객체가 아닙니다.');
  }

  const { captions, priority, artist_review } = raw;
  if (
    !Array.isArray(captions) ||
    captions.length < 1 ||
    captions.length > 2 ||
    typeof priority !== 'string' ||
    !(PRIORITIES as readonly string[]).includes(priority) ||
    (captions.length === 1 && priority === 'SECOND') ||
    typeof artist_review !== 'string'
  ) {
    throw new Error(
      '취향 응답의 captions · priority · artist_review 형식이 다릅니다.',
    );
  }

  const names = new Set<string>();
  const groups = captions.map((group: unknown, index): PreferenceGroup => {
    if (!isObject(group)) {
      throw new Error(`취향 ${index + 1}이 객체가 아닙니다.`);
    }
    const { group_name, summary, source_photo_ids, dominant_fields } = group;
    const photoNumbers = Array.isArray(source_photo_ids)
      ? source_photo_ids.map((id) =>
          typeof id === 'string' ? labels.indexOf(id) + 1 : 0,
        )
      : null;
    if (!photoNumbers || photoNumbers.some((n) => n < 1)) {
      throw new Error(
        `취향 ${index + 1}의 근거 사진 이름표가 이번 요청에 없습니다.`,
      );
    }
    if (
      typeof group_name !== 'string' ||
      !group_name.trim() ||
      names.has(group_name) ||
      typeof summary !== 'string' ||
      !summary.trim() ||
      photoNumbers.length < 1 ||
      new Set(photoNumbers).size !== photoNumbers.length ||
      (dominant_fields !== undefined && !Array.isArray(dominant_fields))
    ) {
      throw new Error(
        `취향 ${index + 1}의 이름 · 요약 · 근거 사진 형식이 다릅니다.`,
      );
    }
    names.add(group_name);
    return {
      group_name,
      summary,
      photo_numbers: photoNumbers,
      dominant_fields: toFieldMap(dominant_fields),
    };
  });

  return {
    groups,
    priority: priority as PreferenceResponse['priority'],
    artist_review,
  };
}
