'use client';

import { useEffect } from 'react';
import { useToast } from '@/components/ui/ToastProvider';
import { takeReturnPath } from '../returnPath';
import { subscribeSocialAuthResult } from '../socialAuth';

// 이 창에서 연 소셜 인증 새 창의 결과를 받아 처리함
// 성공: 새 창에서 로그인·가입·연결한 세션을 반영하도록 결과 주소로 새로 불러옴
// 실패: 지금 화면(로그인·가입·내 정보)에 그대로 머물며 오류 토스트를 표시함
export default function SocialAuthPopupListener() {
  const { showToast } = useToast();

  useEffect(
    () =>
      subscribeSocialAuthResult((result) => {
        if (result.status === 'success') {
          window.location.assign(
            result.useReturnPath ? takeReturnPath() : result.href,
          );
          return;
        }

        showToast(result.message, 'error');
      }),
    [showToast],
  );

  return null;
}
