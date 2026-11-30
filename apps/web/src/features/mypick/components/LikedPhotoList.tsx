'use client';

import InfiniteScrollTrigger from '@/components/ui/InfiniteScrollTrigger';
import Masonry from '@/components/ui/Masonry';
import { useLikedPhotos } from '../hooks/useLikedPhotos';
import StateMessage from '@/components/ui/StateMessage';
import LikedPhotoCard from './LikedPhotoCard';
import PhotoDetailModal from '@/features/photos/components/PhotoDetailModal';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export default function LikedPhotoList() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // 피드와 같이 열린 사진을 URL(?photoId=)로 관리해 뒤로가기로 모달을 닫을 수 있게 함
  const photoId = searchParams.get('photoId');

  // null이면 모달을 닫음 (선택한 탭 등 다른 쿼리는 유지)
  const pushPhotoId = (next: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set('photoId', next);
    else params.delete('photoId');

    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  const openPhoto = (id: string) => pushPhotoId(id);
  const closePhoto = () => pushPhotoId(null);

  const {
    data,
    isPending,
    isError,
    isFetchNextPageError,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    refetch,
  } = useLikedPhotos();

  const seen = new Set<string>();
  const photos = (data?.pages.flatMap((page) => page.items) ?? []).filter(
    (photo) => {
      if (seen.has(photo.photoId)) return false;
      seen.add(photo.photoId);
      return true;
    },
  );

  if (isPending) {
    return <StateMessage title="사진을 불러오는 중입니다..." role="status" />;
  }

  if (isError && !data) {
    return (
      <StateMessage
        title="사진을 불러오는 데 실패했습니다."
        button={{
          label: '다시 시도',
          onClick: () => refetch(),
        }}
        role="alert"
      />
    );
  }
  if (photos.length === 0) {
    return (
      <StateMessage
        title="아직 좋아요한 사진이 없어요."
        link={{
          label: '사진 보러가기',
          href: '/',
        }}
        role="status"
      />
    );
  }

  return (
    <>
      <Masonry
        items={photos}
        desktopColumns={5}
        gap={{ desktop: 16 }}
        ariaLabel="좋아요한 사진 목록"
        getKey={(photo) => photo.photoId}
        renderItem={(photo) => (
          <LikedPhotoCard photo={photo} onOpen={openPhoto} />
        )}
      />
      <InfiniteScrollTrigger
        hasNextPage={hasNextPage}
        isFetchingNextPage={isFetchingNextPage}
        isError={isFetchNextPageError}
        onLoadMore={fetchNextPage}
      />
      {/* 공유 링크는 피드와 같이 홈 피드의 사진 상세 주소로 만듦 */}
      <PhotoDetailModal
        photoId={photoId}
        onClose={closePhoto}
        onSelectPhoto={openPhoto}
        getShareUrl={(id) => `${window.location.origin}/?photoId=${id}`}
      />
    </>
  );
}
