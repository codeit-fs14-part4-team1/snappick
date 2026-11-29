'use client';

import { useRouter } from 'next/navigation';
import PageContainer from '@/components/layout/PageContainer';
import { saveReturnPath } from '@/features/auth/returnPath';
import StateMessage from './StateMessage';
import styles from './AccessDenied.module.css';

/**
 * 로그인이 필요한 화면을 비로그인 상태로 열었을 때 주소는 그대로 두고 내용만 교체합니다.
 * 로그인 버튼을 누르면 지금 주소를 저장해 두어, 로그인 후 이 화면으로 돌아옵니다.
 * (보호 경로 레이아웃과 작가 프로필 관리처럼 401을 받는 화면에서 함께 사용)
 */
export default function LoginRequired() {
  const router = useRouter();

  return (
    <PageContainer>
      <StateMessage
        className={styles.state}
        title="로그인이 필요해요"
        description="로그인 후 이용할 수 있어요."
        button={{
          label: '로그인',
          onClick: () => {
            saveReturnPath();
            router.push('/login');
          },
        }}
      />
    </PageContainer>
  );
}
