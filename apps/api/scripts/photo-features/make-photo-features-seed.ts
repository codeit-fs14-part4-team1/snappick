import { readFileSync, writeFileSync } from 'node:fs';
import { CAPTION_FIELDS } from '../../src/modules/user-preferences/user-preference.config.js';

/**
 * 사진 캡션 · 벡터 시드 파일 만들기 (API 호출 없음)
 * data/ (2026-11-29 용일님 전달, 사진 1,135장 = SP 1000 + 기존 목업 135)
 *   - photo-captions.v1.json: 캡션 v17 짧은형 (id = mock/<파일명>)
 *   - photo-vectors.v1.json: 캡션 JSON 글을 text-embedding-3-small 128차원으로 임베딩 (photo_id = 시드 UUID)
 *   - photos-meta.v1.json: 사진 UUID ↔ 캡션 id
 * → prisma/seed-data/snappick-photo-features.json (seed.ts가 photo_features에 넣음)
 * 사진 캡션 배치가 생기기 전까지 개발 · 발표용으로 쓴다
 *
 * pnpm --filter api seed:photo-features
 */

const DATA = new URL('./data/', import.meta.url);
const OUT = new URL(
  '../../prisma/seed-data/snappick-photo-features.json',
  import.meta.url,
);

type Row = Record<string, unknown>;
const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));

const meta = read('photos-meta.v1.json') as { photos: Row[] };
const captions = new Map(
  (read('photo-captions.v1.json') as Row[]).map((row) => [row.id, row]),
);
const vectors = new Map(
  (read('photo-vectors.v1.json') as Row[]).map((row) => [row.photo_id, row]),
);

const rows = meta.photos.map((photo) => {
  const caption = captions.get(photo.caption_id);
  const vector = vectors.get(photo.photo_id);
  if (!caption || !vector) {
    throw new Error(`캡션 또는 벡터가 없습니다: ${String(photo.photo_id)}`);
  }
  const fields = Object.fromEntries(
    CAPTION_FIELDS.map((field) => {
      if (typeof caption[field] !== 'string') {
        throw new Error(`${String(photo.caption_id)} ${field} 없음`);
      }
      return [field, caption[field]];
    }),
  );
  // 벡터 입력 글이 서비스의 취향 글(toEmbeddingText)과 같은 형식인지 (키 순서 · 공백까지)
  if (vector.embedding_text !== JSON.stringify(fields)) {
    throw new Error(
      `벡터 입력 글이 캡션과 다릅니다: ${String(photo.photo_id)}`,
    );
  }
  return {
    photo_id: photo.photo_id,
    ...fields,
    model: 'gpt-6-luna',
    prompt_version: 'caption-v17-short',
    embedding: vector.embedding,
    embedding_model: vector.model,
  };
});

writeFileSync(OUT, `${JSON.stringify(rows)}\n`);
console.log(`사진 캡션 · 벡터 ${rows.length}장 → ${OUT.pathname}`);
