'use client';

import { useEffect, useState } from 'react';
import { notFound, useParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/ToastProvider';
import { queryKeys } from '@/lib/queryKeys';
import { useBeforeUnloadWarning } from '@/hooks/useBeforeUnloadWarning';
import { useLinkLeaveConfirm } from '@/hooks/useLinkLeaveConfirm';

import PageContainer from '@/components/layout/PageContainer';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import PhotographerBasicInfoModal from '@/features/profile/components/PhotographerBasicInfoModal';

import { CategoryLabel, RegionLabel } from '@/constants/enum-labels';
import { useAuth } from '@/features/auth/context/AuthContext';
import { savePhotographerProfileImage } from '@/features/profile/api';

import { usePhotographerProfile } from '@/features/profile/hooks/usePhotographerProfile';
import { usePhotographerPhotos } from '@/features/photos/hooks/usePhotographerPhotos';
import { usePhotographerProducts } from '@/features/profile/hooks/usePhotographerProducts';
import { usePhotographerReviews } from '@/features/profile/hooks/usePhotographerReviews';
import { usePhotographerReviewSummary } from '@/features/profile/hooks/usePhotographerReviewSummary';
import { usePhotographerReadiness } from '@/features/profile/hooks/usePhotographerReadiness';
import { useUpdatePhotographerProfile } from '@/features/profile/hooks/useUpdatePhotographerProfile';
import { useManagePhotographerProducts } from '@/features/profile/hooks/useManagePhotographerProducts';
import { useManagePhotographerReviewReplies } from '@/features/profile/hooks/useManagePhotographerReviewReplies';

import type {
  PhotographerProfile,
  PhotographerProduct,
  UpdatePhotographerProfileInput,
  CreatePhotographerProductInput,
} from '@/features/profile/types';

import { ApiError } from '@/lib/api';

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
import stateStyles from '@/features/profile/components/ProfileStateMessage.module.css';
import PhotoUploadModal from '@/features/photos-upload/components/PhotoUploadModal';
import PhotoManageModal from '@/features/photos-upload/components/PhotoManageModal';
import styles from './PhotographerProfileEdit.module.css';

// 변경된 정책에 따라 프로필 필수 항목 5개를 정의함
const REQUIRED_PROFILE_CHECKS = [
  { key: 'profileImage', label: '프로필 이미지' },
  { key: 'regions', label: '활동 지역' },
  { key: 'categories', label: '촬영 카테고리' },
  { key: 'career', label: '경력' },
  { key: 'introduction', label: '상세 소개' },
] as const;

// 편집 시작 시의 값과 서버에 아직 저장하지 않은 값을 분리함
type BasicInfoValues = Pick<
  PhotographerProfile,
  'nickname' | 'career' | 'introduction' | 'regions' | 'categories'
>;

type ProfileEditDraft = {
  originalBasicInfo: BasicInfoValues;
  basicInfo: BasicInfoValues;
  originalProducts: PhotographerProduct[];
  products: PhotographerProduct[];

  // 서버에 저장하지 않은 프로필 이미지 파일을 보관함
  profileImageFile: File | null;

  // 편집 화면에 표시할 이미지 미리보기 URL을 보관함
  profileImagePreviewUrl: string | null;
};

// 배열 참조가 아닌 실제 선택값을 복사함
function pickBasicInfo(profile: PhotographerProfile): BasicInfoValues {
  return {
    nickname: profile.nickname,
    career: profile.career,
    introduction: profile.introduction,
    regions: [...profile.regions],
    categories: [...profile.categories],
  };
}

// 편집을 시작하는 시점의 서버 데이터를 보존함
function createEditDraft(
  profile: PhotographerProfile,
  products: PhotographerProduct[],
): ProfileEditDraft {
  return {
    originalBasicInfo: pickBasicInfo(profile),
    basicInfo: pickBasicInfo(profile),
    originalProducts: products.map((product) => ({ ...product })),
    products: products.map((product) => ({ ...product })),

    // 편집 시작 시 이미지 변경 사항은 없는 상태로 초기화함
    profileImageFile: null,
    profileImagePreviewUrl: null,
  };
}

// 선택 항목은 순서와 관계없이 동일한지 비교함
function sameChoices(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value) => b.includes(value));
}

// 기존 기본 정보와 임시 편집 내용이 달라졌는지 확인함
function sameBasicInfo(a: BasicInfoValues, b: BasicInfoValues) {
  return (
    a.nickname === b.nickname &&
    a.career === b.career &&
    a.introduction === b.introduction &&
    sameChoices(a.regions, b.regions) &&
    sameChoices(a.categories, b.categories)
  );
}

// 화면 데이터에서 실제 상품 API 입력 데이터만 추출함
function toProductInput(
  product: PhotographerProduct,
): CreatePhotographerProductInput {
  return {
    name: product.name,
    price: product.price,
    durationMinutes: product.durationMinutes,
    photoCount: product.photoCount,
    includesOriginal: product.includesOriginal,
    commonNotice: product.commonNotice,
  };
}

// 촬영 상품 필드의 변경 여부를 확인함
function sameProduct(a: PhotographerProduct, b: PhotographerProduct) {
  return (
    JSON.stringify(toProductInput(a)) === JSON.stringify(toProductInput(b))
  );
}

// 편집 시작 시점과 비교해 저장하지 않은 변경 사항이 있는지 확인함
function hasDraftChanges(draft: ProfileEditDraft) {
  if (draft.profileImageFile) return true;
  if (!sameBasicInfo(draft.originalBasicInfo, draft.basicInfo)) return true;
  if (draft.originalProducts.length !== draft.products.length) return true;

  const originalById = new Map(
    draft.originalProducts.map((product) => [product.productId, product]),
  );

  // 새로 추가했거나 내용이 바뀐 상품이 있으면 변경으로 봄
  return draft.products.some((product) => {
    const original = originalById.get(product.productId);
    return original === undefined || !sameProduct(original, product);
  });
}

// 수정 완료 중 실패한 단계 (토스트에 무엇을 저장하지 못했는지 보여줌, 조사까지 포함)
type SaveStage = '기본 정보를' | '프로필 이미지를' | '촬영 상품을' | '프로필을';

// 저장 실패 원인에 따라 사용자가 할 일을 알려주는 토스트 문구를 만듦
// 브라우저가 만든 영어 문구(Failed to fetch)나 상태 코드(API 요청 실패: 500)를 그대로 노출하지 않음
function toSaveErrorMessage(error: unknown, stage: SaveStage): string {
  const failed = `${stage} 저장하지 못했어요.`;

  // 요청 차단·네트워크 끊김: fetch가 TypeError로 실패함
  if (error instanceof TypeError) {
    return `${failed} 네트워크 연결을 확인하고 [수정 완료]를 다시 눌러 주세요.`;
  }

  // 서버 오류: 서버가 보낸 안내 문구가 있으면 함께 보여줌
  if (error instanceof ApiError) {
    const detail = error.serverMessage?.trim();
    return detail
      ? `${failed} ${detail}`
      : `${failed} 잠시 후 [수정 완료]를 다시 눌러 주세요.`;
  }

  // 형식·크기 확인처럼 화면에서 직접 만든 안내 문구는 그대로 사용함
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return `${failed} 잠시 후 다시 시도해 주세요.`;
}

export default function PhotographerProfilePage() {
  // 현재 로그인한 사용자 정보와 인증 API 및 갱신 함수를 가져옴
  const { user, authStatus, fetchWithAuth, refreshUser } = useAuth();

  // 프로필 수정 완료 및 필수 항목 누락 안내에 사용함
  const { showToast } = useToast();

  // 수정 완료 후 다른 화면의 작가·상품 조회 데이터를 갱신 대상으로 표시함
  const queryClient = useQueryClient();

  // URL에서 조회할 작가 ID를 가져옴
  const { photographerId } = useParams<{ photographerId: string }>();

  // 현재 선택한 리뷰 페이지 번호를 관리함
  const [reviewPage, setReviewPage] = useState(1);

  // 작가 본인의 프로필 편집 모드 진입 여부를 관리함
  const [isEditingProfile, setIsEditingProfile] = useState(false);

  // 기본 정보 수정 모달의 열림 상태를 관리함
  const [isBasicInfoModalOpen, setIsBasicInfoModalOpen] = useState(false);

  // 포트폴리오 사진 올리기 · 관리 모달의 열림 상태를 관리함
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isManageModalOpen, setIsManageModalOpen] = useState(false);

  // 수정 취소 시 모두 버릴 수 있도록 변경 사항을 서버와 분리해 관리함
  const [editDraft, setEditDraft] = useState<ProfileEditDraft | null>(null);

  // 최종 저장 중에는 중복 저장과 취소 동작을 막음
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // 현재 편집 상태에 적용된 이미지 미리보기 URL을 가져옴
  const draftImagePreviewUrl = editDraft?.profileImagePreviewUrl;

  // 미리보기 URL이 변경되거나 더 이상 필요하지 않을 때 해제함
  useEffect(() => {
    if (!draftImagePreviewUrl) {
      return;
    }

    return () => {
      URL.revokeObjectURL(draftImagePreviewUrl);
    };
  }, [draftImagePreviewUrl]);

  // 저장하지 않은 변경 사항이 있으면 새로고침·탭 닫기·사이트 안 링크 이동 전에 확인함
  // 저장 중에도 유지해 일부만 저장된 채로 떠나지 않도록 함
  const hasUnsavedChanges = editDraft !== null && hasDraftChanges(editDraft);
  useBeforeUnloadWarning(hasUnsavedChanges);
  const { isLeaveConfirmOpen, confirmLeave, cancelLeave } =
    useLinkLeaveConfirm(hasUnsavedChanges);

  // 기존 API 훅은 최종 수정 완료 시에만 사용함
  const updateProfileMutation = useUpdatePhotographerProfile();
  const { saveMutation, deleteMutation } = useManagePhotographerProducts();

  // 리뷰 답글 작성·수정·삭제 Mutation을 가져옴
  const {
    createMutation: createReplyMutation,
    updateMutation: updateReplyMutation,
    deleteMutation: deleteReplyMutation,
  } = useManagePhotographerReviewReplies();

  // 실제 작가 프로필 정보를 조회함
  const {
    data: photographer,
    isPending,
    isError,
    error: profileError,
    isRefetching: isRefetchingPhotographer,
    refetch: refetchPhotographer,
  } = usePhotographerProfile(photographerId);

  // 사진작가 본인이 편집 중이면 접근 경로와 관계없이 준비 상태를 조회함
  const readinessQuery = usePhotographerReadiness(
    isEditingProfile && photographer?.isSelf === true,
  );

  // 공개 가능한 프로필 또는 작가 본인인지 확인함
  const canFetchContent =
    photographer?.isReady === true || photographer?.isSelf === true;

  // 조회가 허용된 경우 API 응답의 실제 작가 ID를 사용함
  const contentPhotographerId = canFetchContent ? photographer?.id : undefined;

  // 준비 완료된 프로필의 조회 화면에서만 AI 리뷰 요약을 표시함
  const shouldShowReviewSummary =
    photographer?.isReady === true &&
    !(isEditingProfile && photographer?.isSelf === true);

  // AI 리뷰 요약을 표시하는 경우에만 실제 API를 조회함
  const reviewSummaryQuery = usePhotographerReviewSummary(
    shouldShowReviewSummary ? photographer?.id : undefined,
  );

  // 실제 작가 ID로 포트폴리오를 조회함
  const photosQuery = usePhotographerPhotos(contentPhotographerId);

  // 조회한 사진 페이지들을 하나의 목록으로 합침
  const portfolioPhotos =
    photosQuery.data?.pages.flatMap((page) => page.items) ?? [];

  // 첫 번째 응답에서 전체 사진 수를 가져옴
  const portfolioTotalCount = photosQuery.data?.pages[0]?.totalCount ?? 0;

  // 실제 작가 ID로 촬영 상품을 조회함
  const productsQuery = usePhotographerProducts(contentPhotographerId);
  const serverProducts = productsQuery.data?.items ?? [];

  // 편집 중에는 임시 데이터를, 편집 종료 후에는 서버 데이터를 사용함
  const products = editDraft?.products ?? serverProducts;

  // 편집 중에는 임시 기본 정보와 이미지 미리보기를 화면에 표시함
  const displayedPhotographer: PhotographerProfile | undefined =
    photographer && editDraft
      ? {
          ...photographer,
          ...editDraft.basicInfo,

          // 임시 이미지가 있으면 우선 표시하고 없으면 서버 이미지를 표시함
          profileImageUrl:
            editDraft.profileImagePreviewUrl ?? photographer.profileImageUrl,
        }
      : photographer;

  // 실제 작가 ID로 리뷰 목록을 조회함
  const reviewsQuery = usePhotographerReviews(
    contentPhotographerId,
    reviewPage,
  );

  // 실제 리뷰 API 응답을 기존 UI 데이터 형태로 변환함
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

  // 실제 리뷰 전체 개수를 사용함
  const reviewCount =
    reviewsQuery.data?.totalCount ?? photographer?.reviewCount ?? 0;

  // 편집 중에는 서버 데이터와 임시 변경 사항으로 필수 항목 현황을 표시
  const localChecks = {
    // 기존 서버 이미지 또는 새로 선택한 이미지가 있는지 확인
    profileImage: Boolean(
      photographer?.profileImageUrl?.trim() || editDraft?.profileImageFile,
    ),
    regions: (displayedPhotographer?.regions?.length ?? 0) > 0,
    categories: (displayedPhotographer?.categories?.length ?? 0) > 0,
    career:
      displayedPhotographer?.career !== null &&
      displayedPhotographer?.career !== undefined,
    introduction: Boolean(displayedPhotographer?.introduction?.trim()),
  };

  const missingReadinessLabels = REQUIRED_PROFILE_CHECKS.filter(
    ({ key }) => !localChecks[key],
  ).map(({ label }) => label);

  const isProfileReady = REQUIRED_PROFILE_CHECKS.every(
    ({ key }) => localChecks[key],
  );

  // 서버 데이터를 가져온 뒤에만 변경 전 값을 정확히 보관할 수 있음
  const handleStartProfileEdit = () => {
    if (!photographer?.isSelf || isSavingEdit) return;

    if (!productsQuery.data) {
      showToast('촬영 상품 목록을 확인한 뒤 다시 시도해 주세요.', 'error');
      return;
    }

    setEditDraft(createEditDraft(photographer, productsQuery.data.items));
    setIsEditingProfile(true);
  };

  // 기본 정보 모달에서 적용한 값과 이미지를 임시 상태에만 반영함
  const handleApplyBasicInfo = (
    input: UpdatePhotographerProfileInput,
    imageFile?: File,
  ) => {
    // 편집 상태가 없거나 서버 저장 중이면 임시 변경을 막음
    if (!editDraft || isSavingEdit) {
      return;
    }

    // 새 이미지를 선택한 경우에만 미리보기 URL을 생성함
    const previewUrl = imageFile ? URL.createObjectURL(imageFile) : null;

    setEditDraft((previous) =>
      previous
        ? {
            ...previous,

            // 기존 기본 정보 변경 사항을 유지하며 새 입력값을 반영함
            basicInfo: { ...previous.basicInfo, ...input },

            // 새 이미지가 전달된 경우에만 이미지 변경 사항을 반영함
            ...(imageFile && previewUrl
              ? {
                  profileImageFile: imageFile,
                  profileImagePreviewUrl: previewUrl,
                }
              : {}),
          }
        : previous,
    );
  };

  const handleApplyProduct = (
    productId: string | null,
    input: CreatePhotographerProductInput,
  ) => {
    // 서버 저장 중에는 상품 등록 및 수정 내용을 임시 상태에 반영하지 않음
    if (!editDraft || isSavingEdit) return;

    if (productId === null && (editDraft?.products.length ?? 0) >= 3) {
      showToast('촬영 상품은 최대 3개까지 등록할 수 있어요.', 'error');
      return;
    }

    setEditDraft((previous) => {
      if (!previous) return previous;

      if (productId === null) {
        // 서버 ID와 구별되는 임시 ID를 사용함
        return {
          ...previous,
          products: [
            ...previous.products,
            { productId: `draft-${crypto.randomUUID()}`, ...input },
          ],
        };
      }

      return {
        ...previous,
        products: previous.products.map((product) =>
          product.productId === productId ? { ...product, ...input } : product,
        ),
      };
    });
  };

  // 삭제 버튼도 최종 저장 전에는 API를 호출하지 않음
  const handleDeleteProduct = (productId: string) => {
    // 서버 저장 중에는 상품 삭제를 임시 상태에 반영하지 않음
    if (!editDraft || isSavingEdit) return;

    setEditDraft((previous) =>
      previous
        ? {
            ...previous,
            products: previous.products.filter(
              (product) => product.productId !== productId,
            ),
          }
        : previous,
    );
  };

  // 수정 취소 시 서버 요청 없이 모든 임시 변경 사항을 버림
  const handleCancelProfileEdit = () => {
    if (isSavingEdit) return;
    setIsBasicInfoModalOpen(false);
    setEditDraft(null);
    setIsEditingProfile(false);
    showToast('저장하지 않은 변경 사항을 취소했어요.');
  };

  // 서버 저장을 마친 뒤 준비 상태·프로필·상품 목록을 한 번씩만 다시 조회함
  // 변경 요청이 있었던 조회 데이터만 다음에 볼 때 다시 조회하도록 표시함
  const refreshAfterSave = async (
    serverChangeRequested: boolean,
    productChangeRequested: boolean,
  ) => {
    await Promise.all([
      serverChangeRequested
        ? queryClient.invalidateQueries({
            queryKey: queryKeys.photographers.all,
            refetchType: 'none',
          })
        : undefined,
      productChangeRequested
        ? queryClient.invalidateQueries({
            queryKey: queryKeys.products.all,
            refetchType: 'none',
          })
        : undefined,
    ]);

    return Promise.all([
      readinessQuery.refetch(),
      refetchPhotographer(),
      productChangeRequested ? productsQuery.refetch() : undefined,
    ]);
  };

  // 수정 완료 시에만 기존 프로필 및 상품 API를 순서대로 호출함
  const handleCompleteProfileEdit = async () => {
    if (!editDraft || isSavingEdit) return;

    // 기존 필수 항목 5개 정책은 최종 저장 전에 유지함
    if (!isProfileReady) {
      showToast(
        `프로필 기본 정보를 설정해 주세요: ${missingReadinessLabels.join(', ')}`,
        'error',
      );
      return;
    }

    // 원본과 변경 목록을 비교하여 필요한 API 요청만 생성함
    const originalById = new Map(
      editDraft.originalProducts.map((product) => [product.productId, product]),
    );
    const currentById = new Map(
      editDraft.products.map((product) => [product.productId, product]),
    );

    const deletedProducts = editDraft.originalProducts.filter(
      (product) => !currentById.has(product.productId),
    );
    const updatedProducts = editDraft.products.filter((product) => {
      const original = originalById.get(product.productId);
      return original !== undefined && !sameProduct(original, product);
    });
    const newProducts = editDraft.products.filter(
      (product) => !originalById.has(product.productId),
    );

    const isBasicInfoChanged = !sameBasicInfo(
      editDraft.originalBasicInfo,
      editDraft.basicInfo,
    );

    setIsSavingEdit(true);
    let requestedServerChange = false;
    let requestedProductChange = false;

    // 오류 안내에 쓸 현재 저장 단계
    let stage: SaveStage = '프로필을';

    try {
      // 활동명 중복 오류 발생 시 이미지와 상품이 먼저 저장되지 않도록
      // 기본 정보 변경 사항을 가장 먼저 서버에 저장함
      if (isBasicInfoChanged) {
        stage = '기본 정보를';
        requestedServerChange = true;

        try {
          await updateProfileMutation.mutateAsync({
            nickname: editDraft.basicInfo.nickname,
            ...(editDraft.basicInfo.career !== null
              ? { career: editDraft.basicInfo.career }
              : {}),
            introduction: editDraft.basicInfo.introduction,
            regions: editDraft.basicInfo.regions,
            categories: editDraft.basicInfo.categories,
          });
        } catch (error) {
          // 활동명이 중복되면 임시 변경 사항과 편집 모드를 유지함
          if (
            error instanceof ApiError &&
            error.status === 409 &&
            error.code === 'NICKNAME_ALREADY_EXISTS'
          ) {
            showToast('이미 사용 중인 활동명이에요.', 'error');
            return;
          }

          // 활동명 중복 이외의 오류는 기존 최종 저장 오류 처리로 전달함
          throw error;
        }
      }

      // 기본 정보 저장 이후 변경된 프로필 이미지를 저장함
      if (editDraft.profileImageFile) {
        stage = '프로필 이미지를';
        await savePhotographerProfileImage(
          editDraft.profileImageFile,
          fetchWithAuth,
        );

        // 이미지 서버 저장 성공을 기록함
        requestedServerChange = true;

        // Header에도 변경된 프로필 이미지가 반영되도록 사용자 정보를 갱신함
        await refreshUser();
      }

      // 최대 3개 제한을 유지하기 위해 삭제를 신규 등록보다 먼저 처리함
      stage = '촬영 상품을';
      requestedProductChange =
        deletedProducts.length + updatedProducts.length + newProducts.length >
        0;
      requestedServerChange ||= requestedProductChange;

      for (const product of deletedProducts) {
        await deleteMutation.mutateAsync(product.productId);
      }

      for (const product of updatedProducts) {
        await saveMutation.mutateAsync({
          productId: product.productId,
          input: toProductInput(product),
        });
      }

      for (const product of newProducts) {
        await saveMutation.mutateAsync({ input: toProductInput(product) });
      }

      // 저장 요청마다 다시 조회하지 않고, 모든 저장을 마친 뒤 한 번만 최신 상태를 조회함
      const [readinessResult] = await refreshAfterSave(
        requestedServerChange,
        requestedProductChange,
      );

      if (readinessResult.isError || !readinessResult.data) {
        // 이미 저장한 변경 사항을 다시 취소할 수는 없으므로 편집을 종료함
        setIsEditingProfile(false);
        setEditDraft(null);
        showToast(
          '변경 사항은 저장했지만 준비 상태를 확인하지 못했어요.',
          'error',
        );
        return;
      }

      if (!readinessResult.data.isReady) {
        // 백엔드 정책과 실제 저장 상태가 다른 경우 오해가 없도록 안내함
        setIsEditingProfile(false);
        setEditDraft(null);
        showToast(
          '변경 사항은 저장했지만 프로필 준비가 완료되지 않았어요.',
          'error',
        );
        return;
      }

      // 서버 저장과 준비 상태 확인이 완료되면 편집 모드를 종료함
      setIsEditingProfile(false);
      setEditDraft(null);
      showToast('프로필 수정을 완료했어요.');
    } catch (error) {
      console.error('프로필 최종 저장 실패:', error);

      if (requestedServerChange) {
        // 여러 개별 API 요청은 트랜잭션이 아니므로 일부 저장됐을 수 있음
        // 실제 서버 데이터를 재조회한 뒤 편집을 종료하여 잘못된 취소를 막음
        await refreshAfterSave(true, requestedProductChange).catch(
          () => undefined,
        );
        setIsEditingProfile(false);
        setEditDraft(null);
        showToast(
          '일부 변경 사항이 저장됐을 수 있어요. 화면을 확인해 주세요.',
          'error',
        );
      } else {
        // 서버 변경이 확인되지 않은 경우 실패한 단계와 할 일을 안내하고 편집 상태를 유지함
        showToast(toSaveErrorMessage(error, stage), 'error');
      }
    } finally {
      setIsSavingEdit(false);
    }
  };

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
        <section className={styles.editPanel} aria-label="프로필 편집">
          <div className={styles.editHeader}>
            <div className={styles.editTitleArea}>
              {/* 프로필 수정 제목과 기본 정보 완료 상태를 표시함 */}
              <div className={styles.editTitleRow}>
                <h2 className={styles.editTitle}>프로필 수정 중</h2>
                {/* 기본 정보 완료 여부에 따라 상태 배지 문구를 표시함 */}
                <span
                  className={styles.readinessBadge}
                  data-ready={isProfileReady}
                >
                  {isProfileReady ? '기본 정보 ✓' : '기본 정보 미등록'}
                </span>
              </div>

              {/* 서버의 필수 항목 완료 상태에 따라 안내 문구를 표시함 */}
              <p className={styles.editDescription}>
                {isProfileReady
                  ? '필수 항목을 모두 채웠어요.'
                  : `미완료 항목: ${missingReadinessLabels.join(', ')}. 기본 정보를 설정해 주세요.`}
                {' 변경 사항은 수정 완료를 누르기 전까지 저장되지 않아요.'}
              </p>
            </div>

            {/* 프로필 수정 취소 및 완료 버튼을 표시함 */}
            <div className={styles.editAction}>
              <div className={styles.editButtonGroup}>
                {/* 서버에 저장하지 않은 기본 정보·상품 변경 사항을 버림 */}
                <Button
                  variant="outline"
                  size="md"
                  onClick={handleCancelProfileEdit}
                  disabled={isSavingEdit}
                >
                  수정 취소
                </Button>

                {/* 기본 정보 5개 확인 후 임시 변경 사항을 서버에 저장함 */}
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => void handleCompleteProfileEdit()}
                  disabled={isSavingEdit}
                >
                  {isSavingEdit ? '저장 중...' : '수정 완료'}
                </Button>
              </div>
            </div>
          </div>
        </section>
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
