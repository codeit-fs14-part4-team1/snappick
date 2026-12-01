'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { useToast } from '@/components/ui/ToastProvider';
import { takeReturnPath } from '../returnPath';
import {
  type SocialAuthNotice,
  subscribeSocialAuthResult,
} from '../socialAuth';
import styles from './SocialAuthPopupListener.module.css';

type NoticeState = SocialAuthNotice & { message: string };

// 이 창에서 연 소셜 인증 새 창의 결과를 받아 처리함
// 성공: 새 창에서 로그인·가입·연결한 세션을 반영하도록 결과 주소로 새로 불러옴
// 실패: 지금 화면(로그인·가입·내 정보)에 그대로 머물며 오류 토스트를 표시함
//       다음 행동이 필요한 오류(가입되지 않은 계정 등)는 놓치지 않도록 모달로 안내함
export default function SocialAuthPopupListener() {
  const router = useRouter();
  const { showToast } = useToast();
  const [notice, setNotice] = useState<NoticeState | null>(null);

  useEffect(
    () =>
      subscribeSocialAuthResult((result) => {
        if (result.status === 'success') {
          window.location.assign(
            result.useReturnPath ? takeReturnPath() : result.href,
          );
          return;
        }

        if (result.notice) {
          setNotice({ ...result.notice, message: result.message });
          return;
        }

        showToast(result.message, 'error');
      }),
    [showToast],
  );

  const close = () => setNotice(null);

  return (
    <Modal
      open={notice !== null}
      onClose={close}
      variant="confirm"
      title={notice?.title ?? ''}
      description={notice?.message}
      className={styles.confirm}
      footer={
        <>
          <Button variant="outline" onClick={close}>
            닫기
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              const href = notice?.action.href;
              close();
              if (href) router.push(href);
            }}
          >
            {notice?.action.label}
          </Button>
        </>
      }
    />
  );
}
