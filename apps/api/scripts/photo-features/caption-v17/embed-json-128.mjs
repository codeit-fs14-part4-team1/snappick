// 캡션을 JSON 문자열 그대로 임베딩한다 (사용자 벡터와 같은 입력 형식)
// 입력 글: 캡션에서 id를 뺀 객체를 아래 키 순서로 JSON.stringify (공백·줄바꿈 없음)
//   코드값은 영어 그대로, UNKNOWN도 넣고, 카테고리는 붙이지 않고, summary는 한국어 그대로
// 모델: text-embedding-3-small, dimensions 128, 지시문 없음
// photo_id는 DB photos.storage_location("/mock/photos/<파일>")으로 찾는다
// 사용: node --env-file=<snappick-rec/apps/api/.env> embed-json-128.mjs <입력.captions.json> <결과.vectors.json>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

export const KEY_ORDER = [
  'subject',
  'place',
  'time',
  'weather',
  'light_source',
  'light_direction',
  'exposure',
  'color',
  'shot_size',
  'angle',
  'people_count',
  'pose',
  'gaze',
  'mood',
  'look',
  'look_2',
  'look_3',
  'summary',
];
export const MODEL = 'text-embedding-3-small';
export const DIMENSIONS = 128;
export const toEmbeddingText = (caption) =>
  JSON.stringify(Object.fromEntries(KEY_ORDER.map((k) => [k, caption[k]])));

const [input, output] = process.argv.slice(2);
if (!input || !output)
  throw new Error(
    '사용: embed-json-128.mjs <입력.captions.json> <결과.vectors.json>',
  );
const caps = JSON.parse(readFileSync(input, 'utf8'));
for (const c of caps)
  for (const k of KEY_ORDER)
    if (c[k] === undefined) throw new Error(`${c.id}: ${k} 없음`);

const db = process.env.DATABASE_URL.split('?')[0];
const rows = execFileSync(
  'psql',
  [
    db,
    '-Atc',
    "select storage_location, id from photos where storage_location like '/mock/photos/%'",
  ],
  { encoding: 'utf8' },
)
  .trim()
  .split('\n');
const idByFile = new Map(
  rows.map((r) => {
    const [loc, id] = r.split('|');
    return [loc.replace('/mock/photos/', ''), id];
  }),
);

const items = caps.map((c) => {
  const file = `${c.id.replace(/^mock\//, '')}.webp`;
  const photo_id = idByFile.get(file);
  if (!photo_id) throw new Error(`DB에 없는 사진: ${file}`);
  return { photo_id, file, embedding_text: toEmbeddingText(c) };
});

const out = [];
let tokens = 0;
for (let i = 0; i < items.length; i += 100) {
  const chunk = items.slice(i, i + 100);
  const r = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: MODEL,
      dimensions: DIMENSIONS,
      input: chunk.map((x) => x.embedding_text),
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message ?? String(r.status));
  tokens += j.usage.prompt_tokens;
  const data = [...j.data].sort((a, b) => a.index - b.index);
  chunk.forEach((x, k) =>
    out.push({
      ...x,
      model: MODEL,
      dimensions: DIMENSIONS,
      embedding: data[k].embedding,
    }),
  );
}
writeFileSync(output, JSON.stringify(out) + '\n');
console.log(
  '벡터',
  out.length,
  '차원',
  out[0].embedding.length,
  '토큰',
  tokens,
);
