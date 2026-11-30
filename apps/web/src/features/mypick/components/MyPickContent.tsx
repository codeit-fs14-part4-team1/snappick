'use client';

import Tabs from '@/components/ui/Tabs';
import PhotoDetailModal from '@/features/photos/components/PhotoDetailModal';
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

function getPhotoUrl(photoId: string | null) {
  const url = new URL(window.location.href);
  if (photoId === null) url.searchParams.delete('photoId');
  else url.searchParams.set('photoId', photoId);
  return url;
}

function MyPickTabs() {
  const { data: likedPhotos } = useLikedPhotos();
  const { data: savedPhotographers } = useSavedPhotographers();

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const photoId = searchParams.get('photoId');

  // 작가 프로필 등으로 갔다가 뒤로가기로 돌아와도 선택한 탭이 유지되도록 URL을 기준으로 탭을 정함
  const tabParam = searchParams.get('tab');
  const tab = getSelectedTab(tabParam);

  // tab 없이 들어왔거나(헤더 메뉴의 /mypick) 알 수 없는 값이면 주소를 ?tab=likes로 맞춤
  // 방문 기록을 늘리지 않도록 replace로 바꿈
  useEffect(() => {
    if (tabParam === tab) return;

    const url = new URL(window.location.href);
    const currentTab = url.searchParams.get('tab');
    const selectedTab = getSelectedTab(currentTab);
    if (currentTab === selectedTab) return;

    // 목록 URL을 정리하는 사이에 사진을 열어도 최신 photoId를 유지함
    url.searchParams.set('tab', selectedTab);
    window.history.replaceState(null, '', url);
  }, [tabParam, tab]);

  // 선택한 탭을 URL에 반영함 (탭 전환이 방문 기록에 쌓이지 않도록 replace 사용)
  const handleTabChange = (value: string) => {
    const nextTab = getSelectedTab(value);
    if (nextTab === tab) return;

    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', nextTab);

    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const openPhoto = (id: string) => {
    const url = getPhotoUrl(id);
    if (!new URLSearchParams(window.location.search).has('photoId')) {
      url.searchParams.set('tab', 'likes');
      window.history.pushState({ myPickPhotoOpenedFromList: true }, '', url);
    } else {
      // 모달 안에서 사진을 바꿔도 목록과 모달 사이의 방문 기록을 하나만 유지함
      window.history.replaceState(
        {
          myPickPhotoOpenedFromList:
            window.history.state?.myPickPhotoOpenedFromList === true,
        },
        '',
        url,
      );
    }
  };

  const closePhoto = () => {
    if (window.history.state?.myPickPhotoOpenedFromList === true) {
      window.history.back();
    } else {
      window.history.replaceState(null, '', getPhotoUrl(null));
    }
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

      {tab === 'likes' ? (
        <LikedPhotoList onOpenPhoto={openPhoto} />
      ) : (
        <SavedPhotographerList />
      )}
      <PhotoDetailModal
        photoId={photoId}
        onClose={closePhoto}
        onSelectPhoto={openPhoto}
        getShareUrl={(id) => `${window.location.origin}/?photoId=${id}`}
      />
    </>
  );
}
