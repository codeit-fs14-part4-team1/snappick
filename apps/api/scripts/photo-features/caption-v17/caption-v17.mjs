// v17 짧은형 프롬프트로 사진 캡션을 만든다 (gpt-6-luna, reasoning none, detail high, 1장씩 1요청, 8장 동시)
// 사용: node --env-file=<snappick-rec/apps/api/.env> caption-v17.mjs <결과.captions.json> <사진 파일 ...>
//   예: node --env-file=../.env caption-v17.mjs out.captions.json /path/WED-1-1.webp /path/WED-1-2.webp
// 결과: <결과>.captions.json (id + 응답 칸), <결과>.meta.json (토큰, 시간, 오류)
// id는 "mock/<파일 이름에서 확장자 뺀 것>" 이다
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROMPT = readFileSync(join(HERE, 'caption-v17-short-en.txt'), 'utf8');
const SCHEMA = JSON.parse(readFileSync(join(HERE, 'schema-v17.json'), 'utf8'));
const FIELDS = Object.keys(SCHEMA.properties);
const [out, ...files] = process.argv.slice(2);
if (!out || files.length === 0)
  throw new Error('사용: caption-v17.mjs <결과.captions.json> <사진 파일 ...>');
const MIME = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

async function caption(file) {
  const image = `data:${MIME[extname(file).toLowerCase()] ?? 'image/webp'};base64,${readFileSync(file).toString('base64')}`;
  const body = {
    model: 'gpt-6-luna',
    instructions: PROMPT,
    reasoning: { effort: 'none' },
    max_output_tokens: 1500,
    store: false,
    input: [
      {
        role: 'user',
        content: [{ type: 'input_image', image_url: image, detail: 'high' }],
      },
    ],
    text: {
      format: {
        type: 'json_schema',
        name: 'photo_caption',
        strict: true,
        schema: SCHEMA,
      },
    },
  };
  for (let a = 0; a < 5; a++) {
    const t0 = Date.now();
    try {
      const r = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify(body),
      });
      const j = await r.json();
      const ms = Date.now() - t0;
      if (r.status === 429 || r.status >= 500) {
        await new Promise((s) => setTimeout(s, 2000 * 2 ** a));
        continue;
      }
      if (!r.ok)
        return {
          error: String(j.error?.message ?? r.status).slice(0, 200),
          ms,
        };
      const txt = j.output
        .find((o) => o.type === 'message')
        ?.content.find((c) => c.type === 'output_text')?.text;
      return {
        cap: JSON.parse(txt),
        in: j.usage.input_tokens,
        cached: j.usage.input_tokens_details?.cached_tokens ?? 0,
        out: j.usage.output_tokens,
        ms,
      };
    } catch (e) {
      if (a === 4) return { error: String(e.message ?? e).slice(0, 200) };
    }
  }
  return { error: 'retry' };
}

const caps = [];
const meta = [];
const put = (file, r) => {
  const id = `mock/${basename(file, extname(file))}`;
  const { cap, ...m } = r;
  meta.push({ id, ...m });
  if (cap) {
    const o = { id };
    for (const f of FIELDS) o[f] = cap[f];
    caps.push(o);
  }
};
put(files[0], await caption(files[0])); // 첫 요청은 혼자 보내 프롬프트 캐시를 만든다
let k = 1;
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (k < files.length) {
      const f = files[k++];
      put(f, await caption(f));
    }
  }),
);
caps.sort((a, b) => a.id.localeCompare(b.id));
meta.sort((a, b) => a.id.localeCompare(b.id));
const base = out.replace(/\.captions\.json$/, '');
writeFileSync(`${base}.captions.json`, JSON.stringify(caps, null, 1) + '\n');
writeFileSync(`${base}.meta.json`, JSON.stringify(meta, null, 1) + '\n');
const sum = (f) => meta.reduce((s, m) => s + (m[f] ?? 0), 0);
console.log(
  '캡션',
  caps.length,
  '오류',
  meta.filter((m) => m.error).length,
  '입력',
  sum('in'),
  '캐시',
  sum('cached'),
  '출력',
  sum('out'),
);
for (const m of meta.filter((m) => m.error)) console.log(' ', m.id, m.error);
