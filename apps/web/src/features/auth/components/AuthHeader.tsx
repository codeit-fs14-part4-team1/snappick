'use client';

import { getApiErrorStatus } from '@/lib/api';
import Header, { type HeaderUser } from '@/components/layout/Header';
import { useAuth } from '@/features/auth/context/AuthContext';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';
import { io } from 'socket.io-client';

// 소셜 인증 콜백 화면 (/auth/{provider}/callback): 주로 새 창에서 열려 헤더 링크로 다른 화면에 이동하지 않게 헤더를 숨김
const AUTH_CALLBACK_PATH = /^\/auth\/[^/]+\/callback\/?$/;

// 인증 상태를 기존 Header에 전달함
export default function AuthHeader() {
  const { user, authStatus, accessToken, fetchWithAuth } = useAuth();
  const isAuthCallback = AUTH_CALLBACK_PATH.test(usePathname());

  // 로그인 사용자 정보를 Header에서 사용하는 형식으로 변환함
  const headerUser: HeaderUser | null =
    authStatus === 'authenticated' && user
      ? {
          id: user.id,
          nickname: user.nickname,
          accountType: user.accountType,
          profileImageUrl: user.profileImageUrl,
        }
      : null;

  // 로그인한 경우에만 미읽음 알림을 조회
  const unreadQuery = useQuery({
    queryKey: queryKeys.notifications.hasUnread(),
    enabled: headerUser !== null && !isAuthCallback,
    queryFn: async ({ signal }) => {
      const result = await fetchWithAuth<{ hasUnseen: boolean }>(
        '/me/notifications/has-unread',
        { signal },
      );

      if (!result) throw new Error('미읽음 알림 여부를 확인하지 못했어요.');
      return result;
    },
  });

  const queryClient = useQueryClient();

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_API_BASE_URL;
    if (!url || !accessToken || authStatus !== 'authenticated') return;
    // 콜백 화면에서는 헤더가 없으므로 알림 실시간 연결도 열지 않음
    if (isAuthCallback) return;

    const socket = io(url, {
      auth: { token: accessToken },
      autoConnect: false,
    });

    function refreshNotifications() {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.all,
      });
    }

    socket.on('notification:new', refreshNotifications);
    socket.on('notification:read', refreshNotifications);
    socket.on('notification:seen', refreshNotifications);
    socket.on('connect', refreshNotifications);

    const retryDelays = [1000, 2000, 4000];
    let retryIndex = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let checkingAuth = false;
    let active = true;

    async function recoverAuthentication() {
      if (!active || checkingAuth || retryTimer !== undefined) return;
      checkingAuth = true;

      try {
        await fetchWithAuth('/users/me', { cache: 'no-store' });
        retryIndex = 0;
      } catch (error) {
        const status = getApiErrorStatus(error);
        const isTransient =
          error instanceof TypeError ||
          (status !== undefined && status >= 500 && status < 600);

        const delay = retryDelays[retryIndex];
        if (!active || !isTransient || delay === undefined) return;

        retryIndex += 1;
        retryTimer = setTimeout(() => {
          retryTimer = undefined;
          void recoverAuthentication();
        }, delay);
      } finally {
        checkingAuth = false;
      }
    }

    socket.on('auth:expired', recoverAuthentication);
    function handleConnectError(error: Error) {
      if (error.message === 'UNAUTHORIZED') {
        void recoverAuthentication();
      }
    }
    socket.on('connect_error', handleConnectError);
    socket.connect();

    return () => {
      active = false;
      clearTimeout(retryTimer);
      socket.off('notification:new', refreshNotifications);
      socket.off('notification:read', refreshNotifications);
      socket.off('notification:seen', refreshNotifications);
      socket.off('connect', refreshNotifications);
      socket.off('auth:expired', recoverAuthentication);
      socket.off('connect_error', handleConnectError);
      socket.disconnect();
    };
  }, [accessToken, authStatus, fetchWithAuth, queryClient, isAuthCallback]);

  if (isAuthCallback) return null;

  return (
    <Header
      user={headerUser}
      hasUnseenNotifications={unreadQuery.data?.hasUnseen ?? false}
    />
  );
}
