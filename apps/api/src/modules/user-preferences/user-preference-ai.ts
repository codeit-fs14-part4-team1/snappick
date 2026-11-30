import OpenAI from 'openai';
import {
  isUserPreferenceLlmEnabled,
  USER_PREFERENCE_EMBEDDING,
  USER_PREFERENCE_LLM,
} from './user-preference.config.js';
import { INSTRUCTIONS, RESPONSE_FORMAT } from './user-preference-prompt.js';

/**
 * 취향 만들기의 OpenAI 호출 (묶음 LLM · 임베딩)
 * 키가 없거나 스위치가 꺼져 있으면 호출하지 않는다 (호출 전에 서비스가 isUserPreferenceLlmEnabled로 확인)
 * 테스트는 이 파일을 가짜로 바꿔 끼운다
 */

let client: OpenAI | null = null;
function getClient(): OpenAI {
  if (!isUserPreferenceLlmEnabled()) {
    throw new Error('취향 LLM이 꺼져 있습니다 (USER_PREFERENCE_ENABLED).');
  }
  client ??= new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
    timeout: USER_PREFERENCE_LLM.timeoutMs,
    // 재시도는 아래에서 직접 한다 (정책 오탐 flagged도 다시 시도해야 해서)
    maxRetries: 0,
  });
  return client;
}

export type LlmUsage = { input_tokens: number; output_tokens: number };

// 다시 시도할 오류: 정책 오탐 · 요청 한도 · 서버 오류 · 연결 끊김 · 시간 초과
const isRetryable = (error: unknown) =>
  /flagged|^429|^5\d\d|connection|timed out/i.test(
    error instanceof Error ? error.message : String(error),
  );
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 묶음 LLM 1회 (실패하면 최대 maxAttempts번까지)
 * parse: 응답 글을 검사하는 함수. 형식이 틀리면 Error → 다시 시도하지 않고 바로 실패
 */
export async function requestPreferenceGroups<T>(
  input: string,
  parse: (text: string) => T,
): Promise<{ result: T; usage: LlmUsage; attempts: number; ms: number }> {
  const started = performance.now();
  let lastError: unknown;
  for (
    let attempt = 1;
    attempt <= USER_PREFERENCE_LLM.maxAttempts;
    attempt += 1
  ) {
    try {
      const response = await getClient().responses.create({
        model: USER_PREFERENCE_LLM.model,
        reasoning: { effort: USER_PREFERENCE_LLM.reasoning },
        instructions: INSTRUCTIONS,
        input,
        max_output_tokens: USER_PREFERENCE_LLM.maxOutputTokens,
        store: false,
        text: { format: RESPONSE_FORMAT },
      });
      if (response.status !== 'completed' || !response.output_text?.trim()) {
        throw new Error(
          `취향 응답이 완료되지 않았습니다 (status: ${response.status}).`,
        );
      }
      return {
        result: parse(response.output_text),
        usage: {
          input_tokens: response.usage?.input_tokens ?? 0,
          output_tokens: response.usage?.output_tokens ?? 0,
        },
        attempts: attempt,
        ms: Math.round(performance.now() - started),
      };
    } catch (error) {
      lastError = error;
      if (!isRetryable(error) || attempt === USER_PREFERENCE_LLM.maxAttempts) {
        break;
      }
      await sleep(USER_PREFERENCE_LLM.retryWaitMs * attempt);
    }
  }
  throw lastError;
}

const isVector = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length === USER_PREFERENCE_EMBEDDING.dimensions &&
  value.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * 임베딩 (글 여러 개를 한 번에)
 */
export async function embedPreferenceTexts(
  texts: string[],
): Promise<{ model: string; vectors: number[][]; tokens?: number }> {
  const response = await getClient().embeddings.create({
    model: USER_PREFERENCE_EMBEDDING.model,
    dimensions: USER_PREFERENCE_EMBEDDING.dimensions,
    input: texts,
    encoding_format: 'float',
  });
  const byIndex = new Map(
    response.data.map((row) => [row.index, row.embedding]),
  );
  const vectors = texts.map((_, i) => byIndex.get(i));
  if (response.data.length !== texts.length || !vectors.every(isVector)) {
    throw new Error(
      `임베딩 응답이 ${USER_PREFERENCE_EMBEDDING.dimensions}차원 ${texts.length}개가 아닙니다.`,
    );
  }
  return {
    model: USER_PREFERENCE_EMBEDDING.model,
    vectors,
    tokens: response.usage?.total_tokens ?? 0,
  };
}
