// 작가 스타일 요약 + 전체 비율(global) + 작가별 lift(distinctive)를 한 파일로 만든다
// - stats, photo_count, summary: style-summaries-v17.mts와 같다 (서비스 코드 aggregateStats, statsToSentence. style-lib.mts에 복사)
// - global: 전체 사진 기준 칸별 값 비율. 작가 stats와 같은 규칙 (UNKNOWN, NONE은 분모에서도 뺀다. category는 사진 수 대비 비율)
// - distinctive: 작가가 가진 모든 칸·값의 lift = 작가 비율 ÷ 전체 비율, 큰 순. 기준선으로 자르지 않는다
//   비율은 반올림 전 값으로 계산하고, ratio는 소수 셋째 자리, lift는 둘째 자리로 반올림한다
//   lift가 같으면 ratio 큰 순, 그다음 칸·값 이름 순
// 실행: apps/api 에서 (DATABASE_URL이 있는 .env 필요)
//   node --env-file=.env --import tsx <이 파일> <입력.captions.json> <결과.json>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  aggregateStats,
  CAPTION_FIELD_NAMES,
  CaptionSchema,
  labelOf,
  statsToSentence,
  type Category,
} from './style-lib.mts';

const MIN_PHOTOS = 3;
const [input, output] = process.argv.slice(2);
if (!input || !output)
  throw new Error(
    '사용: style-distinctive-v17.mts <입력.captions.json> <결과.json>',
  );
const caps = JSON.parse(readFileSync(input, 'utf8')) as ({
  id: string;
} & Record<string, string>)[];

const db = process.env.DATABASE_URL!.split('?')[0]!;
const sql = `select replace(p.storage_location, '/mock/photos/', ''), p.photographer_id, a.nickname, array_to_string(p.categories, ',')
  from photos p join photographers g on g.id = p.photographer_id join auth_accounts a on a.id = g.auth_account_id
  where p.storage_location like '/mock/photos/%'`;
const rows = execFileSync('psql', [db, '-AtF', '\t', '-c', sql], {
  encoding: 'utf8',
})
  .trim()
  .split('\n')
  .map((r) => r.split('\t'));
const byFile = new Map(
  rows.map(([file, pid, nick, cats]) => [
    file!,
    {
      pid: pid!,
      nick: nick!,
      cats: (cats ? cats.split(',') : []) as Category[],
    },
  ]),
);

type Row = { categories: Category[]; caption: unknown };
const all: Row[] = [];
const groups = new Map<string, { nick: string; rows: Row[] }>();
for (const c of caps) {
  const file = `${c.id.replace(/^mock\//, '')}.webp`;
  const p = byFile.get(file);
  if (!p) throw new Error(`DB에 없는 사진: ${file}`);
  const { id: _id, ...caption } = c;
  const row = { categories: p.cats, caption };
  all.push(row);
  const g = groups.get(p.pid) ?? { nick: p.nick, rows: [] };
  g.rows.push(row);
  groups.set(p.pid, g);
}

// 반올림 전 비율 (aggregateStats와 같은 규칙)
function rawRatios(list: Row[]): {
  photoCount: number;
  ratios: Record<string, Record<string, number>>;
} {
  const counts: Record<string, Record<string, number>> = {};
  const totals: Record<string, number> = {};
  let photoCount = 0;
  for (const row of list) {
    const parsed = CaptionSchema.safeParse(row.caption);
    if (!parsed.success) continue;
    photoCount++;
    for (const field of CAPTION_FIELD_NAMES) {
      const code = parsed.data[field];
      if (labelOf(field, code) === null) continue;
      (counts[field] ??= {})[code] = (counts[field][code] ?? 0) + 1;
      totals[field] = (totals[field] ?? 0) + 1;
    }
    for (const cat of row.categories) {
      (counts.category ??= {})[cat] = (counts.category[cat] ?? 0) + 1;
    }
  }
  totals.category = photoCount;
  const ratios: Record<string, Record<string, number>> = {};
  for (const [field, byCode] of Object.entries(counts)) {
    ratios[field] = Object.fromEntries(
      Object.entries(byCode).map(([code, n]) => [
        code,
        n / (totals[field] ?? 1),
      ]),
    );
  }
  return { photoCount, ratios };
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r2 = (x: number) => Math.round(x * 100) / 100;
const statsWithCategory = (list: Row[]) => {
  const a = aggregateStats(list);
  return {
    a,
    stats: {
      ...a.stats,
      category: Object.fromEntries(
        a.categories.map(({ code, ratio }) => [code, r3(ratio)]),
      ),
    },
  };
};

const globalRaw = rawRatios(all);
const globalAgg = statsWithCategory(all);
const photographers = [];
for (const [pid, g] of groups) {
  const { a, stats } = statsWithCategory(g.rows);
  if (a.photoCount < MIN_PHOTOS) continue;
  const mine = rawRatios(g.rows);
  const distinctive = [];
  for (const [field, byCode] of Object.entries(mine.ratios)) {
    for (const [value, ratio] of Object.entries(byCode)) {
      const base = globalRaw.ratios[field]?.[value];
      if (!base) continue;
      distinctive.push({ field, value, ratio, lift: ratio / base });
    }
  }
  distinctive.sort(
    (x, y) =>
      y.lift - x.lift ||
      y.ratio - x.ratio ||
      x.field.localeCompare(y.field) ||
      x.value.localeCompare(y.value),
  );
  photographers.push({
    photographer_id: pid,
    nickname: g.nick,
    photo_count: a.photoCount,
    summary: statsToSentence(a.stats, a.photoCount),
    stats,
    distinctive: distinctive.map((d) => ({
      field: d.field,
      value: d.value,
      ratio: r3(d.ratio),
      lift: r2(d.lift),
    })),
  });
}
photographers.sort((x, y) => y.photo_count - x.photo_count);
const out = {
  caption_version: 'v17-short',
  computed_at: new Date().toISOString(),
  global: { photo_count: globalAgg.a.photoCount, stats: globalAgg.stats },
  photographers,
};
writeFileSync(output, JSON.stringify(out, null, 1) + '\n');
console.log(
  '전체',
  out.global.photo_count,
  '작가',
  photographers.length,
  '작가당 distinctive',
  Math.min(...photographers.map((p) => p.distinctive.length)),
  '~',
  Math.max(...photographers.map((p) => p.distinctive.length)),
);
process.exit(0);
