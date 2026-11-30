/**
 * 사용자 취향 만들기 (추천 피드 ① 유사도의 h)
 * - LLM · 임베딩은 가짜로 바꿔 끼운다 (API를 부르지 않음)
 * - 사진 캡션 · 벡터는 시드(snappick-photo-features.json)로 들어간 photo_features를 쓴다
 * - 시각은 now 인자로 넘겨 1분 간격 · 하루 상한을 시험한다
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { USER_PREFERENCE_LIMITS } from '../../src/modules/user-preferences/user-preference.config.js';
import {
  completePreferenceCaption,
  toEmbeddingText,
} from '../../src/modules/user-preferences/user-preference-caption.js';
import {
  type Caption,
  PROMPT_VERSION,
} from '../../src/modules/user-preferences/user-preference-prompt.js';
import { parsePreferenceResponse } from '../../src/modules/user-preferences/user-preference-response.js';
import {
  buildUserPreference,
  getUserPreferences,
  meanVector,
  planUserPreferenceBuild,
  refreshUserPreferences,
} from '../../src/modules/user-preferences/user-preference.service.js';
import { createUserAccount } from '../fixtures.js';
import { api, bearer } from '../helpers.js';

// 가짜 LLM: 입력의 사진 이름표를 읽어 앞쪽 절반 / 뒤쪽 절반으로 묶음 2개를 돌려준다
// singletons=true면 1장 묶음만 돌려준다 (2장 이상 묶음 없음 → 실패)
const fake = vi.hoisted(() => ({ singletons: false, llmCalls: 0 }));
vi.mock('../../src/modules/user-preferences/user-preference-ai.js', () => ({
  requestPreferenceGroups: async <T>(
    input: string,
    parse: (text: string) => T,
  ) => {
    fake.llmCalls += 1;
    const labels = (
      JSON.parse(input) as { photos: { photo_id: string }[] }
    ).photos.map(({ photo_id }) => photo_id);
    const half = Math.ceil(labels.length / 2);
    const groups = fake.singletons
      ? [[labels[0]], [labels[1]]]
      : [labels.slice(0, half), labels.slice(half)];
    const text = JSON.stringify({
      captions: groups.map((ids, i) => ({
        group_name: `취향 ${i + 1}`,
        summary: `LLM 요약 ${i + 1}`,
        source_photo_ids: ids,
        dominant_fields: [],
      })),
      priority: 'KEEP',
      artist_review: '저장 작가 없음',
    });
    return {
      result: parse(text),
      usage: { input_tokens: 100, output_tokens: 10 },
      attempts: 1,
      ms: 1,
    };
  },
  embedPreferenceTexts: async (texts: string[]) => ({
    model: 'text-embedding-3-small',
    vectors: texts.map((_, i) =>
      Array.from({ length: 128 }, (__, j) => (j === i ? 1 : 0)),
    ),
  }),
}));

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
let photoIds: string[] = [];

beforeAll(async () => {
  const rows = await prisma.photo_features.findMany({
    where: { summary: { not: null } },
    orderBy: { photo_id: 'asc' },
    take: 30,
    select: { photo_id: true },
  });
  photoIds = rows.map(({ photo_id }) => photo_id);
});

afterEach(() => {
  fake.singletons = false;
  delete process.env.USER_PREFERENCE_ENABLED;
});

const enableLlm = () => {
  process.env.USER_PREFERENCE_ENABLED = 'true';
  process.env.OPENAI_API_KEY ??= 'test-key';
};

// 좋아요 + 행동 기록 (좋아요 API를 거치지 않아 바로 만들기가 끼어들지 않는다)
async function like(userId: string, photoId: string, at: Date) {
  await prisma.photo_likes.create({
    data: { user_id: userId, photo_id: photoId, created_at: at },
  });
  await prisma.user_interactions.create({
    data: { user_id: userId, type: 'LIKE', photo_id: photoId, created_at: at },
  });
}

async function likeMany(userId: string, ids: string[], from: Date) {
  for (const [i, id] of ids.entries()) {
    await like(userId, id, new Date(from.getTime() + i * 1000));
  }
}

const versions = async (userId: string) =>
  (
    await prisma.user_preferences.findMany({
      where: { user_id: userId },
      distinct: ['version'],
      orderBy: { version: 'desc' },
      select: { version: true, method: true },
    })
  ).map(({ version, method }) => ({ version: version.getTime(), method }));

describe('PREF · 판단 · 응답 검증 · 칸 채우기 (DB 없음)', () => {
  it('PREF-01 다시 만들지 판단: 0장 · MEAN · LLM 문턱 · 변화 4건', () => {
    const plan = (
      usableLikes: number,
      latest: 'MEAN' | 'LLM' | null,
      changes: number,
      llmEnabled = true,
    ) =>
      planUserPreferenceBuild({
        usableLikes,
        latest: latest && { method: latest },
        changes,
        llmEnabled,
      });
    expect(plan(0, null, 0)).toBe('NONE');
    expect(plan(0, 'MEAN', 1)).toBe('CLEAR');
    expect(plan(2, null, 0)).toBe('MEAN');
    expect(plan(3, 'MEAN', 1)).toBe('MEAN');
    expect(plan(4, 'MEAN', 1)).toBe('LLM');
    expect(plan(5, 'MEAN', 1, false)).toBe('MEAN');
    expect(plan(10, 'LLM', 0)).toBe('NONE');
    expect(plan(10, 'LLM', 3)).toBe('NONE');
    expect(plan(10, 'LLM', 4)).toBe('LLM');
  });

  it('PREF-02 응답 검증: 이름표를 좋아요 순서 번호로, 이번 요청에 없는 이름표 · 묶음 3개는 거부', () => {
    const labels = ['k7', 'q2', 'm4', 'x9'];
    const body = (captions: unknown[]) =>
      JSON.stringify({ captions, priority: 'KEEP', artist_review: '-' });
    const group = (ids: string[], name = 'a') => ({
      group_name: name,
      summary: 's',
      source_photo_ids: ids,
      dominant_fields: [{ field: 'look', value: 'BRIGHT' }],
    });
    const parsed = parsePreferenceResponse(
      body([group(['m4', 'k7']), group(['x9'], 'b')]),
      labels,
    );
    expect(parsed.groups.map((g) => g.photo_numbers)).toEqual([[3, 1], [4]]);
    expect(parsed.groups[0]!.dominant_fields).toEqual({ look: 'BRIGHT' });
    expect(() =>
      parsePreferenceResponse(body([group(['b3'])]), labels),
    ).toThrow(/이름표/);
    expect(() =>
      parsePreferenceResponse(
        body([group(['k7'], 'a'), group(['q2'], 'b'), group(['m4'], 'c')]),
        labels,
      ),
    ).toThrow(/형식/);
  });

  it('PREF-03 칸 채우기: 공통값 유지 · summary는 대표 사진 것 · 임베딩 글은 사진 벡터 글과 같은 형식', () => {
    const vectors = JSON.parse(
      readFileSync(
        new URL(
          '../../scripts/photo-features/data/photo-vectors.v1.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { embedding_text: string }[];
    const photos = vectors
      .slice(0, 3)
      .map(({ embedding_text }) => JSON.parse(embedding_text) as Caption);
    // 사진 한 장 그대로면 사진 벡터 입력 글과 글자까지 같아야 한다
    expect(toEmbeddingText(photos[0]!)).toBe(vectors[0]!.embedding_text);

    const { caption, review } = completePreferenceCaption(
      { group_name: 'g', photo_numbers: [1, 2, 3], dominant_fields: {} },
      photos,
    );
    const rep = review.representative_photo_number;
    expect(caption.summary).toBe(photos[rep - 1]!.summary);
    for (const [field, source] of Object.entries(review.fields)) {
      if (source.type === 'shared') {
        expect(caption[field as keyof Caption]).toBe(
          photos[0]![field as keyof Caption],
        );
      }
    }
  });
});

describe('PREF · 취향 만들기 (테스트 DB, 가짜 LLM)', () => {
  it('PREF-04 좋아요 0장이면 만들지 않고, 2장이면 MEAN 1행 (캡션 칸 없음, 벡터 평균)', async () => {
    const { userId } = await createUserAccount('PREF04');
    expect(await buildUserPreference(userId)).toMatchObject({
      result: 'SKIPPED',
    });

    const t0 = new Date();
    await likeMany(userId, photoIds.slice(0, 2), t0);
    const outcome = await buildUserPreference(
      userId,
      new Date(t0.getTime() + MINUTE),
    );
    expect(outcome).toMatchObject({
      result: 'SAVED',
      method: 'MEAN',
      sides: 1,
    });

    const [row] = await prisma.user_preferences.findMany({
      where: { user_id: userId },
    });
    const features = await prisma.photo_features.findMany({
      where: { photo_id: { in: photoIds.slice(0, 2) } },
      select: { embedding: true },
    });
    expect(row!.subject).toBeNull();
    expect(row!.prompt_version).toBeNull();
    const expected = meanVector(features.map((f) => f.embedding));
    row!.embedding.forEach((x, i) => expect(x).toBeCloseTo(expected[i]!, 6));
  });

  it('PREF-05 LLM이 꺼져 있으면 4장 이상이어도 MEAN, 켜지면 다음 변화 때 LLM 2행', async () => {
    const { userId } = await createUserAccount('PREF05');
    const t0 = new Date();
    await likeMany(userId, photoIds.slice(0, 6), t0);
    expect(
      await buildUserPreference(userId, new Date(t0.getTime() + MINUTE)),
    ).toMatchObject({ method: 'MEAN' });

    enableLlm();
    const callsBefore = fake.llmCalls;
    await like(userId, photoIds[6]!, new Date(t0.getTime() + 2 * MINUTE));
    const now = new Date(t0.getTime() + 3 * MINUTE);
    expect(await buildUserPreference(userId, now)).toMatchObject({
      result: 'SAVED',
      method: 'LLM',
      sides: 2,
    });
    expect(fake.llmCalls).toBe(callsBefore + 1);

    const rows = await prisma.user_preferences.findMany({
      where: { user_id: userId, version: now },
      orderBy: { side: 'asc' },
    });
    expect(rows.map((r) => r.side)).toEqual([1, 2]);
    expect(rows[0]!.prompt_version).toBe(PROMPT_VERSION);
    // summary는 LLM 요약이 아니라 근거 사진 중 대표 사진의 summary
    const summaries = new Set(
      (
        await prisma.photo_features.findMany({
          where: { photo_id: { in: photoIds.slice(0, 7) } },
          select: { summary: true },
        })
      ).map(({ summary }) => summary),
    );
    for (const row of rows) {
      expect(row.summary).not.toMatch(/^LLM 요약/);
      expect(summaries.has(row.summary)).toBe(true);
    }
  });

  it('PREF-06 LLM 취향은 좋아요 · 취소 4건이 쌓일 때만 다시 만들고, 1시간 지난 세트는 최신 2개만 남긴다', async () => {
    enableLlm();
    const { userId } = await createUserAccount('PREF06');
    const t0 = new Date();
    await likeMany(userId, photoIds.slice(0, 8), t0);
    await buildUserPreference(userId, new Date(t0.getTime() + 10 * MINUTE));

    // 3건 → 그대로
    await likeMany(
      userId,
      photoIds.slice(8, 11),
      new Date(t0.getTime() + 11 * MINUTE),
    );
    expect(
      await buildUserPreference(userId, new Date(t0.getTime() + 20 * MINUTE)),
    ).toMatchObject({ result: 'SKIPPED' });
    expect(await versions(userId)).toHaveLength(1);

    // 4건째 → 다시 만듦
    await like(userId, photoIds[11]!, new Date(t0.getTime() + 21 * MINUTE));
    expect(
      await buildUserPreference(userId, new Date(t0.getTime() + 2 * HOUR)),
    ).toMatchObject({ method: 'LLM' });

    // 4건 더 → 세 번째 세트. 최신 2개가 아니고 1시간이 지난 첫 세트는 지워진다
    await likeMany(
      userId,
      photoIds.slice(12, 16),
      new Date(t0.getTime() + 2 * HOUR + MINUTE),
    );
    await buildUserPreference(userId, new Date(t0.getTime() + 3 * HOUR));
    expect((await versions(userId)).map((v) => v.version)).toEqual([
      t0.getTime() + 3 * HOUR,
      t0.getTime() + 2 * HOUR,
    ]);

    // 피드용 조회: 최신 / 커서에 적힌 직전 버전 / 지워진 버전
    const latest = await getUserPreferences(userId);
    expect(latest?.version.getTime()).toBe(t0.getTime() + 3 * HOUR);
    expect(latest?.embeddings).toHaveLength(2);
    const previous = await getUserPreferences(
      userId,
      new Date(t0.getTime() + 2 * HOUR),
    );
    expect(previous?.version.getTime()).toBe(t0.getTime() + 2 * HOUR);
    expect(
      await getUserPreferences(userId, new Date(t0.getTime() + 10 * MINUTE)),
    ).toBeNull();
  });

  it('PREF-07 비용 장치: 1분 간격 · 사용자 하루 상한에 걸리면 마지막 LLM 취향을 그대로 쓴다', async () => {
    enableLlm();
    const { userId } = await createUserAccount('PREF07');
    const t0 = new Date();
    await likeMany(userId, photoIds.slice(0, 4), t0);
    await buildUserPreference(userId, new Date(t0.getTime() + MINUTE));

    // 30초 뒤 4건 → 같은 사용자 최소 간격
    await likeMany(
      userId,
      photoIds.slice(4, 8),
      new Date(t0.getTime() + MINUTE + 1000),
    );
    expect(
      await buildUserPreference(
        userId,
        new Date(
          t0.getTime() + MINUTE + USER_PREFERENCE_LIMITS.minIntervalMs / 2,
        ),
      ),
    ).toMatchObject({ result: 'SKIPPED', reason: '같은 사용자 최소 간격' });

    // 오늘 이미 20회 → 사용자 하루 상한
    const later = new Date(t0.getTime() + 5 * MINUTE);
    const state = await prisma.user_preference_states.findUniqueOrThrow({
      where: { user_id: userId },
    });
    await prisma.user_preference_states.update({
      where: { user_id: userId },
      data: {
        build_count: USER_PREFERENCE_LIMITS.dailyPerUser,
        build_date: state.build_date,
      },
    });
    expect(await buildUserPreference(userId, later)).toMatchObject({
      result: 'SKIPPED',
      reason: '사용자 하루 상한',
    });
    expect(await versions(userId)).toHaveLength(1);
  });

  it('PREF-08 LLM이 2장 이상 묶음을 못 만들면 MEAN으로 저장하고 실패를 기록한다', async () => {
    enableLlm();
    fake.singletons = true;
    const { userId } = await createUserAccount('PREF08');
    const t0 = new Date();
    await likeMany(userId, photoIds.slice(0, 5), t0);
    expect(
      await buildUserPreference(userId, new Date(t0.getTime() + MINUTE)),
    ).toMatchObject({ result: 'SAVED', method: 'MEAN', llmFailure: 'INVALID' });
    const state = await prisma.user_preference_states.findUniqueOrThrow({
      where: { user_id: userId },
    });
    expect(state.last_attempt_result).toBe('INVALID');
    expect(state.build_count).toBe(1);
    expect(state.building_since).toBeNull();
  });

  it('PREF-09 좋아요 API를 누르면 기다리지 않고 취향이 만들어진다 (좋아요 취소로 0장이 되면 지운다)', async () => {
    const { userId, token } = await createUserAccount('PREF09');
    const res = await api()
      .put(`/photos/${photoIds[0]}/like`)
      .set(bearer(token));
    expect(res.status).toBe(200);
    // 세트가 생기고 생성 중 표시까지 풀린 뒤에 취소한다 (만드는 중이면 이번 요청은 건너뛰고 1분 배치가 처리)
    await vi.waitFor(
      async () => {
        expect(await versions(userId)).toHaveLength(1);
        const state = await prisma.user_preference_states.findUnique({
          where: { user_id: userId },
        });
        expect(state?.building_since).toBeNull();
      },
      { timeout: 5000, interval: 100 },
    );

    await api().delete(`/photos/${photoIds[0]}/like`).set(bearer(token));
    await vi.waitFor(
      async () => expect(await versions(userId)).toHaveLength(0),
      { timeout: 5000, interval: 100 },
    );
  });

  it('PREF-10 1분 배치는 놓친 사용자만 골라 만들고, 좋아요를 전부 취소해 지운 사용자는 다시 고르지 않는다', async () => {
    const { userId } = await createUserAccount('PREF10');
    const t0 = new Date();
    await likeMany(userId, photoIds.slice(0, 2), t0);
    // 좋아요 직후 생성이 빠졌다고 보고 배치를 돌린다
    await refreshUserPreferences(new Date(t0.getTime() + MINUTE));
    expect(await versions(userId)).toHaveLength(1);

    // 모두 취소 → 지움 → 다음 배치에서 다시 고르지 않음
    await prisma.photo_likes.deleteMany({ where: { user_id: userId } });
    await prisma.user_interactions.create({
      data: {
        user_id: userId,
        type: 'UNLIKE',
        photo_id: photoIds[0]!,
        created_at: new Date(t0.getTime() + 2 * MINUTE),
      },
    });
    await refreshUserPreferences(new Date(t0.getTime() + 3 * MINUTE));
    expect(await versions(userId)).toHaveLength(0);
    const again = await refreshUserPreferences(
      new Date(t0.getTime() + 4 * MINUTE),
    );
    expect(again.checked).toBe(0);
  });

  it('PREF-11 MEAN은 좋아요마다 다시 만들지만, 1시간 안에 만든 세트는 지우지 않아 스크롤 중 커서의 세트가 남는다', async () => {
    const { userId } = await createUserAccount('PREF11');
    const t0 = new Date();
    await like(userId, photoIds[0]!, t0);
    const pinned = new Date(t0.getTime() + MINUTE);
    await buildUserPreference(userId, pinned);
    // 같은 스크롤 중 좋아요 2번 → MEAN 세트 2개 더
    await like(userId, photoIds[1]!, new Date(t0.getTime() + 2 * MINUTE));
    await buildUserPreference(userId, new Date(t0.getTime() + 3 * MINUTE));
    await like(userId, photoIds[2]!, new Date(t0.getTime() + 4 * MINUTE));
    await buildUserPreference(userId, new Date(t0.getTime() + 5 * MINUTE));
    expect(await versions(userId)).toHaveLength(3);
    expect((await getUserPreferences(userId, pinned))?.version).toEqual(pinned);
  });
});
