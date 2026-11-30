import { ApiError, apiFetch } from '@/lib/api';

type AuthFetchOptions = {
  accessToken: string;
  refreshToken: () => Promise<string>;
  onTokenRefresh: (token: string) => void;
};

// 인증이 필요한 API 요청에 Access Token을 사용함
export async function authFetch<T>(
  path: string,
  options: RequestInit,
  auth: AuthFetchOptions,
): Promise<T | undefined> {
  function request(token: string): Promise<T | undefined> {
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${token}`);

    return apiFetch<T>(path, {
      ...options,
      headers,
      credentials: options.credentials ?? 'same-origin',
    });
  }

  try {
    return await request(auth.accessToken);
  } catch (error) {
    // 소셜 인가 코드 오류는 토큰을 재발급해도 해결되지 않음
    if (
      !(error instanceof ApiError) ||
      error.status !== 401 ||
      error.code === 'INVALID_SOCIAL_AUTH'
    ) {
      throw error;
    }
  }

  const newToken = await auth.refreshToken();
  auth.onTokenRefresh(newToken);
  return request(newToken);
}
