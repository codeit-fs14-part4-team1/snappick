import 'dotenv/config';
import { prisma } from '../../src/lib/prisma.js';
import { isPhotoCaptionEnabled } from '../../src/modules/photo-captions/photo-caption.config.js';
import { runPhotoFeatureJobs } from '../../src/modules/photo-captions/photo-caption.jobs.js';

/**
 * 벡터가 없는 사진의 캡션 · 벡터를 한 번에 만들고, 바뀐 작가의 스타일(photographer_features)도 다시 만든다
 * 서버의 5분 주기 작업과 같은 함수를 쓴다. 중간에 멈춰도 다시 실행하면 이어서 한다
 * PHOTO_CAPTION_ENABLED=true와 OPENAI_API_KEY가 필요하다 (작가 스타일만 만들려면 styles:refresh)
 *
 * pnpm --filter api captions:backfill
 */

if (!isPhotoCaptionEnabled()) {
  console.error('PHOTO_CAPTION_ENABLED=true와 OPENAI_API_KEY가 필요합니다.');
  process.exit(1);
}

const missing = await prisma.photos.count({
  where: {
    OR: [
      { feature: { is: null } },
      { feature: { is: { embedding: { isEmpty: true } } } },
    ],
  },
});
console.log(`벡터가 없는 사진 ${missing}장`);
await runPhotoFeatureJobs();
await prisma.$disconnect();
