// 캡션 파일로 작가 스타일 요약을 다시 집계한다 (AGGREGATE 방식, LLM 없음)
// 집계 규칙은 서비스 코드 style-summary.service.ts의 aggregateStats, statsToText, statsToSentence와 같다 (style-lib.mts에 복사)
//   - 값이 없는 코드(UNKNOWN, NONE)는 비율의 분모에서도 뺀다
//   - 글에는 비율 20% 이상인 코드를 높은 순으로 최대 2개 넣는다 (카테고리는 최대 3개)
//   - 캡션이 3장 미만인 작가는 건너뛴다
// 작가와 카테고리는 DB photos(storage_location = "/mock/photos/<파일>")에서 가져온다. DB에는 쓰지 않는다
// 실행: apps/api 에서 (DATABASE_URL이 있는 .env 필요)
//   node --env-file=.env --import tsx <이 파일> <입력.captions.json> <결과.style-summaries.json>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  aggregateStats,
  statsToSentence,
  statsToText,
  type Category,
} from './style-lib.mts';

const MIN_PHOTOS = 3;
const [input, output] = process.argv.slice(2);
if (!input || !output)
  throw new Error(
    '사용: style-summaries-v17.mts <입력.captions.json> <결과.style-summaries.json>',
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

const groups = new Map<
  string,
  { nick: string; rows: { categories: Category[]; caption: unknown }[] }
>();
for (const c of caps) {
  const file = `${c.id.replace(/^mock\//, '')}.webp`;
  const p = byFile.get(file);
  if (!p) throw new Error(`DB에 없는 사진: ${file}`);
  const { id: _id, ...caption } = c;
  const g = groups.get(p.pid) ?? { nick: p.nick, rows: [] };
  g.rows.push({ categories: p.cats, caption });
  groups.set(p.pid, g);
}

const computedAt = new Date().toISOString();
const out = [];
for (const [pid, g] of groups) {
  const a = aggregateStats(g.rows);
  if (a.photoCount < MIN_PHOTOS) continue;
  out.push({
    photographer_id: pid,
    nickname: g.nick,
    photo_count: a.photoCount,
    method: 'AGGREGATE',
    caption_version: 'v17-short',
    computed_at: computedAt,
    summary: statsToSentence(a.stats, a.photoCount),
    summary_text: statsToText(a.stats, a.categories),
    stats: {
      ...a.stats,
      category: Object.fromEntries(
        a.categories.map(({ code, ratio }) => [
          code,
          Math.round(ratio * 1000) / 1000,
        ]),
      ),
    },
  });
}
out.sort((x, y) => y.photo_count - x.photo_count);
writeFileSync(output, JSON.stringify(out, null, 1) + '\n');
console.log(
  '작가',
  groups.size,
  '요약',
  out.length,
  '사진',
  out.reduce((s, o) => s + o.photo_count, 0),
);
process.exit(0);
