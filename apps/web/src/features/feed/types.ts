import type { Category, Region, Style } from '@snappick/shared';

export const FEED_SORTS = ['recommended', 'latest', 'popular'] as const;
export type FeedSort = (typeof FEED_SORTS)[number];

export const KEYWORD_MAX_LENGTH = 50;

export type FeedPhoto = {
  photoId: string;
  imageUrl: string;
  width: number;
  height: number;
  photographer: {
    id: string;
    nickname: string;
    profileImageUrl: string | null;
  };
  likeCount: number;
  liked: boolean;
};

// 추천 피드 측정값 (API의 FEED_METRICS_ENABLED=true일 때만 응답에 붙음, 개발 · 시연용)
export type FeedMetrics = {
  algorithm: string;
  method: string | null;
  rebuilt: boolean;
  likes: { used: number; total: number } | null;
  captions: {
    side: number;
    look: string | null;
    exposure: string | null;
    color: string | null;
    mood: string | null;
    summary: string | null;
  }[];
  meanReference: {
    photos: number;
    fields: Record<
      'look' | 'exposure' | 'color' | 'mood',
      { value: string; count: number }[]
    >;
    nearestSummary: string | null;
  } | null;
  sides: number;
  photos: number;
  steps: { name: string; ms: number }[];
  totalMs: number;
  usage: {
    llmInputTokens: number;
    llmOutputTokens: number;
    embeddingTokens: number;
  };
  heapDeltaMB: number;
};

export type FeedPhotosResponse = {
  items: FeedPhoto[];
  totalCount: number;
  nextCursor: string | null;
  metrics?: FeedMetrics;
};

export type FeedPhotosParams = {
  category?: Category;
  styles?: Style[];
  regions?: Region[];
  keyword?: string;
  sort?: FeedSort;
  cursor?: string;
  limit?: number;
};

export type PhotoLikeResponse = {
  photoId: string;
  liked: boolean;
  likeCount: number;
};
