import type { Query, QueryKey } from '@tanstack/react-query';

// 쿼리 키에서 page만 뺀 비교용 문자열 (탭·필터·작가 등 나머지 조건이 같은지 확인)
function scopeOf(key: QueryKey) {
  return JSON.stringify(
    key.map((part) =>
      part !== null && typeof part === 'object' && 'page' in part
        ? { ...part, page: undefined }
        : part,
    ),
  );
}

/**
 * 같은 목록에서 페이지만 바뀔 때 새 페이지를 불러오는 동안 이전 페이지 데이터를 유지합니다.
 * (목록·전체 개수·페이지 번호가 사라지지 않아, 키보드로 누른 페이지 번호의 포커스가 남음)
 * 탭·필터·작가처럼 페이지 외 조건이 바뀌면 이전 데이터를 쓰지 않고 로딩 상태로 둡니다.
 *
 * 사용: useQuery({ queryKey, placeholderData: keepPreviousPage(queryKey), ... })
 */
export function keepPreviousPage<TData>(currentKey: QueryKey) {
  const currentScope = scopeOf(currentKey);

  return (
    previousData: TData | undefined,
    previousQuery: Query<TData, Error, TData, QueryKey> | undefined,
  ) =>
    previousQuery && scopeOf(previousQuery.queryKey) === currentScope
      ? previousData
      : undefined;
}
