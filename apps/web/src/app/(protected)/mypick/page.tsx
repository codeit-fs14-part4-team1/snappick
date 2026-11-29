import type { Metadata } from 'next';
import { Suspense } from 'react';
import PageContainer from '@/components/layout/PageContainer';
import StateMessage from '@/components/ui/StateMessage';
import styles from './page.module.css';
import MyPickContent from '@/features/mypick/components/MyPickContent';

export const metadata: Metadata = { title: 'MY 픽 | SnapPick' };

export default function MyPickPage() {
  return (
    <PageContainer className={styles.page}>
      <h1 className={styles.title}>MY 픽</h1>

      {/* 선택한 탭을 URL(useSearchParams)에서 읽으므로 Suspense로 감쌈 */}
      <Suspense
        fallback={
          <StateMessage title="MY 픽을 불러오는 중이에요." role="status" />
        }
      >
        <MyPickContent />
      </Suspense>
    </PageContainer>
  );
}
