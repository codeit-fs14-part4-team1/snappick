'use client';

import Tabs from '@/components/ui/Tabs';
import StateMessage from '@/components/ui/StateMessage';
import { useAuth } from '@/features/auth/context/AuthContext';
import { useLikedPhotos } from '../hooks/useLikedPhotos';
import { useSavedPhotographers } from '../hooks/useSavedPhotographers';
import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import LikedPhotoList from './LikedPhotoList';
import SavedPhotographerList from './SavedPhotographerList';
import styles from './MyPickContent.module.css';

export default function MyPickContent() {
  const { user } = useAuth();

  if (user?.accountType !== 'USER') {
    return (
      <StateMessage
        title="일반 회원만 이용할 수 있어요"
        link={{ label: '홈으로', href: '/' }}
        role="status"
      />
    );
  }

  return <MyPickTabs />;
}

// URL의 tab 값이 없거나 알 수 없으면 좋아요한 사진 탭을 보여줌
type MyPickTab = 'likes' | 'photographers';

function getSelectedTab(value: string | null): MyPickTab {
  return value === 'photographers' ? 'photographers' : 'likes';
}

function MyPickTabs() {
  const { data: likedPhotos } = useLikedPhotos();
  const { data: savedPhotographers } = useSavedPhotographers();

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // 작가 프로필 등으로 갔다가 뒤로가기로 돌아와도 선택한 탭이 유지되도록 URL을 기준으로 탭을 정함
  const tabParam = searchParams.get('tab');
  const tab = getSelectedTab(tabParam);

  // tab 없이 들어왔거나(헤더 메뉴의 /mypick) 알 수 없는 값이면 주소를 ?tab=likes로 맞춤
  // 방문 기록을 늘리지 않도록 replace로 바꿈
  useEffect(() => {
    if (tabParam === tab) return;

    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);

    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [tabParam, tab, searchParams, pathname, router]);

  // 선택한 탭을 URL에 반영함 (탭 전환이 방문 기록에 쌓이지 않도록 replace 사용)
  const handleTabChange = (value: string) => {
    const nextTab = getSelectedTab(value);
    if (nextTab === tab) return;

    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', nextTab);

    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const mypickItems = [
    {
      value: 'likes',
      label: '좋아요한 사진',
      count: likedPhotos?.pages[0]?.totalCount,
    },
    {
      value: 'photographers',
      label: '저장한 작가',
      count: savedPhotographers?.pages[0]?.totalCount,
    },
  ];

  return (
    <>
      <Tabs
        items={mypickItems}
        value={tab}
        onValueChange={handleTabChange}
        aria-label="MY 픽 목록"
        className={styles.tabs}
      />

      {tab === 'likes' ? <LikedPhotoList /> : <SavedPhotographerList />}
    </>
  );
}
