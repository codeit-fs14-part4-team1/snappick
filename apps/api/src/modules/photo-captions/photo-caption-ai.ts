import OpenAI from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import { USER_PREFERENCE_EMBEDDING } from '../user-preferences/user-preference.config.js';
import {
  isPhotoCaptionEnabled,
  PHOTO_CAPTION_LLM,
} from './photo-caption.config.js';
import {
  CAPTION_PROMPT,
  CaptionSchema,
  type PhotoCaption,
} from './photo-caption-prompt.js';
import type { CaptionImage } from './photo-image.js';

/**
 * 사진 캡션 · 임베딩의 OpenAI 호출
 * 스위치가 꺼져 있으면 호출하지 않는다 (호출 전에 서비스가 isPhotoCaptionEnabled로 확인)
 */

let client: OpenAI | null = null;
function getClient(): OpenAI {
  if (!isPhotoCaptionEnabled()) {
    throw new Error('사진 캡션이 꺼져 있습니다 (PHOTO_CAPTION_ENABLED).');
  }
  client ??= new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    timeout: PHOTO_CAPTION_LLM.timeoutMs,
    maxRetries: 3,
  });
  return client;
}

export type CaptionResult =
  | { result: 'OK'; caption: PhotoCaption; model: string }
  | { result: 'REFUSED' | 'INVALID' | 'ERROR'; reason: string };

/**
 * 사진 한 장의 캡션을 요청한다
 * 구조화 출력(enum)이라 코드 밖 값은 나오지 않는다. look 세 순위 중복과 summary 길이만 서버에서 본다
 */
export async function requestCaption(
  image: CaptionImage,
): Promise<CaptionResult> {
  const dataUrl = `data:${image.mimeType};base64,${Buffer.from(image.data).toString('base64')}`;

  let response;
  try {
    response = await getClient().responses.parse({
      model: PHOTO_CAPTION_LLM.model,
      reasoning: { effort: 'none' },
      instructions: CAPTION_PROMPT,
      input: [
        {
          role: 'user',
          content: [
            {
              type: 'input_image',
              image_url: dataUrl,
              detail: PHOTO_CAPTION_LLM.detail,
            },
          ],
        },
      ],
      text: { format: zodTextFormat(CaptionSchema, 'photo_caption') },
      max_output_tokens: PHOTO_CAPTION_LLM.maxOutputTokens,
      store: false,
    });
  } catch (error) {
    return {
      result: 'ERROR',
      reason: error instanceof Error ? error.message : String(error),
    };
  }

  if (response.status === 'incomplete') {
    return {
      result: 'INVALID',
      reason: `incomplete: ${response.incomplete_details?.reason ?? ''}`,
    };
  }
  const refused = response.output.some(
    (item) =>
      item.type === 'message' &&
      item.content.some((content) => content.type === 'refusal'),
  );
  if (refused) {
    return { result: 'REFUSED', reason: 'refusal' };
  }
  const parsed = CaptionSchema.safeParse(response.output_parsed);
  if (!parsed.success) {
    return { result: 'INVALID', reason: parsed.error.issues[0]?.message ?? '' };
  }
  // 스키마로는 세 순위가 서로 다른지 막을 수 없어 서버에서 확인한다
  const { look, look_2, look_3 } = parsed.data;
  if (new Set([look, look_2, look_3]).size !== 3) {
    return {
      result: 'INVALID',
      reason: `look 순위 중복: ${look}, ${look_2}, ${look_3}`,
    };
  }
  return {
    result: 'OK',
    caption: {
      ...parsed.data,
      summary: parsed.data.summary
        .trim()
        .slice(0, PHOTO_CAPTION_LLM.summaryMaxLength),
    },
    model: response.model,
  };
}

/** 임베딩 한 개 (사용자 취향과 같은 모델 · 차원) */
export async function embedCaptionText(
  text: string,
): Promise<{ model: string; embedding: number[] }> {
  const response = await getClient().embeddings.create({
    model: USER_PREFERENCE_EMBEDDING.model,
    dimensions: USER_PREFERENCE_EMBEDDING.dimensions,
    input: text,
    encoding_format: 'float',
  });
  const embedding = response.data[0]?.embedding;
  if (
    !embedding ||
    embedding.length !== USER_PREFERENCE_EMBEDDING.dimensions ||
    !embedding.every((n) => Number.isFinite(n))
  ) {
    throw new Error(
      `임베딩 응답이 ${USER_PREFERENCE_EMBEDDING.dimensions}차원이 아닙니다.`,
    );
  }
  return { model: USER_PREFERENCE_EMBEDDING.model, embedding };
}
