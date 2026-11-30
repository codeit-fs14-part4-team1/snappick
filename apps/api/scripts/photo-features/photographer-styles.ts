import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prisma } from '../../src/lib/prisma.js';
import {
  exportStyleSummaries,
  refreshPhotographerStyles,
} from '../../src/modules/photo-captions/photographer-style.service.js';

/**
 * 작가 스타일 (API 호출 없음, photo_features의 캡션으로 집계)
 *
 * 1. photographer_features 다시 만들기 (기본은 바뀐 작가만, --force면 전부)
 *    pnpm --filter api styles:refresh [--force]
 * 2. 원문 JSON 뽑기 (DB에 쓰지 않음)
 *    pnpm --filter api styles:refresh --export <폴더>
 *    → <폴더>/style-summaries.json: 작가별 칸별 비율(stats) · summary · summary_text (look 1~3, category 포함)
 *    → <폴더>/style-summaries-distinctive.json: 전체 비율(global) + 작가별 lift(distinctive)
 *    형식은 전달한 style-summaries-v17.json · style-summaries-v17-distinctive.json과 같다
 */

const args = process.argv.slice(2);
const exportIndex = args.indexOf('--export');

if (exportIndex >= 0) {
  const dir = args[exportIndex + 1];
  if (!dir) {
    console.error('사용: --export <폴더>');
    process.exit(1);
  }
  const { summaries, distinctive } = await exportStyleSummaries();
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'style-summaries.json'),
    `${JSON.stringify(summaries, null, 1)}\n`,
  );
  writeFileSync(
    join(dir, 'style-summaries-distinctive.json'),
    `${JSON.stringify(distinctive, null, 1)}\n`,
  );
  console.log(
    `작가 ${summaries.length}명, 전체 사진 ${distinctive.global.photo_count}장 → ${dir}`,
  );
} else {
  const stats = await refreshPhotographerStyles({
    force: args.includes('--force'),
  });
  console.log('photographer_features', stats);
}
await prisma.$disconnect();
