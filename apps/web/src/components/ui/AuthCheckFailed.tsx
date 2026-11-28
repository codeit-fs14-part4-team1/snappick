'use client';

import PageContainer from '@/components/layout/PageContainer';
import StateMessage from './StateMessage';
import styles from './AccessDenied.module.css';

/**
 * 서버·네트워크 문제로 로그인 상태를 확인하지 못했을 때(authStatus: 'error') 표시합니다.
 * 비로그인과 구분해, 로그인을 요구하지 않고 새로고침으로 다시 확인하게 합니다.
 * (보호 경로 레이아웃과 작가 프로필 관리처럼 로그인이 필요한 화면에서 함께 사용)
 */
export default function AuthCheckFailed() {
  return (
    <PageContainer>
      <StateMessage
        className={styles.state}
        title="로그인 정보를 확인하지 못했어요"
        role="alert"
        button={{
          label: '다시 시도',
          onClick: () => window.location.reload(),
        }}
      />
    </PageContainer>
  );
}
