import type { Category } from '../../generated/prisma/client.js';
import { prisma } from '../../lib/prisma.js';
import { ATTRIBUTE_FIELDS } from '../user-preferences/user-preference.config.js';
import { CAPTION_PROMPT_VERSION } from './photo-caption-prompt.js';
import {
  aggregateStyle,
  distinctiveOf,
  STYLE_MIN_PHOTOS,
  STYLE_SUMMARY_VERSION,
  statsToSentence,
  statsToText,
  type StyleAggregate,
  type StylePhotoRow,
} from './photographer-style.js';

/**
 * 작가 스타일 요약 → photographer_features (작가 1명당 1행)
 * - 칸(subject~mood)마다 그 작가 사진 중 비율이 가장 높은 값 1개, summary에 요약 문장
 * - 집계라 LLM을 쓰지 않는다 (model은 비워 두고 prompt_version에 집계 규칙 버전을 적는다)
 * - source_photo_analyzed_at: 집계에 넣은 사진 중 가장 늦은 photo_features.analyzed_at
 *   이 값보다 늦게 분석된 사진이 생기면(작가가 사진을 올려 캡션이 끝나면) 다시 만든다
 * - 캡션이 STYLE_MIN_PHOTOS장 미만인 작가는 만들지 않는다 (있던 행은 그대로 둔다)
 * 원문(칸별 비율 stats, summary_text, 전체 비율, lift)은 저장하지 않고 exportStyleSummaries로 뽑는다
 */

// photographer_features의 칸 (look 1~3 제외)
const PHOTOGRAPHER_FIELDS = ATTRIBUTE_FIELDS.filter(
  (field) => !field.startsWith('look'),
);

type PhotographerRows = {
  photographerId: string;
  nickname: string;
  rows: StylePhotoRow[];
  latestAnalyzedAt: Date | null;
};

async function loadPhotographerRows(
  photographerIds?: string[],
): Promise<PhotographerRows[]> {
  const photos = await prisma.photos.findMany({
    where: {
      ...(photographerIds && { photographer_id: { in: photographerIds } }),
      feature: { is: { analyzed_at: { not: null } } },
    },
    orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    select: {
      photographer_id: true,
      categories: true,
      photographer: {
        select: { auth_account: { select: { nickname: true } } },
      },
      feature: {
        select: {
          ...(Object.fromEntries(
            ATTRIBUTE_FIELDS.map((field) => [field, true]),
          ) as Record<(typeof ATTRIBUTE_FIELDS)[number], true>),
          analyzed_at: true,
        },
      },
    },
  });

  const byPhotographer = new Map<string, PhotographerRows>();
  for (const photo of photos) {
    const group = byPhotographer.get(photo.photographer_id) ?? {
      photographerId: photo.photographer_id,
      nickname: photo.photographer.auth_account.nickname,
      rows: [],
      latestAnalyzedAt: null,
    };
    group.rows.push({
      categories: photo.categories as Category[],
      caption: photo.feature,
    });
    const analyzedAt = photo.feature?.analyzed_at ?? null;
    if (
      analyzedAt &&
      (!group.latestAnalyzedAt || analyzedAt > group.latestAnalyzedAt)
    ) {
      group.latestAnalyzedAt = analyzedAt;
    }
    byPhotographer.set(photo.photographer_id, group);
  }
  return [...byPhotographer.values()];
}

export type StyleRefreshStats = {
  checked: number;
  updated: number;
  skipped: number;
};

/**
 * 작가 스타일을 다시 만든다
 * - force가 아니면 source_photo_analyzed_at보다 늦게 분석된 사진이 있는 작가만 만든다
 * - photographerIds를 주면 그 작가만 본다 (캡션 처리가 끝난 사진의 작가)
 */
export async function refreshPhotographerStyles(
  options: { photographerIds?: string[]; force?: boolean } = {},
): Promise<StyleRefreshStats> {
  const groups = await loadPhotographerRows(options.photographerIds);
  const existing = new Map(
    (
      await prisma.photographer_features.findMany({
        where: { photographer_id: { in: groups.map((g) => g.photographerId) } },
        select: { photographer_id: true, source_photo_analyzed_at: true },
      })
    ).map((row) => [row.photographer_id, row.source_photo_analyzed_at]),
  );

  const stats: StyleRefreshStats = {
    checked: groups.length,
    updated: 0,
    skipped: 0,
  };
  for (const group of groups) {
    const source = existing.get(group.photographerId);
    const upToDate =
      !options.force &&
      source &&
      group.latestAnalyzedAt &&
      group.latestAnalyzedAt <= source;
    const aggregate = upToDate ? null : aggregateStyle(group.rows);
    if (!aggregate || aggregate.photoCount < STYLE_MIN_PHOTOS) {
      stats.skipped++;
      continue;
    }
    const now = new Date();
    const columns = {
      // photographer_features에는 subject~mood만 있고 look 칸은 없다 (원문 JSON에는 들어간다)
      ...Object.fromEntries(
        PHOTOGRAPHER_FIELDS.map((field) => [field, aggregate.topValues[field]]),
      ),
      summary: statsToSentence(aggregate.stats, aggregate.photoCount),
      model: null,
      prompt_version: STYLE_SUMMARY_VERSION,
      analyzed_at: now,
      source_photo_analyzed_at: group.latestAnalyzedAt,
      last_attempt_result: 'OK' as const,
      last_attempt_at: now,
    };
    await prisma.photographer_features.upsert({
      where: { photographer_id: group.photographerId },
      create: { photographer_id: group.photographerId, ...columns },
      update: columns,
    });
    stats.updated++;
  }
  return stats;
}

// ---------- 원문 JSON (전달한 style-summaries-v17.json · distinctive.json과 같은 형식) ----------

const withCategoryLast = (aggregate: StyleAggregate) => {
  const { category, ...fields } = aggregate.stats;
  return { ...fields, ...(category && { category }) };
};

export async function exportStyleSummaries(computedAt = new Date()) {
  const loaded = await loadPhotographerRows();
  // 전체 비율은 사진이 적은 작가까지 모든 사진으로 계산한다
  const all = aggregateStyle(loaded.flatMap((group) => group.rows));
  const groups = loaded
    .map((group) => ({ group, aggregate: aggregateStyle(group.rows) }))
    .filter(({ aggregate }) => aggregate.photoCount >= STYLE_MIN_PHOTOS)
    .sort((a, b) => b.aggregate.photoCount - a.aggregate.photoCount);
  const at = computedAt.toISOString();

  const summaries = groups.map(({ group, aggregate }) => ({
    photographer_id: group.photographerId,
    nickname: group.nickname,
    photo_count: aggregate.photoCount,
    method: 'AGGREGATE',
    caption_version: CAPTION_PROMPT_VERSION,
    computed_at: at,
    summary: statsToSentence(aggregate.stats, aggregate.photoCount),
    summary_text: statsToText(aggregate.stats),
    stats: withCategoryLast(aggregate),
  }));

  const distinctive = {
    caption_version: CAPTION_PROMPT_VERSION,
    computed_at: at,
    global: { photo_count: all.photoCount, stats: withCategoryLast(all) },
    photographers: groups.map(({ group, aggregate }) => ({
      photographer_id: group.photographerId,
      nickname: group.nickname,
      photo_count: aggregate.photoCount,
      summary: statsToSentence(aggregate.stats, aggregate.photoCount),
      stats: withCategoryLast(aggregate),
      distinctive: distinctiveOf(aggregate, all),
    })),
  };
  return { summaries, distinctive };
}
