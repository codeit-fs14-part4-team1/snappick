'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import PageContainer from '@/components/layout/PageContainer';
import StateMessage from '@/components/ui/StateMessage';
import { useAuth } from '@/features/auth/context/AuthContext';
import styles from './layout.module.css';

// 이미 로그인한 상태로 들어왔을 때 홈으로 이동하기까지 기다리는 시간(초)
const REDIRECT_SECONDS = 3;

// 로그인·회원가입 화면(/login, /signup, /signup/method, /signup/email) 공통 접근 처리
// 이미 로그인한 상태로 들어오면 홈으로 보낸다
// 화면 안에서 로그인·가입에 성공해 로그인 상태가 된 경우는 각 화면의 이동(돌아갈 주소 등)을 따르도록 막지 않는다
export default function AuthLayout({ children }: { children: ReactNode }) {
  const { authStatus } = useAuth();
  const router = useRouter();

  // 처음 들어왔을 때의 로그인 여부 (확인 중 → 비로그인이면 화면 표시, 로그인이면 홈으로 이동)
  const [entry, setEntry] = useState<'checking' | 'guest' | 'signedIn'>(
    'checking',
  );

  // 로그인 확인이 끝난 첫 순간에 한 번만 정함 (이후 로그인·가입 성공으로 상태가 바뀌어도 다시 정하지 않음)
  if (entry === 'checking' && authStatus !== 'initializing') {
    setEntry(authStatus === 'authenticated' ? 'signedIn' : 'guest');
  }

  // 홈으로 이동하기까지 남은 시간(초)
  const [secondsLeft, setSecondsLeft] = useState(REDIRECT_SECONDS);

  // 이미 로그인돼 있으면 1초마다 남은 시간을 줄이고, 0이 되면 홈으로 이동함
  useEffect(() => {
    if (entry !== 'signedIn') return;

    if (secondsLeft <= 0) {
      router.replace('/');
      return;
    }

    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [entry, secondsLeft, router]);

  if (entry === 'guest') return children;

  // 로그인 확인 중이거나 홈으로 이동하는 동안 폼이 잠깐 보이지 않도록 안내만 표시함
  return (
    <PageContainer>
      <StateMessage
        className={styles.state}
        role="status"
        title={
          entry === 'signedIn'
            ? '이미 로그인되어 있어요.'
            : '로그인 정보를 확인하고 있어요.'
        }
        description={
          entry === 'signedIn'
            ? `${Math.max(secondsLeft, 0)}초 뒤 홈으로 이동할게요.`
            : undefined
        }
      />
    </PageContainer>
  );
}
