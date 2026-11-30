'use client';

import { useState } from 'react';
import { notFound, useParams } from 'next/navigation';

import PageContainer from '@/components/layout/PageContainer';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';

import { CategoryLabel, RegionLabel } from '@/constants/enum-labels';
import { useAuth } from '@/features/auth/context/AuthContext';
import { ApiError } from '@/lib/api';

import { usePhotographerProfile } from '@/features/profile/hooks/usePhotographerProfile';
import { usePhotographerPhotos } from '@/features/photos/hooks/usePhotographerPhotos';
import { usePhotographerProducts } from '@/features/profile/hooks/usePhotographerProducts';
import { usePhotographerReviews } from '@/features/profile/hooks/usePhotographerReviews';
import { usePhotographerReviewSummary } from '@/features/profile/hooks/usePhotographerReviewSummary';
import { usePhotographerProfileEdit } from '@/features/profile/hooks/usePhotographerProfileEdit';
import { useManagePhotographerReviewReplies } from '@/features/profile/hooks/useManagePhotographerReviewReplies';

import PhotographerBasicInfoModal from '@/features/profile/components/PhotographerBasicInfoModal';
import PhotographerProfileInfo from '@/features/profile/components/PhotographerProfileInfo';
import PhotographerReviewSummary from '@/features/profile/components/PhotographerReviewSummary';
import PhotographerProfileTabs from '@/features/profile/components/PhotographerProfileTabs';
import PhotographerPortfolio from '@/features/profile/components/PhotographerPortfolio';
import PhotographerProducts from '@/features/profile/components/PhotographerProducts';
import PhotographerReviews, {
  type PhotographerReview,
} from '@/features/profile/components/PhotographerReviews';

import AccessDenied from '@/components/ui/AccessDenied';
import AuthCheckFailed from '@/components/ui/AuthCheckFailed';
import LoginRequired from '@/components/ui/LoginRequired';
import StateMessage from '@/components/ui/StateMessage';

import PhotoUploadModal from '@/features/photos-upload/components/PhotoUploadModal';
import PhotoManageModal from '@/features/photos-upload/components/PhotoManageModal';

import stateStyles from '@/features/profile/components/ProfileStateMessage.module.css';
import PhotographerProfileEditPanel from './PhotographerProfileEditPanel';
import styles from './PhotographerProfileEdit.module.css';

export default function PhotographerProfilePage() {
  // 현재 사용자 및 URL 작가 ID 확인
  const { user, authStatus } = useAuth();
  const { photographerId } = useParams<{ photographerId: string }>();

  // 리뷰 페이지 상태
  const [reviewPage, setReviewPage] = useState(1);

  // 사진 업로드·관리 모달 상태
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);

  // 기존 리뷰 답글 관리 Hook
  const {
    createMutation: createReplyMutation,
    updateMutation: updateReplyMutation,
    deleteMutation: deleteReplyMutation,
  } = useManagePhotographerReviewReplies();

  // 실제 작가 프로필 조회
  const {
    data: photographer,
    isPending,
    isError,
    error: profileError,
    isRefetching: isRefetchingPhotographer,
    refetch: refetchPhotographer,
  } = usePhotographerProfile(photographerId);

  // 공개 가능한 프로필 또는 작가 본인일 때 콘텐츠 조회
  const canFetchContent =
    photographer?.isReady === true || photographer?.isSelf === true;

  const contentPhotographerId = canFetchContent ? photographer?.id : undefined;

  // 포트폴리오 조회
  const photosQuery = usePhotographerPhotos(contentPhotographerId);

  const portfolioPhotos =
    photosQuery.data?.pages.flatMap((page) => page.items) ?? [];

  const portfolioTotalCount = photosQuery.data?.pages[0]?.totalCount ?? 0;

  // 촬영 상품 조회
  const productsQuery = usePhotographerProducts(contentPhotographerId);

  // 프로필 편집 상태·임시 초안·저장 처리를 전용 Hook으로 분리
  const {
    isEditingProfile,
    isBasicInfoModalOpen,
    setIsBasicInfoModalOpen,
    editDraft,
    isSavingEdit,
    displayedPhotographer,
    products,
    isProfileReady,
    missingReadinessLabels,
    isLeaveConfirmOpen,
    confirmLeave,
    cancelLeave,
    handleStartProfileEdit,
    handleApplyBasicInfo,
    handleApplyProduct,
    handleDeleteProduct,
    handleCancelProfileEdit,
    handleCompleteProfileEdit,
  } = usePhotographerProfileEdit({
    photographer,
    productsData: productsQuery.data,
    refetchPhotographer,
    refetchProducts: productsQuery.refetch,
  });

  // 준비 완료된 프로필의 조회 화면에서만 AI 리뷰 요약 표시
  const shouldShowReviewSummary =
    photographer?.isReady === true &&
    !(isEditingProfile && photographer?.isSelf === true);

  const reviewSummaryQuery = usePhotographerReviewSummary(
    shouldShowReviewSummary ? photographer?.id : undefined,
  );

  // 리뷰 목록 조회
  const reviewsQuery = usePhotographerReviews(
    contentPhotographerId,
    reviewPage,
  );

  // 리뷰 API 응답을 기존 컴포넌트 형식으로 변환
  const reviews: PhotographerReview[] = (reviewsQuery.data?.items ?? []).map(
    (review) => ({
      reviewId: review.reviewId,
      authorName: review.author?.nickname ?? '알 수 없는 사용자',
      createdAt: review.createdAt,
      rating: review.rating,
      comment: review.comment,
      reply: review.reply
        ? {
            createdAt: review.reply.createdAt,
            comment: review.reply.comment,
          }
        : null,
    }),
  );

  const reviewCount =
    reviewsQuery.data?.totalCount ?? photographer?.reviewCount ?? 0;

  // 본인 프로필(me)은 보호 경로와 같이 로그인 상태를 먼저 확인해 바로 안내함
  // 헤더에서 로그아웃해도 프로필 조회를 기다리지 않고 즉시 로그인 안내를 표시함
  if (photographerId === 'me' && authStatus === 'error') {
    return <AuthCheckFailed />;
  }

  if (photographerId === 'me' && authStatus === 'unauthenticated') {
    return <LoginRequired />;
  }

  // 프로필 조회 중 로딩 상태 표시
  if (isPending) {
    return (
      <PageContainer width="default">
        <StateMessage
          className={stateStyles.page}
          role="status"
          title="작가 프로필을 불러오는 중이에요."
        />
      </PageContainer>
    );
  }

  // 프로필 조회 실패 시 원인에 따라 안내를 나눠 표시함
  if (isError || !photographer) {
    const status =
      profileError instanceof ApiError ? profileError.status : undefined;

    if (status === 401) {
      // 서버·네트워크 문제로 로그인 확인 자체에 실패했다면 로그인을 요구하지 않고 다시 확인하게 함
      if (authStatus === 'error') {
        return <AuthCheckFailed />;
      }

      // 로그인이 필요한 경우 (비로그인으로 /photographers/me): 보호 경로와 같은 공통 안내
      return <LoginRequired />;
    }

    // 권한이 없는 경우 (일반 회원으로 /photographers/me): 결제 화면과 같은 공통 안내
    if (status === 403) {
      return <AccessDenied />;
    }

    // 없는 작가 주소: 예약 상세와 같이 공통 404 페이지를 표시함
    if (status === 404) {
      notFound();
    }

    return (
      <PageContainer width="default">
        <StateMessage
          className={stateStyles.page}
          role="alert"
          title="작가 프로필을 불러오지 못했어요"
          description="잠시 후 다시 시도해 주세요."
          button={{
            label: '다시 시도',
            onClick: () => void refetchPhotographer(),
            disabled: isRefetchingPhotographer,
          }}
        />
      </PageContainer>
    );
  }

  // 프로필이 미완성이면서 본인이 아닌 경우 준비 중 화면 표시
  if (!photographer.isReady && !photographer.isSelf) {
    return (
      <PageContainer width="default">
        <StateMessage
          className={stateStyles.page}
          title="준비 중인 작가예요"
          description={
            '작가님이 프로필을 준비하고 있어요.\n다른 작가의 사진을 둘러보세요.'
          }
          link={{ label: '탐색으로 가기', href: '/' }}
        />
      </PageContainer>
    );
  }

  // 프로필 조회가 완료된 이후에는 항상 유효한 프로필 값을 사용함
  const activeProfile = displayedPhotographer ?? photographer;

  // 임시 변경 사항까지 포함하여 상품 등록에 필요한 기본 정보 완료 여부를 확인함
  const isBasicInfoComplete =
    Boolean(
      photographer.profileImageUrl?.trim() || editDraft?.profileImageFile,
    ) &&
    activeProfile.regions.length > 0 &&
    activeProfile.categories.length > 0 &&
    activeProfile.career !== null &&
    Boolean(activeProfile.introduction?.trim());
  // API 응답을 기존 기본 정보 컴포넌트의 Props에 맞게 변환함
  const profileInfo = {
    nickname: activeProfile.nickname,
    profileImageUrl: activeProfile.profileImageUrl,

    // 저장 대상 작가 ID와 현재 사용자의 저장 여부를 전달함
    photographerId: photographer.id,
    saved: photographer.saved,

    // 촬영 카테고리를 공통 한글 라벨로 변환함
    categories: activeProfile.categories.map(
      (category) =>
        CategoryLabel[category as keyof typeof CategoryLabel] ?? category,
    ),
    // 0년은 1년 미만으로 표시하고, 경력 미입력 상태는 유지함
    careerLabel:
      activeProfile.career === null
        ? null
        : activeProfile.career === 0
          ? '경력 1년 미만'
          : `경력 ${activeProfile.career}년`,

    // 활동 지역을 공통 한글 라벨로 변환함
    regions: activeProfile.regions.map(
      (region) => RegionLabel[region as keyof typeof RegionLabel] ?? region,
    ),
    introduction: activeProfile.introduction,
    reviewCount: photographer.reviewCount,
    ratingAvg: photographer.ratingAvg,

    // 실제 API 응답에서 저장 수와 구매 확정된 예약 건수를 가져옴
    savedCount: photographer.savedCount,
    completedCount: photographer.completedCount,

    // 작가 본인 여부와 프로필 준비 상태 전달
    isSelf: photographer.isSelf,
    isReady: photographer.isReady,

    // 작가 본인의 프로필 편집 모드 진입을 처리함
    onEditProfile: handleStartProfileEdit,

    // 작가 본인의 편집 모드 상태를 전달함
    isEditingProfile: photographer.isSelf && isEditingProfile,

    // 서버 저장 중에는 기본 정보 수정 버튼을 비활성화함
    isSavingEdit,

    // 서버 저장 중에는 기본 정보 수정 모달을 열지 않음
    onEditBasicInfo: () => {
      if (isSavingEdit) return;
      setIsBasicInfoModalOpen(true);
    },

    // 로그인 계정 유형을 전달하고 비회원은 null로 처리함
    viewerAccountType: user?.accountType ?? null,
  };

  return (
    <PageContainer width="default" className={styles.page}>
      {/* 작가 본인의 프로필 편집 상태와 준비 현황을 표시함 */}
      {isEditingProfile && photographer.isSelf && (
        <PhotographerProfileEditPanel
          isProfileReady={isProfileReady}
          missingReadinessLabels={missingReadinessLabels}
          isSavingEdit={isSavingEdit}
          onCancel={handleCancelProfileEdit}
          onComplete={handleCompleteProfileEdit}
        />
      )}

      {/* 실제 API로 조회한 작가 기본 정보 표시 */}
      <PhotographerProfileInfo {...profileInfo} />

      {/* 준비 완료된 프로필의 조회 화면에 실제 AI 리뷰 요약을 표시함 */}
      {shouldShowReviewSummary && (
        <PhotographerReviewSummary
          data={reviewSummaryQuery.data}
          isPending={reviewSummaryQuery.isPending}
          isError={reviewSummaryQuery.isError}
          onRetry={() => void reviewSummaryQuery.refetch()}
          isRetrying={reviewSummaryQuery.isRefetching}
        />
      )}

      {/* 저장하지 않은 변경 사항이 있을 때 사이트 안 링크로 이동하면 확인함 */}
      <Modal
        open={isLeaveConfirmOpen}
        onClose={cancelLeave}
        variant="confirm"
        title="저장하지 않고 나갈까요?"
        description="수정 완료를 누르지 않은 변경 사항은 사라져요."
        className={styles.confirm}
        footer={
          <>
            <Button variant="outline" onClick={cancelLeave}>
              계속 수정
            </Button>
            <Button variant="danger" onClick={confirmLeave}>
              나가기
            </Button>
          </>
        }
      />

      {/* 작가 본인이 모달을 열었을 때만 기본 정보 수정 모달을 렌더링함 */}
      {isBasicInfoModalOpen && isEditingProfile && photographer.isSelf && (
        <PhotographerBasicInfoModal
          open
          onClose={() => setIsBasicInfoModalOpen(false)}
          onApply={handleApplyBasicInfo}
          photographer={activeProfile}
          isSavingEdit={isSavingEdit}
        />
      )}
      {/* 프로필 수정 중에는 콘텐츠 탭을 숨기고 공개 프로필에서만 표시함 */}
      {!(isEditingProfile && photographer.isSelf) && (
        <PhotographerProfileTabs
          portfolioCount={portfolioTotalCount}
          productCount={products.length}
          reviewCount={reviewCount}
        />
      )}

      {/* 실제 포트폴리오 사진 목록 표시 (로딩·실패 안내는 섹션 제목 아래에 표시) */}
      <PhotographerPortfolio
        photos={portfolioPhotos}
        totalCount={portfolioTotalCount}
        hasNextPage={photosQuery.hasNextPage}
        isFetchingNextPage={photosQuery.isFetchingNextPage}
        onLoadMore={() => void photosQuery.fetchNextPage()}
        isSelf={photographer.isSelf}
        isEditing={isEditingProfile && photographer.isSelf}
        isBasicInfoComplete={isBasicInfoComplete}
        onManagePhotos={() => setIsManageModalOpen(true)}
        onUploadPhotos={() => setIsUploadModalOpen(true)}
        loadStatus={{
          isPending: photosQuery.isPending,
          // 이미 받은 사진이 있으면 다음 페이지 실패만으로 목록을 가리지 않음
          isError: photosQuery.isError && portfolioPhotos.length === 0,
          onRetry: () => void photosQuery.refetch(),
          isRetrying: photosQuery.isRefetching,
        }}
      />

      {/* 작가 본인일 때만 포트폴리오 사진 올리기 · 관리 모달을 둠 (열림은 open으로) */}
      {photographer.isSelf && (
        <>
          <PhotoUploadModal
            open={isUploadModalOpen}
            onClose={() => setIsUploadModalOpen(false)}
          />
          <PhotoManageModal
            open={isManageModalOpen}
            onClose={() => setIsManageModalOpen(false)}
            photographerId={photographer.id}
          />
        </>
      )}

      {/* 실제 촬영 상품 목록 표시 (로딩·실패 안내는 섹션 제목 아래에 표시) */}
      <PhotographerProducts
        products={products}
        isSelf={photographer.isSelf}
        isReady={photographer.isReady}
        isEditing={isEditingProfile && photographer.isSelf}
        isSavingEdit={isSavingEdit}
        isBasicInfoComplete={isBasicInfoComplete}
        onApplyProduct={handleApplyProduct}
        onDeleteProduct={handleDeleteProduct}
        loadStatus={{
          isPending: productsQuery.isPending,
          isError: productsQuery.isError,
          onRetry: () => void productsQuery.refetch(),
          isRetrying: productsQuery.isRefetching,
        }}
      />

      {/* 실제 리뷰 및 작가 답글 목록 표시 (로딩·실패 안내는 섹션 제목 아래에 표시) */}
      {!(isEditingProfile && photographer.isSelf) && (
        <PhotographerReviews
          loadStatus={{
            isPending: reviewsQuery.isPending,
            isError: reviewsQuery.isError,
            onRetry: () => void reviewsQuery.refetch(),
            isRetrying: reviewsQuery.isRefetching,
          }}
          reviews={reviews}
          reviewCount={reviewCount}
          ratingAvg={photographer.ratingAvg}
          pagination={{
            currentPage: reviewPage,
            totalPages: reviewsQuery.data?.totalPages ?? 0,
            onPageChange: setReviewPage,
          }}
          isSelf={photographer.isSelf}
          isReady={photographer.isReady}
          onCreateReply={(reviewId, comment) =>
            createReplyMutation.mutateAsync({
              reviewId,
              comment,
            })
          }
          onUpdateReply={(reviewId, comment) =>
            updateReplyMutation.mutateAsync({
              reviewId,
              comment,
            })
          }
          onDeleteReply={(reviewId) =>
            deleteReplyMutation.mutateAsync(reviewId)
          }
        />
      )}
    </PageContainer>
  );
}
