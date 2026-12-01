'use client';

import { useToast } from '@/components/ui/ToastProvider';
import Image from 'next/image';
import Button from '@/components/ui/Button';
import styles from './AuthMethodButtons.module.css';

// 이메일 버튼 표시 여부와 각 버튼의 클릭 동작을 전달받음
type AuthMethodButtonsProps = {
  showEmail?: boolean;
  // 버튼 문구: 회원가입은 "…로 시작하기"(기본), 로그인은 "…로 로그인하기"
  action?: 'start' | 'login';
  disabled?: boolean;
  handlers?: {
    kakao?: () => void;
    naver?: () => void;
    google?: () => void;
    email?: () => void;
  };
};

// 로그인과 회원가입에서 함께 사용할 인증 방법을 정의함
const AUTH_METHODS = [
  {
    id: 'kakao',
    name: '카카오',
    icon: '/kakao.png',
  },
  {
    id: 'naver',
    name: '네이버',
    icon: '/naver.png',
  },
  {
    id: 'google',
    name: 'Google',
    icon: '/google.png',
  },
  {
    id: 'email',
    name: '이메일',
    icon: '/email.png',
  },
] as const;

const ACTION_LABEL = {
  start: '로 시작하기',
  login: '로 로그인하기',
} as const;

export default function AuthMethodButtons({
  showEmail = false,
  action = 'start',
  disabled = false,
  handlers = {},
}: AuthMethodButtonsProps) {
  const { showToast } = useToast();

  // showEmail이 true이면 이메일 버튼까지 함께 표시함
  const visibleMethods = AUTH_METHODS.filter(
    (method) => showEmail || method.id !== 'email',
  );

  return (
    <div className={styles.buttons} role="group" aria-label="인증 방법 선택">
      {visibleMethods.map((method) => {
        // 해당 인증 방법에 연결된 클릭 함수를 가져옴
        const handleClick = handlers[method.id];

        return (
          <Button
            key={method.id}
            type="button"
            variant="outline"
            size="lg"
            fullWidth
            className={`${styles.methodButton} ${styles[method.id]}`}
            startIcon={
              <Image
                src={method.icon}
                alt=""
                width={20}
                height={20}
                className={styles.icon}
              />
            }
            onClick={
              handleClick ?? (() => showToast('현재 준비 중인 기능이에요.'))
            }
            disabled={disabled}
          >
            {method.name}
            {ACTION_LABEL[action]}
          </Button>
        );
      })}
    </div>
  );
}
