import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { storage } from '../../lib/storage/index.js';

// 목데이터 사진은 저장소가 아니라 web의 public 폴더에 있다 (storage_location이 '/mock/...'로 시작)
// URL.pathname은 한글 경로를 %인코딩한 채로 돌려줘서 파일을 못 찾는다. fileURLToPath로 바꾼다
const MOCK_PHOTO_DIR =
  process.env.MOCK_PHOTO_DIR ??
  fileURLToPath(new URL('../../../../web/public', import.meta.url));

// 캡션용 사진은 긴 변 1024px로 줄여 보낸다. detail=high에서도 이 크기면 입자가 보이고, 전송량이 줄어든다
const CAPTION_LONG_EDGE = 1024;

export type CaptionImage = { data: Uint8Array; mimeType: 'image/webp' };

async function readPhotoBytes(storageLocation: string): Promise<Uint8Array> {
  if (storageLocation.startsWith('/mock/')) {
    return readFile(join(MOCK_PHOTO_DIR, decodeURI(storageLocation)));
  }
  return storage.read(storageLocation);
}

/** 캡션에 보낼 사진. 없는 파일이면 그대로 예외 */
export async function loadCaptionImage(
  storageLocation: string,
): Promise<CaptionImage> {
  const bytes = await readPhotoBytes(storageLocation);
  const data = await sharp(bytes)
    .rotate()
    .resize({
      width: CAPTION_LONG_EDGE,
      height: CAPTION_LONG_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 80 })
    .toBuffer();
  return { data, mimeType: 'image/webp' };
}
