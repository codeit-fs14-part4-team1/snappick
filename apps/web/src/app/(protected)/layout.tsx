'use client';

import type { ReactNode } from 'react';
import PageContainer from '@/components/layout/PageContainer';
import AuthCheckFailed from '@/components/ui/AuthCheckFailed';
import LoginRequired from '@/components/ui/LoginRequired';
import StateMessage from '@/components/ui/StateMessage';
import { useAuth } from '@/features/auth/context/AuthContext';
import styles from './layout.module.css';

// 보호 경로의 인증 확인과 안내 화면을 공통으로 처리합니다.
export default function ProtectedLayout({ children }: { children: ReactNode }) {
  const { user, authStatus } = useAuth();

  if (authStatus === 'initializing') {
    return (
      <PageContainer>
        <StateMessage
          className={styles.state}
          title="로그인 정보를 확인하고 있어요."
          role="status"
        />
      </PageContainer>
    );
  }

  if (authStatus === 'error') {
    return <AuthCheckFailed />;
  }

  if (!user || authStatus !== 'authenticated') {
    return <LoginRequired />;
  }

  return children;
}
