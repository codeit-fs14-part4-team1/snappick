'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { useState } from 'react';
import { AuthProvider } from '@/features/auth/context/AuthContext';
import { ToastProvider } from '../components/ui/ToastProvider';
import { GuestLoginProvider } from '../components/ui/GuestLoginProvider';
import SocialAuthPopupListener from '@/features/auth/components/SocialAuthPopupListener';
import { ApiError } from '@/lib/api';

// 기본 재시도 횟수 (React Query 기본값과 같음)
const MAX_QUERY_RETRIES = 3;

// 요청 시간 초과(408)·요청 과다(429)는 잠시 뒤 성공할 수 있어 재시도함
const RETRYABLE_CLIENT_ERRORS = new Set([408, 429]);

// 4xx는 다시 요청해도 결과가 같으므로(로그인 필요, 권한 없음, 없는 주소 등) 재시도하지 않고 바로 안내함
// 서버 오류(5xx)·네트워크 오류는 일시적일 수 있어 기존처럼 재시도함
function shouldRetryQuery(failureCount: number, error: Error) {
  if (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    !RETRYABLE_CLIENT_ERRORS.has(error.status)
  ) {
    return false;
  }

  return failureCount < MAX_QUERY_RETRIES;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, //1분
            retry: shouldRetryQuery,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      {/* 모든 페이지에서 인증 상태를 공유할 수 있도록 연결함 */}
      <AuthProvider>
        {/* 모든 페이지에서 공통 토스트를 사용할 수 있도록 연결함 */}
        <GuestLoginProvider>
          <ToastProvider>
            {/* 소셜 인증 새 창의 결과를 원래 창에서 받아 처리함 */}
            <SocialAuthPopupListener />
            {children}
          </ToastProvider>
        </GuestLoginProvider>
      </AuthProvider>

      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
