/**
 * 사용자 취향 만들기 (추천 피드 ① 유사도의 h)
 * - LLM · 임베딩은 가짜로 바꿔 끼운다 (API를 부르지 않음)
 * - 사진 캡션 · 벡터는 시드(snappick-photo-features.json)로 들어간 photo_features를 쓴다
 * - 시각은 now 인자로 넘겨 1분 간격 · 하루 상한을 시험한다
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import {
  USER_PREFERENCE_CLUSTER,
  USER_PREFERENCE_LIMITS,
} from '../../src/modules/user-preferences/user-preference.config.js';
import {
  completePreferenceCaption,
  toEmbeddingText,
} from '../../src/modules/user-preferences/user-preference-caption.js';
import {
  type Caption,
  PROMPT_VERSION,
} from '../../src/modules/user-preferences/user-preference-prompt.js';
import {
  clusterPhotoVectors,
  silhouetteScore,
} from '../../src/modules/user-preferences/user-preference-kmeans.js';
import { parsePreferenceResponse } from '../../src/modules/user-preferences/user-preference-response.js';
import { percentileRanks } from '../../src/modules/recommendations/feed-score.js';
import { similarityRanks } from '../../src/modules/recommendations/photo-similarity.js';
import {
  buildUserPreference,
  getUserPreferences,
  meanVector,
  planUserPreferenceBuild,
} from '../../src/modules/user-preferences/user-preference.service.js';
import { createUserAccount } from '../fixtures.js';
import { api, bearer } from '../helpers.js';

// 가짜 LLM: 입력의 사진 이름표를 읽어 앞쪽 절반 / 뒤쪽 절반으로 묶음 2개를 돌려준다
// singletons=true면 1장 묶음만 돌려준다 (2장 이상 묶음 없음 → 실패)
// oneGroup=true면 모든 사진을 묶음 1개로 돌려준다 (결정 3 → MEAN)
const fake = vi.hoisted(() => ({
  singletons: false,
  oneGroup: false,
  llmCalls: 0,
  embedCalls: 0,
}));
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
      : fake.oneGroup
        ? [labels]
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
    calls: (fake.embedCalls += 1),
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
  delete process.env.USER_PREFERENCE_ALGORITHM;
  fake.oneGroup = false;
});

// 축 하나만 크고 나머지는 작은 128차원 단위 벡터 (군집 시험용)
const unitVector = (axis: number, noise: number[] = []) => {
  const v = Array.from({ length: 128 }, (_, i) =>
    i === axis ? 1 : (noise[i] ?? 0),
  );
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return v.map((x) => x / norm);
};

const enableLlm = () => {
  process.env.USER_PREFERENCE_ENABLED = 'true';
  // .env에 OPENAI_API_KEY=처럼 빈 값만 있어도 켜지게 (??=는 빈 문자열을 바꾸지 않는다). LLM · 임베딩은 가짜라 호출되지 않음
  process.env.OPENAI_API_KEY ||= 'test-key';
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

describe('PREF · K-means 군집 (DB 없음)', () => {
  // axis 축 근처 벡터 (k번 칸에 작은 잡음)
  const near = (axis: number, k: number, noise = 0.1) =>
    unitVector(
      axis,
      Array.from({ length: 10 }, (_, i) => (i === k ? noise : 0)),
    );

  it('PREF-12 뚜렷한 두 방향(5장 · 4장)이면 2개 군집(큰 군집이 먼저), 대표는 중심과 가장 가까운 사진, 같은 입력이면 같은 결과', () => {
    // 1~5번: 0번 축 근처 (2번이 잡음이 가장 작아 중심과 가장 가깝다), 6~9번: 1번 축 근처
    const vectors = [
      near(0, 2),
      near(0, 3, 0.01),
      near(0, 4),
      near(0, 5),
      near(0, 6),
      near(1, 2),
      near(1, 3),
      near(1, 4),
      near(1, 5),
    ];
    const result = clusterPhotoVectors(vectors);
    expect(result.clusters.map((c) => c.photo_numbers)).toEqual([
      [1, 2, 3, 4, 5],
      [6, 7, 8, 9],
    ]);
    expect(result.clusters[0]!.representative_photo_number).toBe(2);
    expect(result.silhouette).toBeGreaterThanOrEqual(
      USER_PREFERENCE_CLUSTER.minSilhouette,
    );
    // 중심은 군집 사진 벡터 평균 → 길이 1 (노션 B1의 군집별 벡터 평균)
    expect(result.clusters[1]!.centroid).toEqual(meanVector(vectors.slice(5)));
    expect(clusterPhotoVectors(vectors)).toEqual(result);
  });

  it('PREF-13 노션 B1 · B2 기준: 8장 미만 · 한쪽이 4장 미만 · 실루엣 0.29 미만이면 1개 군집', () => {
    // 7장: 두 방향이 뚜렷해도 4장 · 4장을 만들 수 없다
    const seven = [
      ...[2, 3, 4, 5].map((k) => near(0, k)),
      ...[2, 3, 4].map((k) => near(1, k)),
    ];
    expect(clusterPhotoVectors(seven)).toMatchObject({
      clusters: [{ photo_numbers: [1, 2, 3, 4, 5, 6, 7] }],
      silhouette: null,
    });

    // 6장 + 2장: 2장 쪽을 떼어 내는 나눔은 허용하지 않는다 → 전체 1개
    const sixTwo = [
      ...[2, 3, 4, 5, 6, 7].map((k) => near(0, k)),
      near(1, 2),
      near(1, 3),
    ];
    const notSplit = clusterPhotoVectors(sixTwo);
    expect(notSplit.clusters.map((c) => c.photo_numbers)).toEqual([
      [1, 2, 3, 4, 5, 6, 7, 8],
    ]);

    // 8장이 서로 다른 축: 4 · 4로 나눠도 실루엣이 낮아 1개
    const spread = [0, 1, 2, 3, 4, 5, 6, 7].map((axis) => unitVector(axis));
    expect(clusterPhotoVectors(spread).clusters).toHaveLength(1);
  });

  it('PREF-16 실루엣: 잘 나눈 배정은 1에 가깝고, 서로 다른 축을 묶은 배정은 문턱(0.29) 미만', () => {
    const pairs = [
      unitVector(0),
      unitVector(0, [0, 0.01]),
      unitVector(1),
      unitVector(1, [0.01]),
    ];
    expect(silhouetteScore(pairs, [0, 0, 1, 1])).toBeGreaterThan(0.9);
    const spread = [0, 1, 2, 3].map((axis) => unitVector(axis));
    expect(silhouetteScore(spread, [0, 0, 1, 1])).toBeLessThan(
      USER_PREFERENCE_CLUSTER.minSilhouette,
    );
  });

  it('PREF-14 알고리즘별 판단: kmeans · groupmeans는 8장부터, kmeans는 바뀔 때마다 · groupmeans는 4건마다, 다른 방식에서 넘어오면 바로', () => {
    const plan = (
      input: Partial<Parameters<typeof planUserPreferenceBuild>[0]>,
    ) =>
      planUserPreferenceBuild({
        usableLikes: 8,
        latest: null,
        changes: 1,
        llmEnabled: true,
        ...input,
      });
    // kmeans: API 스위치와 상관없이 KMEANS, 8장 미만이면 MEAN, 변화 1건마다
    expect(plan({ algorithm: 'kmeans', llmEnabled: false })).toBe('KMEANS');
    expect(plan({ algorithm: 'kmeans', usableLikes: 7 })).toBe('MEAN');
    expect(
      plan({ algorithm: 'kmeans', latest: { method: 'KMEANS' }, changes: 1 }),
    ).toBe('KMEANS');
    // groupmeans: 8장 미만 · API 꺼짐이면 MEAN
    expect(plan({ algorithm: 'groupmeans' })).toBe('GROUPMEANS');
    expect(plan({ algorithm: 'groupmeans', usableLikes: 7 })).toBe('MEAN');
    expect(plan({ algorithm: 'groupmeans', llmEnabled: false })).toBe('MEAN');
    // groupmeans끼리는 4건 쌓일 때만, MEAN에서 넘어오면 바로
    const latest = { method: 'GROUPMEANS' as const };
    expect(plan({ algorithm: 'groupmeans', latest, changes: 3 })).toBe('NONE');
    expect(plan({ algorithm: 'groupmeans', latest, changes: 4 })).toBe(
      'GROUPMEANS',
    );
    expect(
      plan({ algorithm: 'groupmeans', latest: { method: 'MEAN' }, changes: 1 }),
    ).toBe('GROUPMEANS');
    // 알고리즘을 바꾸면 다음 변화 때 바로 (LLM → GROUPMEANS)
    expect(
      plan({ algorithm: 'groupmeans', latest: { method: 'LLM' }, changes: 1 }),
    ).toBe('GROUPMEANS');
    // 값이 없으면 llm
    expect(plan({ latest: { method: 'KMEANS' } })).toBe('LLM');
    expect(plan({ algorithm: 'mean' })).toBe('MEAN');
  });
});

describe('PREF · 취향 만들기 (테스트 DB, 가짜 LLM)', () => {
  it('PREF-15 USER_PREFERENCE_ALGORITHM=kmeans면 군집마다 군집 중심 벡터를 저장하고(캡션은 설명용), 묶음이 1개면 MEAN (LLM · 임베딩 호출 없음)', async () => {
    process.env.USER_PREFERENCE_ALGORITHM = 'kmeans';
    const { userId } = await createUserAccount('PREF15');
    const t0 = new Date();
    // 노션 기준(4장 · 실루엣 0.29)으로 실제로 갈리는 시드 사용자의 좋아요 16장
    const liked = await splittingSeedLikes();
    await likeMany(userId, liked, t0);
    const callsBefore = fake.llmCalls;
    const now = new Date(t0.getTime() + MINUTE);
    const outcome = await buildUserPreference(userId, now);
    expect(outcome).toMatchObject({ result: 'SAVED', method: 'KMEANS' });
    expect(fake.llmCalls).toBe(callsBefore);

    // 좋아요 순서(최신순)대로 다시 군집을 만들어 저장 값과 비교한다
    const features = await prisma.photo_features.findMany({
      where: { photo_id: { in: liked } },
    });
    const byId = new Map(features.map((f) => [f.photo_id, f]));
    const ordered = [...liked].reverse().map((id) => byId.get(id)!);
    const expected = clusterPhotoVectors(ordered.map((f) => f.embedding));
    expect(expected.clusters).toHaveLength(2); // 전제: 2개로 갈린다

    const rows = await prisma.user_preferences.findMany({
      where: { user_id: userId, version: now },
      orderBy: { side: 'asc' },
    });
    expect(rows).toHaveLength(expected.clusters.length);
    rows.forEach((row, i) => {
      const cluster = expected.clusters[i]!;
      const rep = ordered[cluster.representative_photo_number - 1]!;
      expect(row.summary).toBe(rep.summary);
      expect(row.subject).not.toBeNull();
      expect(row.model).toBeNull();
      expect(row.prompt_version).toBeNull();
      row.embedding.forEach((x, j) =>
        expect(x).toBeCloseTo(cluster.centroid[j]!, 6),
      );
      // 군집 사진이 모두 같은 값인 칸은 그 값, 아니면 대표 사진 값
      for (const field of ['subject', 'place', 'mood', 'look'] as const) {
        const values = cluster.photo_numbers.map((n) => ordered[n - 1]![field]);
        expect(row[field]).toBe(
          values.every((v) => v === values[0]) ? values[0] : rep[field],
        );
      }
    });

    // 바뀌면 다시 만든다 (MEAN처럼 변화 1건이면 충분)
    const extra = photoIds.find((id) => !liked.includes(id))!;
    await like(userId, extra, new Date(t0.getTime() + 2 * MINUTE));
    expect(
      await buildUserPreference(userId, new Date(t0.getTime() + 3 * MINUTE)),
    ).toMatchObject({ result: 'SAVED' });

    // 한 스타일 8장이면 묶음 1개 → MEAN (결정 3)
    const single = await createUserAccount('PREF15B');
    const oneStyle = await stylePhotos(
      { look: 'CINEMATIC', exposure: 'LOW_KEY' },
      8,
    );
    await likeMany(single.userId, oneStyle, t0);
    expect(
      clusterPhotoVectors(
        (await likedFeatures(oneStyle)).map((f) => f.embedding),
      ).clusters,
    ).toHaveLength(1); // 전제: 나뉘지 않는다
    expect(
      await buildUserPreference(single.userId, new Date(t0.getTime() + MINUTE)),
    ).toMatchObject({ result: 'SAVED', method: 'MEAN', sides: 1 });
  });

  // 서로 다른 스타일 사진 (군집이 갈리도록)
  const stylePhotos = async (
    where: { look: string; exposure: string },
    take: number,
  ) =>
    (
      await prisma.photo_features.findMany({
        where: { ...where, summary: { not: null } },
        orderBy: { photo_id: 'asc' },
        take,
        select: { photo_id: true },
      })
    ).map(({ photo_id }) => photo_id);

  // groupmeans 규칙으로 2개로 갈리는 시드 사용자의 최근 좋아요 (오래된 것부터, likeMany에 그대로 넣으면 같은 순서가 된다)
  const splittingSeedLikes = async () => {
    const users = await prisma.$queryRaw<{ user_id: string }[]>`
      SELECT user_id::text FROM photo_likes
      GROUP BY user_id HAVING count(*) >= 16 ORDER BY user_id LIMIT 100`;
    for (const { user_id } of users) {
      const likes = await prisma.photo_likes.findMany({
        where: { user_id },
        orderBy: [{ created_at: 'desc' }, { photo_id: 'desc' }],
        take: 16,
        select: {
          photo_id: true,
          photo: { select: { feature: { select: { embedding: true } } } },
        },
      });
      const vectors = likes.map((l) => l.photo.feature?.embedding ?? []);
      if (vectors.some((v) => v.length !== 128)) continue;
      const result = clusterPhotoVectors(vectors);
      if (result.clusters.length === 2) {
        return likes.map(({ photo_id }) => photo_id).reverse();
      }
    }
    throw new Error('2개로 갈리는 시드 사용자가 없습니다.');
  };

  // 좋아요 순서(최신순)의 사진 캡션 · 벡터
  const likedFeatures = async (liked: string[]) => {
    const features = await prisma.photo_features.findMany({
      where: { photo_id: { in: liked } },
    });
    const byId = new Map(features.map((f) => [f.photo_id, f]));
    return [...liked].reverse().map((id) => byId.get(id)!);
  };

  it('PREF-17 USER_PREFERENCE_ALGORITHM=groupmeans: 군집 2개 → 칸 채우기(일치 횟수 대표) → 임베딩, LLM은 부르지 않고 4건마다 다시 만든다', async () => {
    enableLlm();
    process.env.USER_PREFERENCE_ALGORITHM = 'groupmeans';
    // 문턱(실루엣 0.29)이 높아 스타일 두 개를 골라도 잘 안 갈린다 → 시드 사용자 중 실제로 갈리는 좋아요 16장을 쓴다
    const liked = await splittingSeedLikes();
    const { userId } = await createUserAccount('PREF17');
    const t0 = new Date();
    await likeMany(userId, liked, t0);

    const ordered = await likedFeatures(liked);
    const expected = clusterPhotoVectors(ordered.map((f) => f.embedding));
    expect(expected.clusters).toHaveLength(2); // 전제: 두 스타일이 갈린다

    const [llmBefore, embedBefore] = [fake.llmCalls, fake.embedCalls];
    const now = new Date(t0.getTime() + MINUTE);
    expect(await buildUserPreference(userId, now)).toMatchObject({
      result: 'SAVED',
      method: 'GROUPMEANS',
      sides: 2,
    });
    expect(fake.llmCalls).toBe(llmBefore);
    expect(fake.embedCalls).toBe(embedBefore + 1);

    const captions = ordered.map(
      (f) =>
        Object.fromEntries(
          (Object.keys(f) as (keyof typeof f)[]).map((k) => [k, f[k]]),
        ) as unknown as Caption,
    );
    const rows = await prisma.user_preferences.findMany({
      where: { user_id: userId, version: now },
      orderBy: { side: 'asc' },
    });
    rows.forEach((row, i) => {
      const { caption } = completePreferenceCaption(
        {
          group_name: 'g',
          photo_numbers: expected.clusters[i]!.photo_numbers,
          dominant_fields: {},
        },
        captions,
      );
      expect(row.summary).toBe(caption.summary);
      expect(row.look).toBe(caption.look);
      expect(row.exposure).toBe(caption.exposure);
      // 벡터는 군집 중심이 아니라 캡션 임베딩 (가짜 임베딩: i번째 글은 i번 축)
      expect(row.embedding[i]).toBe(1);
      expect(row.model).toBeNull();
      expect(row.prompt_version).toBeNull();
    });

    // 변화 3건까지는 그대로, 4건째에 다시 만든다
    const extra = photoIds.filter((id) => !liked.includes(id)).slice(0, 4);
    for (const [i, id] of extra.entries()) {
      await like(userId, id, new Date(t0.getTime() + (2 + i) * MINUTE));
      const at = new Date(t0.getTime() + (2 + i) * MINUTE + 30_000);
      const outcome = await buildUserPreference(userId, at);
      if (i < 3) expect(outcome).toMatchObject({ result: 'SKIPPED' });
      else expect(outcome).toMatchObject({ result: 'SAVED' });
    }
  });

  it('PREF-18 groupmeans에서 묶음이 1개면 임베딩 없이 MEAN (결정 3)', async () => {
    enableLlm();
    process.env.USER_PREFERENCE_ALGORITHM = 'groupmeans';
    const liked = await stylePhotos(
      { look: 'CINEMATIC', exposure: 'LOW_KEY' },
      8,
    );
    const { userId } = await createUserAccount('PREF18');
    const t0 = new Date();
    await likeMany(userId, liked, t0);
    const ordered = await likedFeatures(liked);
    expect(
      clusterPhotoVectors(ordered.map((f) => f.embedding)).clusters,
    ).toHaveLength(1); // 전제: 한 스타일이라 나뉘지 않는다

    const embedBefore = fake.embedCalls;
    expect(
      await buildUserPreference(userId, new Date(t0.getTime() + MINUTE)),
    ).toMatchObject({ result: 'SAVED', method: 'MEAN', sides: 1 });
    expect(fake.embedCalls).toBe(embedBefore);
    const state = await prisma.user_preference_states.findUniqueOrThrow({
      where: { user_id: userId },
    });
    expect(state.last_attempt_at).toBeNull(); // API를 부르지 않아 시도로 세지 않음
  });

  it('PREF-19 LLM이 2장 이상 묶음을 1개만 돌려주면 임베딩 없이 MEAN (결정 3)', async () => {
    enableLlm();
    fake.oneGroup = true;
    const { userId } = await createUserAccount('PREF19');
    const t0 = new Date();
    const liked = photoIds.slice(0, 6);
    await likeMany(userId, liked, t0);
    const [llmBefore, embedBefore] = [fake.llmCalls, fake.embedCalls];
    expect(
      await buildUserPreference(userId, new Date(t0.getTime() + MINUTE)),
    ).toMatchObject({ result: 'SAVED', method: 'MEAN', sides: 1 });
    expect(fake.llmCalls).toBe(llmBefore + 1);
    expect(fake.embedCalls).toBe(embedBefore);

    const [row] = await prisma.user_preferences.findMany({
      where: { user_id: userId },
    });
    const expected = meanVector(
      (await likedFeatures(liked)).map((f) => f.embedding),
    );
    row!.embedding.forEach((x, i) => expect(x).toBeCloseTo(expected[i]!, 6));
  });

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

  it('PREF-06 LLM 취향은 좋아요 · 취소 4건이 쌓일 때만 다시 만들고, 피드용 조회는 최신 · 커서 버전을 돌려준다', async () => {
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

    // 4건 더 → 세 번째 세트 (최신 10세트 안이라 앞 세트도 남는다)
    await likeMany(
      userId,
      photoIds.slice(12, 16),
      new Date(t0.getTime() + 2 * HOUR + MINUTE),
    );
    await buildUserPreference(userId, new Date(t0.getTime() + 3 * HOUR));
    expect((await versions(userId)).map((v) => v.version)).toEqual([
      t0.getTime() + 3 * HOUR,
      t0.getTime() + 2 * HOUR,
      t0.getTime() + 10 * MINUTE,
    ]);

    // 피드용 조회: 최신 / 커서에 적힌 직전 버전 / 없는 버전
    const latest = await getUserPreferences(userId);
    expect(latest?.version.getTime()).toBe(t0.getTime() + 3 * HOUR);
    expect(latest?.embeddings).toHaveLength(2);
    const previous = await getUserPreferences(
      userId,
      new Date(t0.getTime() + 2 * HOUR),
    );
    expect(previous?.version.getTime()).toBe(t0.getTime() + 2 * HOUR);
    expect(
      await getUserPreferences(userId, new Date(t0.getTime() + 15 * MINUTE)),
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

  it('PREF-09 좋아요 API는 기록만 하고, 추천 피드 첫 페이지 요청 때 취향을 만든다 (스크롤 중에는 만들지 않고, 좋아요를 모두 취소하면 새로고침 때 지운다)', async () => {
    const { userId, token } = await createUserAccount('PREF09');
    const like = await api()
      .put(`/photos/${photoIds[0]}/like`)
      .set(bearer(token));
    expect(like.status).toBe(200);
    expect(await versions(userId)).toHaveLength(0); // 좋아요만으로는 만들지 않는다

    const first = await api()
      .get('/photos?sort=recommended&limit=5')
      .set(bearer(token));
    expect(first.status).toBe(200);
    expect(await versions(userId)).toHaveLength(1);

    // 스크롤(커서 있음) 중 좋아요를 더 눌러도 만들지 않는다
    await api().put(`/photos/${photoIds[1]}/like`).set(bearer(token));
    await api()
      .get(
        `/photos?sort=recommended&limit=5&cursor=${encodeURIComponent(first.body.nextCursor)}`,
      )
      .set(bearer(token));
    expect(await versions(userId)).toHaveLength(1);

    // 새로고침하면 반영한다 (MEAN은 변화마다)
    await api().get('/photos?sort=recommended&limit=5').set(bearer(token));
    expect(await versions(userId)).toHaveLength(2);

    // 비회원 · 다른 정렬은 만들지 않는다
    await api().delete(`/photos/${photoIds[0]}/like`).set(bearer(token));
    await api().delete(`/photos/${photoIds[1]}/like`).set(bearer(token));
    await api().get('/photos?sort=latest&limit=5').set(bearer(token));
    expect(await versions(userId)).toHaveLength(2);

    // 좋아요를 모두 취소한 뒤 새로고침 → 지운다
    await api().get('/photos?sort=recommended&limit=5').set(bearer(token));
    expect(await versions(userId)).toHaveLength(0);
  });

  it('PREF-11 보관은 최신 10세트: 넘으면 가장 오래된 버전부터 지우고, 10세트 안의 커서 버전은 남는다', async () => {
    const { userId } = await createUserAccount('PREF11');
    const t0 = new Date();
    const at = (n: number) => new Date(t0.getTime() + n * MINUTE);
    // MEAN은 변화마다 다시 만든다 → 좋아요 + 만들기 12번 = 세트 12개를 만들려 함
    for (let i = 0; i < 12; i += 1) {
      await like(userId, photoIds[i]!, at(i * 2));
      await buildUserPreference(userId, at(i * 2 + 1));
    }
    const kept = (await versions(userId)).map((v) => v.version);
    expect(kept).toHaveLength(10);
    // 가장 오래된 2개(첫 · 둘째 세트)만 지워졌다
    expect(kept.at(-1)).toBe(at(5).getTime());
    expect(await getUserPreferences(userId, at(1))).toBeNull();
    expect((await getUserPreferences(userId, at(5)))?.version).toEqual(at(5));
  });

  it('PREF-21 피드 유사도 순위 비율은 DB(pgvector)에서 계산하고, 앱에서 벡터로 계산한 값과 같다(한 칸 이내) (기준 시각 이후 사진 · 벡터 없는 사진 제외)', async () => {
    const features = await prisma.photo_features.findMany({
      where: { photo: { created_at: { lte: new Date() } } },
      select: { photo_id: true, embedding: true },
    });
    const withVector = features.filter((f) => f.embedding.length === 128);
    const h = withVector[0]!.embedding;
    const dot = (a: number[], b: number[]) =>
      a.reduce((sum, x, i) => sum + x * b[i]!, 0);
    const expected = percentileRanks(
      withVector.map((f) => dot(h, f.embedding)),
    );

    const ranks = await similarityRanks(h, new Date());
    expect(ranks.size).toBe(withVector.length);
    // pgvector는 4바이트 실수로 저장해, 유사도가 거의 같은 사진끼리는 한 칸까지 앞뒤가 바뀔 수 있다
    const step = 1 / (withVector.length - 1);
    withVector.forEach((f, i) =>
      expect(
        Math.abs(ranks.get(f.photo_id)! - expected[i]!),
      ).toBeLessThanOrEqual(step + 1e-9),
    );
    // 자기 자신이 가장 가깝다
    expect(ranks.get(withVector[0]!.photo_id)).toBe(1);
    // 기준 시각보다 먼저면 사진이 없다
    expect((await similarityRanks(h, new Date(0))).size).toBe(0);
  });

  it('PREF-22 FEED_METRICS_ENABLED=true일 때만 추천 피드 응답에 측정값(metrics) · Server-Timing을 붙인다', async () => {
    const { userId, token } = await createUserAccount('PREF22');
    // 좋아요 시각은 과거로 (likeMany는 1초씩 늘려 넣어 지금보다 뒤가 될 수 있다)
    await likeMany(
      userId,
      photoIds.slice(0, 2),
      new Date(Date.now() - 10 * MINUTE),
    );

    // 꺼져 있으면 응답 모양이 지금과 같다
    const off = await api()
      .get('/photos?sort=recommended&limit=5')
      .set(bearer(token));
    expect(off.status).toBe(200);
    expect(off.body.metrics).toBeUndefined();
    expect(off.headers['server-timing']).toBeUndefined();

    process.env.FEED_METRICS_ENABLED = 'true';
    try {
      await like(userId, photoIds[2]!, new Date(Date.now() - MINUTE));
      const on = await api()
        .get('/photos?sort=recommended&limit=5')
        .set(bearer(token));
      expect(on.status).toBe(200);
      expect(on.body.metrics).toMatchObject({
        algorithm: 'llm',
        method: 'MEAN', // LLM이 꺼진 테스트 환경이라 MEAN
        rebuilt: true,
        likes: { used: 3, total: 3 },
        // MEAN은 캡션 칸이 비어 있다
        captions: [
          {
            side: 1,
            look: null,
            exposure: null,
            color: null,
            mood: null,
            summary: null,
          },
        ],
        sides: 1,
      });
      // MEAN은 캡션 대신 평균을 만든 좋아요 요약을 준다
      expect(on.body.metrics.meanReference).toMatchObject({ photos: 3 });
      expect(on.body.metrics.meanReference.fields.look.length).toBeGreaterThan(
        0,
      );
      expect(typeof on.body.metrics.meanReference.nearestSummary).toBe(
        'string',
      );
      const names = on.body.metrics.steps.map((s: { name: string }) => s.name);
      expect(names).toEqual(
        expect.arrayContaining([
          'pref-load',
          'pref-save',
          'similarity',
          'sort',
        ]),
      );
      expect(on.body.metrics.totalMs).toBeGreaterThan(0);
      expect(on.headers['server-timing']).toContain('similarity;dur=');

      // 다음 페이지(스크롤)는 취향을 만들지 않는다
      const next = await api()
        .get(
          `/photos?sort=recommended&limit=5&cursor=${encodeURIComponent(on.body.nextCursor)}`,
        )
        .set(bearer(token));
      expect(next.body.metrics.rebuilt).toBe(false);
      expect(next.body.metrics.likes).toBeNull();
      expect(
        next.body.metrics.steps.some((s: { name: string }) =>
          s.name.startsWith('pref-'),
        ),
      ).toBe(false);

      // 추천순이 아니면 붙이지 않는다
      const latest = await api()
        .get('/photos?sort=latest&limit=5')
        .set(bearer(token));
      expect(latest.body.metrics).toBeUndefined();
    } finally {
      process.env.FEED_METRICS_ENABLED = 'false';
    }
  });
});
