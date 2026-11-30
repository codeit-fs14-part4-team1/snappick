import type { FeatureAnalysisResult } from '../../generated/prisma/client.js';
import { prisma } from '../../lib/prisma.js';
import { toEmbeddingText } from '../user-preferences/user-preference-caption.js';
import { CAPTION_FIELDS } from '../user-preferences/user-preference.config.js';
import { embedCaptionText, requestCaption } from './photo-caption-ai.js';
import {
  isPhotoCaptionEnabled,
  PHOTO_CAPTION_JOB,
} from './photo-caption.config.js';
import {
  CAPTION_PROMPT_VERSION,
  type PhotoCaption,
} from './photo-caption-prompt.js';
import { loadCaptionImage } from './photo-image.js';

/**
 * 사진 캡션 · 벡터 만들기 (업로드 직후 + 5분마다)
 * 사진 → 캡션 v17(17칸 + summary) → 캡션 JSON 글(toEmbeddingText) → 128차원 임베딩 → photo_features
 *
 * 처리할 사진 (photo_features.embedding이 비어 있는 사진만. 벡터가 있는 행은 건드리지 않는다)
 * - photo_features 행이 없는 사진 (새로 올린 사진)
 * - 행은 있는데 처리 중 표시(last_attempt_result null)가 staleMs보다 오래된 사진 (서버가 중간에 꺼진 경우)
 * - INVALID · ERROR로 실패하고 retryAfterMs가 지난 사진. 첫 시도부터 retryWindowMs까지만. REFUSED는 다시 시도하지 않는다
 * 캡션은 받자마자 저장한다. 캡션 칸이 다 있고 prompt_version이 같으면 캡션은 다시 받지 않고 임베딩만 한다
 * 실패해도 마지막으로 성공한 캡션 칸은 지우지 않는다 (last_attempt_result만 바꾼다)
 */

export type CaptionJobStats = {
  processed: number;
  ok: number;
  failed: number;
};

type FeatureRow = Partial<
  Record<(typeof CAPTION_FIELDS)[number], string | null>
> & {
  prompt_version: string | null;
};

function reusableCaption(feature: FeatureRow | null): PhotoCaption | null {
  if (!feature || feature.prompt_version !== CAPTION_PROMPT_VERSION) {
    return null;
  }
  const entries = CAPTION_FIELDS.map((field) => [field, feature[field]]);
  if (entries.some(([, value]) => typeof value !== 'string')) return null;
  return Object.fromEntries(entries) as PhotoCaption;
}

export async function processPendingPhotoCaptions(
  now: Date = new Date(),
): Promise<CaptionJobStats> {
  const stats: CaptionJobStats = { processed: 0, ok: 0, failed: 0 };
  if (!isPhotoCaptionEnabled()) return stats;

  const staleBefore = new Date(now.getTime() - PHOTO_CAPTION_JOB.staleMs);
  const retryBefore = new Date(now.getTime() - PHOTO_CAPTION_JOB.retryAfterMs);
  const retrySince = new Date(now.getTime() - PHOTO_CAPTION_JOB.retryWindowMs);
  const photos = await prisma.photos.findMany({
    where: {
      OR: [
        { feature: { is: null } },
        {
          feature: {
            is: {
              embedding: { isEmpty: true },
              OR: [
                { last_attempt_at: null },
                {
                  last_attempt_result: null,
                  last_attempt_at: { lt: staleBefore },
                },
                {
                  last_attempt_result: { in: ['INVALID', 'ERROR'] },
                  last_attempt_at: { lt: retryBefore },
                  created_at: { gte: retrySince },
                },
              ],
            },
          },
        },
      ],
    },
    orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    take: PHOTO_CAPTION_JOB.batch,
    select: {
      id: true,
      storage_location: true,
      feature: {
        select: {
          ...Object.fromEntries(CAPTION_FIELDS.map((field) => [field, true])),
          prompt_version: true,
        } as Record<(typeof CAPTION_FIELDS)[number] | 'prompt_version', true>,
      },
    },
  });
  if (photos.length === 0) return stats;

  // 처리 중 표시: 결과를 비우고 시각만 남긴다 (다른 회차가 같은 사진을 다시 잡지 않게)
  // 그 사이 지워진 사진은 외래 키 오류가 나므로 빼고 간다 (묶음 전체가 멈추지 않게)
  const queue: typeof photos = [];
  for (const photo of photos) {
    const marked = await prisma.photo_features
      .upsert({
        where: { photo_id: photo.id },
        create: { photo_id: photo.id, last_attempt_at: now },
        update: { last_attempt_at: now, last_attempt_result: null },
      })
      .then(() => true)
      .catch(() => false);
    if (marked) queue.push(photo);
  }

  const worker = async () => {
    for (let photo = queue.shift(); photo; photo = queue.shift()) {
      const ok = await processOne(
        photo.id,
        photo.storage_location,
        photo.feature as FeatureRow | null,
      );
      stats.processed++;
      if (ok) stats.ok++;
      else stats.failed++;
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(PHOTO_CAPTION_JOB.concurrency, queue.length) },
      worker,
    ),
  );
  return stats;
}

async function processOne(
  photoId: string,
  storageLocation: string,
  feature: FeatureRow | null,
): Promise<boolean> {
  let failure: FeatureAnalysisResult = 'ERROR';
  try {
    // 1. 캡션 (같은 버전 캡션이 있으면 재사용)
    let caption = reusableCaption(feature);
    if (!caption) {
      const image = await loadCaptionImage(storageLocation);
      const result = await requestCaption(image);
      if (result.result !== 'OK') {
        failure = result.result;
        throw new Error(`caption ${result.result}: ${result.reason}`);
      }
      caption = result.caption;
      // 캡션을 먼저 저장한다. 임베딩만 실패하면 다음 시도에서 캡션을 다시 받지 않는다
      await prisma.photo_features.update({
        where: { photo_id: photoId },
        data: {
          ...caption,
          model: result.model,
          prompt_version: CAPTION_PROMPT_VERSION,
          analyzed_at: new Date(),
        },
      });
    }

    // 2. 캡션 JSON 글 → 3. 임베딩 (사용자 취향 글과 같은 함수 · 같은 모델)
    const { model: embeddingModel, embedding } = await embedCaptionText(
      toEmbeddingText(caption),
    );

    await prisma.photo_features.update({
      where: { photo_id: photoId },
      data: {
        embedding,
        embedding_model: embeddingModel,
        embedded_at: new Date(),
        last_attempt_result: 'OK',
      },
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.photo_features
      .update({
        where: { photo_id: photoId },
        data: { last_attempt_result: failure },
      })
      .catch(() => undefined); // 사진이 그 사이 지워졌으면 행도 없다
    console.error(`[photo-captions] ${photoId} 실패 (${failure})`, message);
    return false;
  }
}
