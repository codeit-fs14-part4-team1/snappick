import {
  isPhotoCaptionEnabled,
  PHOTO_CAPTION_JOB,
} from './photo-caption.config.js';
import { processPendingPhotoCaptions } from './photo-caption.service.js';
import { refreshPhotographerStyles } from './photographer-style.service.js';

/**
 * 사진 캡션 · 벡터 처리기 + 작가 스타일 다시 만들기
 * - 업로드 직후 kickPhotoCaptionWorker()로 바로 한 번 돈다 (응답을 기다리게 하지 않는다)
 * - server.ts가 5분마다 같은 함수를 불러 놓친 사진 · 실패한 사진을 다시 처리한다
 * - 캡션이 끝나면 새로 분석된 사진이 있는 작가의 스타일(photographer_features)을 다시 만든다
 *   작가 스타일은 집계라 API를 부르지 않아서, 캡션 스위치가 꺼져 있어도 돈다 (시드 캡션으로 채운다)
 * 인스턴스가 1대라는 전제다
 */

let running = false;
let requested = false;

/** 대기 중인 사진을 지금 처리한다. 이미 돌고 있으면 끝난 뒤 한 번 더 돈다 */
export function kickPhotoCaptionWorker(): void {
  if (running) {
    requested = true;
    return;
  }
  running = true;
  void (async () => {
    try {
      do {
        requested = false;
        await runPhotoFeatureJobs();
      } while (requested);
    } catch (error) {
      console.error('[job:photo-captions] failed', error);
    } finally {
      running = false;
    }
  })();
}

/** 캡션 · 벡터를 처리할 사진이 없을 때까지 돈 뒤, 바뀐 작가의 스타일을 다시 만든다 */
export async function runPhotoFeatureJobs(): Promise<void> {
  if (isPhotoCaptionEnabled()) {
    await drainPhotoCaptions();
  }
  const styles = await refreshPhotographerStyles();
  if (styles.updated > 0) {
    console.log('[job:photographer-styles]', styles);
  }
}

/** 처리할 사진이 없을 때까지 묶음 단위로 돈다 */
export async function drainPhotoCaptions(): Promise<void> {
  for (;;) {
    const stats = await processPendingPhotoCaptions();
    if (stats.processed > 0) {
      console.log('[job:photo-captions]', stats);
    }
    if (stats.processed < PHOTO_CAPTION_JOB.batch) return;
  }
}
