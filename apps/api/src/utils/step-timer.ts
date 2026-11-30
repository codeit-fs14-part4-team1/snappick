/**
 * 단계별 처리 시간 · 사용량을 모은다 (추천 피드 측정값용, feeds/feed-metrics.ts)
 * 넘겨받지 않은 곳(timer가 undefined)은 measure가 작업만 실행해 측정 비용이 없다
 */
export class StepTimer {
  readonly steps: { name: string; ms: number }[] = [];
  readonly usage = {
    llmInputTokens: 0,
    llmOutputTokens: 0,
    embeddingTokens: 0,
  };
  // 취향 계산에 쓴 좋아요 수 (캡션 · 벡터가 있는 최근 좋아요, 최대 16) · 사용자의 전체 좋아요 수
  likes: { used: number; total: number } | null = null;

  add(name: string, ms: number) {
    this.steps.push({ name, ms: Math.round(ms * 10) / 10 });
  }
}

/** timer가 있으면 시간을 재서 name으로 남기고, 없으면 작업만 실행한다 */
export async function measure<T>(
  timer: StepTimer | undefined,
  name: string,
  task: () => Promise<T>,
): Promise<T> {
  if (!timer) return task();
  const started = performance.now();
  try {
    return await task();
  } finally {
    timer.add(name, performance.now() - started);
  }
}

export function measureSync<T>(
  timer: StepTimer | undefined,
  name: string,
  task: () => T,
): T {
  if (!timer) return task();
  const started = performance.now();
  try {
    return task();
  } finally {
    timer.add(name, performance.now() - started);
  }
}
