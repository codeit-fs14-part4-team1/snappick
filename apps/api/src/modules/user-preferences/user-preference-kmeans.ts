import {
  USER_PREFERENCE,
  USER_PREFERENCE_KMEANS,
} from './user-preference.config.js';

/**
 * 좋아요 사진 벡터 → 군집 최대 2개 (LLM 없이 묶기, method KMEANS · GROUPMEANS)
 *
 * 사진 벡터는 길이 1이라 코사인 유사도(내적)로 비교한다 (spherical k-means: 중심도 길이 1로 맞춤)
 * 같은 입력이면 항상 같은 결과가 나오게 초기 중심을 무작위가 아닌 규칙으로 고른다
 * - 1번 중심: 전체 평균과 가장 가까운 사진
 * - 2번 중심: 나머지 사진을 하나씩 모두 시도해 가장 잘 묶인 결과
 *
 * 2개로 나누는 조건 (아니면 전체를 1개 군집으로)은 방식마다 ClusterRule로 받는다
 * - 사진이 2 × minClusterSize장 이상
 * - 군집 크기 조건 (작은 군집을 버릴지 · 그런 나눔을 금지할지)
 * - 실루엣 평균이 minSilhouette 이상 (억지로 나눈 군집을 막음)
 */

export type PhotoCluster = {
  photo_numbers: number[]; // 좋아요 순서 번호 (1부터, 오름차순)
  centroid: number[]; // 군집 사진 벡터 평균 → 길이 1 (취향 벡터로 저장)
  representative_photo_number: number; // 중심과 가장 가까운 사진
};

export type ClusterResult = {
  clusters: PhotoCluster[];
  silhouette: number | null; // 2개로 나눠 본 결과의 실루엣 평균 (나눠 보지 않았으면 null)
  dropped_photo_numbers: number[]; // 1장 군집으로 버린 사진
  iterations: number;
};

const dot = (a: number[], b: number[]) =>
  a.reduce((sum, x, i) => sum + x * b[i]!, 0);

// 벡터 평균 → 길이 1 (서비스의 meanVector도 이 함수를 쓴다)
export function normalizedMean(vectors: number[][]): number[] {
  const sum = vectors[0]!.map((_, i) =>
    vectors.reduce((total, vector) => total + vector[i]!, 0),
  );
  const norm = Math.sqrt(sum.reduce((total, x) => total + x * x, 0));
  return norm ? sum.map((x) => x / norm) : sum;
}

// 가장 큰 값의 위치 (동점이면 앞쪽 = 좋아요 순서가 앞인 사진)
const argMax = (values: number[]) =>
  values.reduce((best, value, i) => (value > values[best]! ? i : best), 0);

function toCluster(indexes: number[], vectors: number[][]): PhotoCluster {
  const centroid = normalizedMean(indexes.map((i) => vectors[i]!));
  const representative =
    indexes[argMax(indexes.map((i) => dot(vectors[i]!, centroid)))]!;
  return {
    photo_numbers: indexes.map((i) => i + 1),
    centroid,
    representative_photo_number: representative + 1,
  };
}

// 실루엣 평균 (거리 = 1 − 코사인 유사도). 1에 가까울수록 잘 나뉨, 0 근처면 경계가 흐림
export function silhouetteScore(
  vectors: number[][],
  assignment: number[],
): number {
  const scores = vectors.map((vector, i) => {
    const distances = [0, 1].map((cluster) => {
      const others = vectors.filter(
        (_, j) => j !== i && assignment[j] === cluster,
      );
      return others.length === 0
        ? 0
        : others.reduce((sum, other) => sum + (1 - dot(vector, other)), 0) /
            others.length;
    });
    const own = distances[assignment[i]!]!;
    const other = distances[1 - assignment[i]!]!;
    const max = Math.max(own, other);
    return max === 0 ? 0 : (other - own) / max;
  });
  return scores.reduce((sum, s) => sum + s, 0) / scores.length;
}

/**
 * 초기 중심 2개로 K-means 한 번 (배정 → 중심 다시 계산, 배정이 그대로면 멈춤)
 * fit: 사진과 자기 군집 중심의 유사도 합 (클수록 잘 묶임). 빈 군집이 생기면 null
 */
function runKmeans(vectors: number[][], initial: number[][]) {
  let centroids = initial;
  let assignment: number[] = [];
  let iterations = 0;
  while (iterations < USER_PREFERENCE_KMEANS.maxIterations) {
    iterations += 1;
    const next = vectors.map((v) => argMax(centroids.map((c) => dot(v, c))));
    if (next.every((cluster, i) => cluster === assignment[i])) break;
    assignment = next;
    const members = [0, 1].map((cluster) =>
      vectors.filter((_, i) => assignment[i] === cluster),
    );
    if (members.some((m) => m.length === 0)) return null;
    centroids = members.map(normalizedMean);
  }
  const fit = vectors.reduce(
    (sum, v, i) => sum + dot(v, centroids[assignment[i]!]!),
    0,
  );
  return { assignment, fit, iterations };
}

/**
 * 군집 규칙 (방식마다 다르다)
 * - minClusterSize: 2개로 나눌 때 한 군집의 최소 사진 수
 * - minSilhouette: 2개로 나눈 결과의 실루엣 평균 문턱 (낮으면 1개 군집)
 * - smallCluster
 *   - drop: 가장 잘 묶인 나눔에서 작은 쪽을 버리고 나머지를 1개 군집으로 (KMEANS, LLM이 1장 묶음을 버리는 것과 같음)
 *   - forbid: 두 군집이 모두 minClusterSize 이상인 나눔만 고르고, 없으면 전체를 1개 군집으로 (GROUPMEANS, 문서 B2)
 */
export type ClusterRule = {
  minClusterSize: number;
  minSilhouette: number;
  smallCluster: 'drop' | 'forbid';
};

/**
 * vectors: 좋아요 사진 벡터 (좋아요 순서, 길이 1)
 */
export function clusterPhotoVectors(
  vectors: number[][],
  rule: ClusterRule,
): ClusterResult {
  const all = vectors.map((_, i) => i);
  const single = (
    silhouette: number | null,
    iterations: number,
  ): ClusterResult => ({
    clusters: [toCluster(all, vectors)],
    silhouette,
    dropped_photo_numbers: [],
    iterations,
  });

  const { minClusterSize, minSilhouette, smallCluster } = rule;
  if (USER_PREFERENCE.maxGroups < 2 || vectors.length < 2 * minClusterSize) {
    return single(null, 0);
  }

  // 1번 중심은 고정, 2번 중심 후보를 모두 돌려 군집 안 유사도 합이 가장 큰 결과를 쓴다
  // (가장 먼 사진 하나만 쓰면 튀는 사진이 혼자 군집이 되는 경우가 많다. 최대 16장이라 모두 돌려도 가볍다)
  // forbid면 두 군집이 모두 minClusterSize 이상인 결과 중에서만 고른다
  const mean = normalizedMean(vectors);
  const first = argMax(vectors.map((v) => dot(v, mean)));
  const sizesOk = (assignment: number[]) =>
    [0, 1].every(
      (cluster) =>
        assignment.filter((c) => c === cluster).length >= minClusterSize,
    );
  let best: { assignment: number[]; fit: number; iterations: number } | null =
    null;
  for (const second of all) {
    if (second === first) continue;
    if (dot(vectors[first]!, vectors[second]!) >= 1 - 1e-9) continue; // 같은 방향이면 나눌 수 없다
    const run = runKmeans(vectors, [vectors[first]!, vectors[second]!]);
    if (!run) continue;
    if (smallCluster === 'forbid' && !sizesOk(run.assignment)) continue;
    if (!best || run.fit > best.fit + 1e-12) best = run;
  }
  if (!best) return single(null, 0);
  const { assignment, iterations } = best;

  const groups = [0, 1].map((cluster) =>
    all.filter((i) => assignment[i] === cluster),
  );
  const kept = groups.filter((g) => g.length >= minClusterSize);
  const silhouette = silhouetteScore(vectors, assignment);

  // drop: 작은 쪽만 버리고 나머지를 1개 군집으로 (forbid는 위에서 걸러 여기 오지 않음)
  if (kept.length === 1) {
    return {
      clusters: [toCluster(kept[0]!, vectors)],
      silhouette,
      dropped_photo_numbers: groups
        .filter((g) => g.length < minClusterSize)
        .flat()
        .map((i) => i + 1),
      iterations,
    };
  }
  if (silhouette < minSilhouette) return single(silhouette, iterations);

  // 큰 군집이 side 1 (같으면 최근 좋아요가 든 군집)
  const ordered = [...groups].sort(
    (a, b) => b.length - a.length || a[0]! - b[0]!,
  );
  return {
    clusters: ordered.map((g) => toCluster(g, vectors)),
    silhouette,
    dropped_photo_numbers: [],
    iterations,
  };
}
