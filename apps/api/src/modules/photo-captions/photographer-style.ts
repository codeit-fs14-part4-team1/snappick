import type { Category } from '../../generated/prisma/client.js';
import {
  ATTRIBUTE_FIELDS,
  FIELD_CODES,
  type AttributeField,
} from '../user-preferences/user-preference.config.js';

/**
 * 작가 스타일 집계 (LLM 없음, DB 없음)
 * 작가 사진들의 캡션 코드를 세어 칸별 비율(stats), 가장 많은 값, 요약 문장을 만든다
 * 서비스(photographer_features 저장)와 스크립트(원문 JSON 내보내기)가 같은 함수를 쓴다
 *
 * 규칙 (전달한 style-summaries-v17.json과 같다)
 * - 값이 없는 코드(UNKNOWN, NONE)는 비율의 분모에서도 뺀다
 * - 비율이 같으면 코드 정의 순서(FIELD_CODES)로 정렬한다 (사진을 읽는 순서와 상관없이 결과가 같게)
 * - category는 사진 수 대비 비율이라 합이 1을 넘을 수 있다
 */

export const STYLE_SUMMARY_VERSION = 'style-aggregate-v17';
// 캡션이 이만큼 있어야 작가 스타일을 만든다
export const STYLE_MIN_PHOTOS = 3;

export type StyleStats = Record<string, Record<string, number>>;
export type StyleCaption = Record<AttributeField, string>;
export type StylePhotoRow = { categories: Category[]; caption: unknown };

const EMPTY_CODES = new Set(['UNKNOWN', 'NONE']);
// 글에 넣을 값: 비율이 이 이상인 코드를 높은 순으로 최대 2개
const TEXT_MIN_RATIO = 0.2;
const TEXT_MAX_CODES = 2;

/** 17칸이 모두 정해진 코드인 캡션만 센다 (summary는 집계에 쓰지 않는다) */
export function parseStyleCaption(value: unknown): StyleCaption | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  for (const field of ATTRIBUTE_FIELDS) {
    const code = record[field];
    if (typeof code !== 'string' || !FIELD_CODES[field].includes(code)) {
      return null;
    }
  }
  return Object.fromEntries(
    ATTRIBUTE_FIELDS.map((field) => [field, record[field]]),
  ) as StyleCaption;
}

const codeIndex = (field: string, code: string): number =>
  (FIELD_CODES[field as AttributeField] ?? []).indexOf(code);

type Counts = {
  photoCount: number;
  counts: Record<string, Record<string, number>>;
  totals: Record<string, number>;
  // 값이 없는 코드만 있는 칸에서 가장 많은 값을 고를 때 쓴다
  emptyCounts: Record<string, Record<string, number>>;
};

function countCodes(rows: StylePhotoRow[]): Counts {
  const result: Counts = {
    photoCount: 0,
    counts: {},
    totals: {},
    emptyCounts: {},
  };
  for (const row of rows) {
    const caption = parseStyleCaption(row.caption);
    if (!caption) continue;
    result.photoCount++;
    for (const field of ATTRIBUTE_FIELDS) {
      const code = caption[field];
      const target = EMPTY_CODES.has(code) ? result.emptyCounts : result.counts;
      target[field] ??= {};
      target[field][code] = (target[field][code] ?? 0) + 1;
      if (!EMPTY_CODES.has(code)) {
        result.totals[field] = (result.totals[field] ?? 0) + 1;
      }
    }
    for (const category of row.categories) {
      result.counts.category ??= {};
      result.counts.category[category] =
        (result.counts.category[category] ?? 0) + 1;
    }
  }
  result.totals.category = result.photoCount;
  return result;
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;
const byRatio = (field: string) => (a: [string, number], b: [string, number]) =>
  b[1] - a[1] || codeIndex(field, a[0]) - codeIndex(field, b[0]);

/** 반올림 전 비율 (lift 계산용) */
function rawRatios(counts: Counts): StyleStats {
  const ratios: StyleStats = {};
  for (const [field, byCode] of Object.entries(counts.counts)) {
    const total = counts.totals[field] ?? 1;
    ratios[field] = Object.fromEntries(
      Object.entries(byCode).map(([code, n]) => [code, n / total]),
    );
  }
  return ratios;
}

export type StyleAggregate = {
  photoCount: number;
  // 칸별 비율 (큰 순, 소수 셋째 자리). category 포함
  stats: StyleStats;
  // 칸(subject~mood, look 1~3)마다 가장 많은 값 1개
  topValues: Record<AttributeField, string | null>;
  raw: Counts;
};

export function aggregateStyle(rows: StylePhotoRow[]): StyleAggregate {
  const raw = countCodes(rows);
  const stats: StyleStats = {};
  for (const field of [...ATTRIBUTE_FIELDS, 'category']) {
    const byCode = raw.counts[field];
    if (!byCode) continue;
    const total = raw.totals[field] ?? 0;
    const sorted = Object.entries(byCode).sort(
      // category는 정의 순서가 없어서 비율이 같으면 처음 센 순서를 따른다
      field === 'category' ? (a, b) => b[1] - a[1] : byRatio(field),
    );
    stats[field] = Object.fromEntries(
      sorted.map(([code, n]) => [code, round3(n / total)]),
    );
  }
  // 가장 많은 값: UNKNOWN · NONE을 뺀 값 중 1위. 그런 값이 없으면 UNKNOWN · NONE 중 많은 것
  // (예: 펫 작가의 people_count는 전부 NONE이라 NONE이 된다)
  const topValues = Object.fromEntries(
    ATTRIBUTE_FIELDS.map((field) => {
      const pick = (byCode?: Record<string, number>) =>
        byCode
          ? (Object.entries(byCode).sort(byRatio(field))[0]?.[0] ?? null)
          : null;
      return [field, pick(raw.counts[field]) ?? pick(raw.emptyCounts[field])];
    }),
  ) as Record<AttributeField, string | null>;
  return { photoCount: raw.photoCount, stats, topValues, raw };
}

// ---------- 글 ----------

const LOOK_LABELS: Record<string, string> = {
  VINTAGE: '필름·빈티지',
  BRIGHT: '화사한',
  DREAMY: '몽환적인',
  CINEMATIC: '시네마틱',
  MINIMAL: '미니멀',
};

// 코드의 한국어 표시 이름 (UNKNOWN · NONE은 글에 넣지 않아 이름이 없다)
const CAPTION_LABELS: Record<AttributeField, Record<string, string>> = {
  subject: {
    PEOPLE: '사람',
    ANIMAL: '동물',
    PEOPLE_AND_ANIMAL: '사람과 동물',
    OBJECT_SCENE: '사물·풍경',
  },
  place: {
    STUDIO: '스튜디오',
    INDOOR: '실내',
    SEMI_OUTDOOR: '반야외',
    NATURE: '야외 자연',
    URBAN: '도심',
    WATERSIDE: '물가',
  },
  time: {
    DAY: '낮',
    BLUE_HOUR: '블루아워',
    GOLDEN_HOUR: '골든아워',
    NIGHT: '밤',
  },
  weather: {
    CLEAR: '맑음',
    OVERCAST: '흐림',
    RAIN: '비',
    SNOW: '눈',
    FOG: '안개',
  },
  light_source: {
    NATURAL: '자연광',
    STUDIO: '스튜디오 조명',
    INDOOR_LAMP: '실내 조명',
    FLASH: '플래시',
  },
  light_direction: {
    FRONT: '순광',
    SIDE: '측광',
    BACK: '역광',
    DIFFUSE: '확산광',
  },
  exposure: {
    HIGH_KEY: '밝은 하이키',
    NORMAL: '보통 노출',
    LOW_KEY: '어두운 로우키',
  },
  color: {
    WARM: '따뜻한 톤',
    COOL: '차가운 톤',
    NEUTRAL: '중성 톤',
    PASTEL: '파스텔',
    VIVID: '고채도',
    MUTED: '저채도',
    MONO: '흑백',
  },
  shot_size: {
    CLOSEUP: '클로즈업',
    HALF: '상반신',
    FULL: '전신',
    WIDE: '원경',
  },
  angle: { EYE: '눈높이', HIGH: '하이앵글', LOW: '로우앵글' },
  people_count: {
    ONE: '1명',
    TWO: '2명',
    SMALL_GROUP: '3~5명',
    LARGE_GROUP: '6명 이상',
  },
  pose: { CANDID: '자연스러운 순간', POSED: '연출 포즈', MOTION: '움직임' },
  gaze: { CAMERA: '카메라 응시', AWAY: '시선 외면', SIDE_BACK: '옆·뒷모습' },
  mood: {
    EMOTIONAL: '감성적',
    CHEERFUL: '밝고 경쾌한',
    CALM: '차분한',
    ROMANTIC: '로맨틱',
    ELEGANT: '우아한',
    PLAYFUL: '장난스러운',
  },
  look: LOOK_LABELS,
  look_2: LOOK_LABELS,
  look_3: LOOK_LABELS,
};

const FIELD_LABELS: Record<AttributeField, string> = {
  subject: '피사체',
  place: '장소',
  time: '시간',
  weather: '날씨',
  light_source: '광원',
  light_direction: '빛 방향',
  exposure: '노출',
  color: '색감',
  shot_size: '샷 크기',
  angle: '앵글',
  people_count: '인원',
  pose: '포즈',
  gaze: '시선',
  mood: '분위기',
  look: '스타일',
  look_2: '스타일 2순위',
  look_3: '스타일 3순위',
};

const CATEGORY_LABELS: Record<string, string> = {
  WEDDING: '웨딩 스냅',
  COUPLE: '커플 스냅',
  FAMILY: '가족 스냅',
  FRIENDS: '우정 스냅',
  GRADUATION: '졸업 스냅',
  PROFILE: '프로필',
  EVENT: '행사',
  PET: '펫',
  ETC: '기타',
};

const labelOf = (field: AttributeField, code: string): string | null =>
  EMPTY_CODES.has(code) ? null : (CAPTION_LABELS[field][code] ?? null);

function topCodes(stats: StyleStats, field: string): string[] {
  return Object.entries(stats[field] ?? {})
    .filter(([, ratio]) => ratio >= TEXT_MIN_RATIO)
    .slice(0, TEXT_MAX_CODES)
    .map(([code]) => code);
}

/** 항목형 글 (원문 JSON의 summary_text): "카테고리: 웨딩 스냅. 피사체: 사람. ..." */
export function statsToText(stats: StyleStats): string {
  const lines: string[] = [];
  const categories = Object.entries(stats.category ?? {})
    .filter(([, ratio]) => ratio >= TEXT_MIN_RATIO)
    .slice(0, 3)
    .map(([code]) => CATEGORY_LABELS[code] ?? code);
  if (categories.length > 0) lines.push(`카테고리: ${categories.join(', ')}`);
  for (const field of ATTRIBUTE_FIELDS) {
    const labels = topCodes(stats, field)
      .map((code) => labelOf(field, code))
      .filter((label): label is string => label !== null);
    if (labels.length > 0) {
      lines.push(`${FIELD_LABELS[field]}: ${labels.join(', ')}`);
    }
  }
  return lines.join('. ');
}

// 마지막 글자의 받침에 따라 조사를 고른다 (한글이 아니면 받침 없는 것으로)
function hasBatchim(word: string): boolean {
  const code = word.charCodeAt(word.length - 1);
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
}
function hasRieulBatchim(word: string): boolean {
  const code = word.charCodeAt(word.length - 1);
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 === 8;
}
const and = (a: string, b: string) => `${a}${hasBatchim(a) ? '과' : '와'} ${b}`;
const by = (word: string) =>
  `${word}${hasBatchim(word) && !hasRieulBatchim(word) ? '으로' : '로'}`;

/** 스타일 요약 문장 (photographer_features.summary). 예: "주로 야외 자연과 도심에서 자연광으로 찍어요. ..." */
export function statsToSentence(stats: StyleStats, photoCount: number): string {
  const label = (field: AttributeField, code: string) =>
    CAPTION_LABELS[field][code] ?? code;
  const labels = (field: AttributeField) =>
    topCodes(stats, field).map((code) => label(field, code));
  const joinAnd = (words: string[]) =>
    words.length === 2
      ? and(words[0] as string, words[1] as string)
      : (words[0] ?? '');
  const joinDot = (words: string[]) => words.join('·');

  const sentences: string[] = [];
  const place = joinAnd(labels('place'));
  const light = joinAnd(labels('light_source'));
  if (place || light) {
    sentences.push(
      `주로 ${[place && `${place}에서`, light && by(light)].filter(Boolean).join(' ')} 찍어요.`,
    );
  }
  const color = joinDot(labels('color'));
  const mood = joinDot(labels('mood'));
  if (color || mood) {
    sentences.push(
      [color && `색감은 ${color}`, mood && `분위기는 ${mood} 쪽`]
        .filter(Boolean)
        .join(', ') + '이 많아요.',
    );
  }
  const [lookCode] = topCodes(stats, 'look');
  const lookRatio = lookCode ? (stats.look?.[lookCode] ?? 0) : 0;
  if (lookCode && lookRatio >= 0.4) {
    sentences.push(
      `사진 ${photoCount}장 중 ${Math.round(lookRatio * 100)}%가 ${label('look', lookCode)} 스타일이에요.`,
    );
  }
  const shot = joinDot(labels('shot_size'));
  if (shot) sentences.push(`${shot} 구도를 자주 써요.`);
  return sentences.join(' ');
}

// ---------- 작가별 lift (원문 JSON의 distinctive) ----------

export type DistinctiveItem = {
  field: string;
  value: string;
  ratio: number;
  lift: number;
};

/**
 * 작가가 가진 모든 칸 · 값의 lift = 작가 비율 ÷ 전체 비율, 큰 순. 기준선으로 자르지 않는다
 * 반올림 전 비율로 계산하고 ratio는 소수 셋째 자리, lift는 둘째 자리로 반올림한다
 * lift가 같으면 ratio 큰 순, 그다음 칸 · 값 이름 순
 */
export function distinctiveOf(
  mine: StyleAggregate,
  all: StyleAggregate,
): DistinctiveItem[] {
  const mineRatios = rawRatios(mine.raw);
  const globalRatios = rawRatios(all.raw);
  const items: DistinctiveItem[] = [];
  for (const [field, byCode] of Object.entries(mineRatios)) {
    for (const [value, ratio] of Object.entries(byCode)) {
      const base = globalRatios[field]?.[value];
      if (!base) continue;
      items.push({ field, value, ratio, lift: ratio / base });
    }
  }
  items.sort(
    (x, y) =>
      y.lift - x.lift ||
      y.ratio - x.ratio ||
      x.field.localeCompare(y.field) ||
      x.value.localeCompare(y.value),
  );
  return items.map((item) => ({
    ...item,
    ratio: round3(item.ratio),
    lift: Math.round(item.lift * 100) / 100,
  }));
}
