// 작가 스타일 요약 집계 규칙 (style-summaries-v17.mts, style-distinctive-v17.mts가 쓴다)
// photo-vectors 모듈의 caption-fields.ts, style-summary.service.ts에서 DB·OpenAI를 쓰지 않는 부분만 그대로 옮겼다
// 이 폴더만 있어도 스크립트가 돌게 하려고 복사했다. 서비스 코드의 규칙을 바꾸면 여기도 같이 바꾼다
import { z } from 'zod';

export type Category =
  | 'WEDDING'
  | 'COUPLE'
  | 'FAMILY'
  | 'FRIENDS'
  | 'GRADUATION'
  | 'PROFILE'
  | 'EVENT'
  | 'PET'
  | 'ETC';

// 스타일 5개. look, look_2, look_3은 이 중 서로 다른 값을 순위대로 고른다
const LOOK_CODES = [
  'VINTAGE',
  'BRIGHT',
  'DREAMY',
  'CINEMATIC',
  'MINIMAL',
] as const;

// 칸과 코드값. 순서는 schema-v17.json과 같다 (비율이 같을 때 이 순서로 정렬한다)
export const CAPTION_FIELDS = {
  subject: ['PEOPLE', 'ANIMAL', 'PEOPLE_AND_ANIMAL', 'OBJECT_SCENE'],
  place: [
    'STUDIO',
    'INDOOR',
    'SEMI_OUTDOOR',
    'NATURE',
    'URBAN',
    'WATERSIDE',
    'UNKNOWN',
  ],
  time: ['DAY', 'BLUE_HOUR', 'GOLDEN_HOUR', 'NIGHT', 'UNKNOWN'],
  weather: ['CLEAR', 'OVERCAST', 'RAIN', 'SNOW', 'FOG', 'UNKNOWN'],
  light_source: ['NATURAL', 'STUDIO', 'INDOOR_LAMP', 'FLASH', 'UNKNOWN'],
  light_direction: ['FRONT', 'SIDE', 'BACK', 'DIFFUSE', 'UNKNOWN'],
  exposure: ['HIGH_KEY', 'NORMAL', 'LOW_KEY'],
  color: ['WARM', 'COOL', 'NEUTRAL', 'PASTEL', 'VIVID', 'MUTED', 'MONO'],
  shot_size: ['CLOSEUP', 'HALF', 'FULL', 'WIDE'],
  angle: ['EYE', 'HIGH', 'LOW'],
  people_count: ['NONE', 'ONE', 'TWO', 'SMALL_GROUP', 'LARGE_GROUP'],
  pose: ['CANDID', 'POSED', 'MOTION', 'NONE'],
  gaze: ['CAMERA', 'AWAY', 'SIDE_BACK', 'NONE'],
  mood: ['EMOTIONAL', 'CHEERFUL', 'CALM', 'ROMANTIC', 'ELEGANT', 'PLAYFUL'],
  look: LOOK_CODES,
  look_2: LOOK_CODES,
  look_3: LOOK_CODES,
} as const;

export type CaptionField = keyof typeof CAPTION_FIELDS;
export const CAPTION_FIELD_NAMES = Object.keys(
  CAPTION_FIELDS,
) as CaptionField[];

export const CaptionSchema = z.object({
  subject: z.enum(CAPTION_FIELDS.subject),
  place: z.enum(CAPTION_FIELDS.place),
  time: z.enum(CAPTION_FIELDS.time),
  weather: z.enum(CAPTION_FIELDS.weather),
  light_source: z.enum(CAPTION_FIELDS.light_source),
  light_direction: z.enum(CAPTION_FIELDS.light_direction),
  exposure: z.enum(CAPTION_FIELDS.exposure),
  color: z.enum(CAPTION_FIELDS.color),
  shot_size: z.enum(CAPTION_FIELDS.shot_size),
  angle: z.enum(CAPTION_FIELDS.angle),
  people_count: z.enum(CAPTION_FIELDS.people_count),
  pose: z.enum(CAPTION_FIELDS.pose),
  gaze: z.enum(CAPTION_FIELDS.gaze),
  mood: z.enum(CAPTION_FIELDS.mood),
  look: z.enum(CAPTION_FIELDS.look),
  look_2: z.enum(CAPTION_FIELDS.look_2),
  look_3: z.enum(CAPTION_FIELDS.look_3),
  summary: z.string(),
});

// 값이 없는 코드 (판단 불가, 해당 없음). 비율의 분모에서도 뺀다
const EMPTY_CODES = new Set(['UNKNOWN', 'NONE']);

const LOOK_LABELS: Record<(typeof LOOK_CODES)[number], string> = {
  VINTAGE: '필름·빈티지',
  BRIGHT: '화사한',
  DREAMY: '몽환적인',
  CINEMATIC: '시네마틱',
  MINIMAL: '미니멀',
};

// 코드의 한국어 표시 이름 (summary 문장, summary_text에 쓴다)
export const CAPTION_LABELS: { [F in CaptionField]: Record<string, string> } = {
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
  look: LOOK_LABELS,
  look_2: LOOK_LABELS,
  look_3: LOOK_LABELS,
  mood: {
    EMOTIONAL: '감성적',
    CHEERFUL: '밝고 경쾌한',
    CALM: '차분한',
    ROMANTIC: '로맨틱',
    ELEGANT: '우아한',
    PLAYFUL: '장난스러운',
  },
};

const CAPTION_FIELD_LABELS: { [F in CaptionField]: string } = {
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

const CATEGORY_LABELS: Record<Category, string> = {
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

export const labelOf = (field: CaptionField, code: string): string | null =>
  EMPTY_CODES.has(code) ? null : (CAPTION_LABELS[field][code] ?? null);

// 항목형 글: "카테고리: 웨딩 스냅. 피사체: 사람. ..."
function fieldsToText(parts: {
  categories?: readonly Category[];
  fields: Partial<Record<CaptionField, readonly string[]>>;
}): string {
  const lines: string[] = [];
  if (parts.categories && parts.categories.length > 0) {
    lines.push(
      `카테고리: ${parts.categories.map((c) => CATEGORY_LABELS[c]).join(', ')}`,
    );
  }
  for (const field of CAPTION_FIELD_NAMES) {
    const labels = (parts.fields[field] ?? [])
      .map((code) => labelOf(field, code))
      .filter((label): label is string => label !== null);
    if (labels.length > 0) {
      lines.push(`${CAPTION_FIELD_LABELS[field]}: ${labels.join(', ')}`);
    }
  }
  return lines.join('. ');
}

// 항목별 비율. 값이 없는 코드(UNKNOWN, NONE)는 분모에서도 뺀다
export type StyleStats = Record<string, Record<string, number>>;

// 글에 넣을 값: 비율이 이 이상인 코드를 높은 순으로 최대 2개
const TEXT_MIN_RATIO = 0.2;
const TEXT_MAX_CODES = 2;

export type PhotoCaptionRow = { categories: Category[]; caption: unknown };

const codeIndex = (field: string, code: string): number =>
  (CAPTION_FIELDS[field as CaptionField] as readonly string[]).indexOf(code);

export function aggregateStats(rows: PhotoCaptionRow[]): {
  stats: StyleStats;
  categories: { code: Category; ratio: number }[];
  photoCount: number;
} {
  const counts: Record<string, Record<string, number>> = {};
  const totals: Record<string, number> = {};
  const categoryCounts = new Map<Category, number>();
  let photoCount = 0;

  for (const row of rows) {
    const parsed = CaptionSchema.safeParse(row.caption);
    if (!parsed.success) continue;
    photoCount++;
    for (const field of CAPTION_FIELD_NAMES) {
      const code = parsed.data[field];
      if (labelOf(field, code) === null) continue;
      counts[field] ??= {};
      counts[field][code] = (counts[field][code] ?? 0) + 1;
      totals[field] = (totals[field] ?? 0) + 1;
    }
    for (const category of row.categories) {
      categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
    }
  }

  const stats: StyleStats = {};
  for (const [field, byCode] of Object.entries(counts)) {
    const total = totals[field] ?? 0;
    stats[field] = Object.fromEntries(
      Object.entries(byCode)
        // 비율이 같으면 코드 정의 순서로 (사진을 읽는 순서와 상관없이 결과가 같게)
        .sort(
          (a, b) =>
            b[1] - a[1] || codeIndex(field, a[0]) - codeIndex(field, b[0]),
        )
        .map(([code, n]) => [code, Math.round((n / total) * 1000) / 1000]),
    );
  }
  const categories = [...categoryCounts]
    .map(([code, n]) => ({ code, ratio: n / Math.max(photoCount, 1) }))
    .sort((a, b) => b.ratio - a.ratio);
  return { stats, categories, photoCount };
}

function topCodes(stats: StyleStats, field: CaptionField): string[] {
  return Object.entries(stats[field] ?? {})
    .filter(([, ratio]) => ratio >= TEXT_MIN_RATIO)
    .slice(0, TEXT_MAX_CODES)
    .map(([code]) => code);
}

/** 항목형 글 (summary_text) */
export function statsToText(
  stats: StyleStats,
  categories: { code: Category; ratio: number }[],
): string {
  const fields = Object.fromEntries(
    CAPTION_FIELD_NAMES.map((field) => [field, topCodes(stats, field)]),
  ) as Record<CaptionField, string[]>;
  return fieldsToText({
    categories: categories
      .filter(({ ratio }) => ratio >= TEXT_MIN_RATIO)
      .slice(0, 3)
      .map(({ code }) => code),
    fields,
  });
}

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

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

/** 사람이 읽는 요약 (summary). 예: "주로 야외 자연과 도심에서 자연광으로 찍어요. ..." */
export function statsToSentence(stats: StyleStats, photoCount: number): string {
  const label = (field: CaptionField, code: string) =>
    CAPTION_LABELS[field][code] ?? code;
  const labels = (field: CaptionField) =>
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
      `사진 ${photoCount}장 중 ${percent(lookRatio)}가 ${label('look', lookCode)} 스타일이에요.`,
    );
  }
  const shot = joinDot(labels('shot_size'));
  if (shot) {
    sentences.push(`${shot} 구도를 자주 써요.`);
  }
  return sentences.join(' ');
}
