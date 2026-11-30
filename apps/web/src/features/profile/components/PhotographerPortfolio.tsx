'use client';

import Image from 'next/image';
import Button from '@/components/ui/Button';
import Masonry from '@/components/ui/Masonry';
import StateMessage from '@/components/ui/StateMessage';
import SectionLoadState, {
  isSectionLoading,
  type SectionLoadStatus,
} from './SectionLoadState';
import stateStyles from './ProfileStateMessage.module.css';
import styles from './PhotographerPortfolio.module.css';

// 포트폴리오 사진 데이터 타입 정의
export type PortfolioPhoto = {
  photoId: string;
  imageUrl: string | null;
  width: number;
  height: number;

  // 썸네일 표시 비율 지정, 없으면 원본 비율 사용
  displayAspectRatio?: string;

  // 작가가 지정한 대표 사진 여부 (API 응답의 isRepresentative)
  isRepresentative?: boolean;
};

type PhotographerPortfolioProps = {
  photos: PortfolioPhoto[];
  totalCount: number;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  onLoadMore?: () => void;
  isSelf?: boolean;

  // 프로필 수정 모드 여부를 전달함
  isEditing?: boolean;

  // 기본 정보를 모두 채우기 전에는 사진 관리·올리기 버튼을 비활성화함
  isBasicInfoComplete?: boolean;

  // 사진 관리 모달을 열기 위한 콜백을 정의함
  onManagePhotos?: () => void;

  // 사진 업로드 모달을 열기 위한 콜백을 정의함
  onUploadPhotos?: () => void;

  // 사진 목록 조회 상태 (로딩·실패면 제목 아래에 안내를 표시함)
  loadStatus?: SectionLoadStatus;
};

// 실제 표시 비율에 맞는 Masonry 계산용 크기 반환
function getMasonrySize(photo: PortfolioPhoto) {
  // 이미지가 없으면 임시 배경 비율 사용
  if (!photo.imageUrl) {
    return { width: 4, height: 5 };
  }

  // 지정한 표시 비율을 가로·세로 값으로 변환
  const ratioValues = photo.displayAspectRatio?.split('/').map(Number) ?? [];
  const [width = 0, height = 1] = ratioValues;

  if (
    ratioValues.length <= 2 &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0
  ) {
    return { width, height };
  }

  // 유효한 표시 비율이 없으면 원본 크기 사용
  return { width: photo.width, height: photo.height };
}

export default function PhotographerPortfolio({
  photos,
  totalCount,
  hasNextPage,
  isFetchingNextPage = false,
  onLoadMore,
  isSelf = false,
  isEditing = false,
  isBasicInfoComplete = true,
  onManagePhotos,
  onUploadPhotos,
  loadStatus,
}: PhotographerPortfolioProps) {
  // 원본 사진과 배치용 크기를 함께 구성
  const masonryPhotos = photos.map((photo, index) => ({
    photo,
    imageIndex: index + 1,
    ...getMasonrySize(photo),
  }));

  return (
    <section
      id="portfolio"
      aria-labelledby="portfolio-title"
      className={styles.portfolio}
    >
      {/* 포트폴리오 제목과 편집 모드의 관리 버튼을 표시함 */}
      <div className={styles.header}>
        <h2 id="portfolio-title" className={styles.title}>
          포트폴리오
        </h2>

        {/* 작가 본인이 프로필 수정 중일 때만 관리 버튼을 표시함 */}
        {isSelf && isEditing && (
          <div className={styles.headerActions}>
            {/* 상품 추가 버튼과 같은 공통 버튼 크기(sm)를 사용함 */}
            <Button
              variant="outline"
              size="sm"
              onClick={onManagePhotos}
              disabled={!isBasicInfoComplete}
            >
              사진 관리
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={onUploadPhotos}
              disabled={!isBasicInfoComplete}
            >
              + 사진 올리기
            </Button>
          </div>
        )}
      </div>

      {/* 사진이 없는 경우 작가 본인 여부에 따라 안내를 구분함 */}
      {/* 조회 중·실패면 제목과 관리 버튼은 두고 안내를 표시함 */}
      {isSectionLoading(loadStatus) ? (
        <SectionLoadState subject="포트폴리오를" {...loadStatus} />
      ) : photos.length === 0 ? (
        isSelf ? (
          // 작가 본인에게는 포트폴리오 등록 조건을 함께 안내함
          <StateMessage
            className={stateStyles.section}
            title="아직 올린 사진이 없어요"
            description="포트폴리오를 3장 이상 등록해 주세요."
          />
        ) : (
          <StateMessage
            className={stateStyles.section}
            title="아직 등록된 포트폴리오가 없어요"
          />
        )
      ) : (
        <>
          {/* 공통 Masonry로 사진 목록 배치 */}
          <Masonry
            items={masonryPhotos}
            desktopColumns={4}
            gap={16}
            ariaLabel="포트폴리오 사진 목록"
            getKey={({ photo }) => photo.photoId}
            renderItem={({ photo, imageIndex, width, height }) => (
              <div className={styles.photoItem}>
                {photo.imageUrl ? (
                  <Image
                    src={photo.imageUrl}
                    alt={`포트폴리오 사진 ${imageIndex}`}
                    width={photo.width}
                    height={photo.height}
                    sizes="(max-width: 767px) 50vw, (max-width: 1199px) 33vw, 25vw"
                    className={styles.photoImage}
                    style={{ aspectRatio: `${width} / ${height}` }}
                  />
                ) : (
                  // 이미지가 없는 경우 임시 배경 표시
                  <div
                    className={styles.placeholder}
                    role="img"
                    aria-label={`포트폴리오 예시 사진 ${imageIndex}`}
                  />
                )}

                {photo.isRepresentative && (
                  <span className={styles.representativeBadge}>대표</span>
                )}
              </div>
            )}
          />

          {/* 다음 사진 페이지가 있는 경우 더 보기 버튼 표시 */}
          {(hasNextPage ?? totalCount > photos.length) && (
            <div className={styles.moreButton}>
              <Button
                variant="outline"
                size="md"
                fullWidth
                className={styles.moreButtonLabel}
                onClick={onLoadMore}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage
                  ? '사진을 불러오는 중이에요...'
                  : '포트폴리오 더 보기'}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
