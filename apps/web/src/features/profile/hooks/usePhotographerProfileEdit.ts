'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useAuth } from '@/features/auth/context/AuthContext';
import { useToast } from '@/components/ui/ToastProvider';
import { useBeforeUnloadWarning } from '@/hooks/useBeforeUnloadWarning';
import { useLinkLeaveConfirm } from '@/hooks/useLinkLeaveConfirm';
import { queryKeys } from '@/lib/queryKeys';
import { ApiError } from '@/lib/api';

import { savePhotographerProfileImage } from '../api';
import type {
  PhotographerProfile,
  PhotographerProductsResponse,
  UpdatePhotographerProfileInput,
  CreatePhotographerProductInput,
} from '../types';

import {
  createEditDraft,
  hasDraftChanges,
  sameBasicInfo,
  sameProduct,
  toProductInput,
  type ProfileEditDraft,
} from '../profileEditDraft';

import { useUpdatePhotographerProfile } from './useUpdatePhotographerProfile';
import { useManagePhotographerProducts } from './useManagePhotographerProducts';
import { usePhotographerReadiness } from './usePhotographerReadiness';

// 프로필 준비 완료에 필요한 기존 필수 항목 5개
const REQUIRED_PROFILE_CHECKS = [
  { key: 'profileImage', label: '프로필 이미지' },
  { key: 'regions', label: '활동 지역' },
  { key: 'categories', label: '촬영 카테고리' },
  { key: 'career', label: '경력' },
  { key: 'introduction', label: '작가 소개' },
] as const;

// 저장 실패 안내에 사용할 현재 작업 단계
type SaveStage = '기본 정보를' | '프로필 이미지를' | '촬영 상품을' | '프로필을';

// 기존 저장 오류 안내 문구 유지
function toSaveErrorMessage(error: unknown, stage: SaveStage): string {
  const failed = `${stage} 저장하지 못했어요.`;

  if (error instanceof TypeError) {
    return `${failed} 네트워크 연결을 확인하고 [수정 완료]를 다시 눌러 주세요.`;
  }

  if (error instanceof ApiError) {
    const detail = error.serverMessage?.trim();

    return detail
      ? `${failed} ${detail}`
      : `${failed} 잠시 후 [수정 완료]를 다시 눌러 주세요.`;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return `${failed} 잠시 후 다시 시도해 주세요.`;
}

// 기존 페이지에서 조회한 데이터를 전달받음
// 조회 Hook을 중복 실행하지 않기 위한 구조
type UsePhotographerProfileEditOptions = {
  photographer: PhotographerProfile | undefined;
  productsData: PhotographerProductsResponse | undefined;
  refetchPhotographer: () => Promise<unknown>;
  refetchProducts: () => Promise<unknown>;
};

// 프로필 편집 상태와 최종 저장 흐름을 관리함
export function usePhotographerProfileEdit({
  photographer,
  productsData,
  refetchPhotographer,
  refetchProducts,
}: UsePhotographerProfileEditOptions) {
  const { fetchWithAuth, refreshUser } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  // 프로필 편집과 기본 정보 모달 상태
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isBasicInfoModalOpen, setIsBasicInfoModalOpen] = useState(false);

  // 서버 데이터와 분리된 편집 초안
  const [editDraft, setEditDraft] = useState<ProfileEditDraft | null>(null);

  // 최종 저장 중 중복 동작을 제한함
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // 기존 개별 수정 API Hooks를 재사용함
  const updateProfileMutation = useUpdatePhotographerProfile();
  const { saveMutation, deleteMutation } = useManagePhotographerProducts();

  // 본인이 프로필을 편집할 때만 서버 준비 상태를 조회함
  const readinessQuery = usePhotographerReadiness(
    isEditingProfile && photographer?.isSelf === true,
  );

  // 편집 초안의 이미지 미리보기 URL을 관리함
  const draftImagePreviewUrl = editDraft?.profileImagePreviewUrl;

  useEffect(() => {
    if (!draftImagePreviewUrl) {
      return;
    }

    return () => {
      URL.revokeObjectURL(draftImagePreviewUrl);
    };
  }, [draftImagePreviewUrl]);

  // 저장하지 않은 변경 사항에 대한 이동 경고
  const hasUnsavedChanges = editDraft !== null && hasDraftChanges(editDraft);

  useBeforeUnloadWarning(hasUnsavedChanges);

  const { isLeaveConfirmOpen, confirmLeave, cancelLeave } =
    useLinkLeaveConfirm(hasUnsavedChanges);

  // 편집 중에는 초안 상품 목록을 사용함
  const serverProducts = productsData?.items ?? [];
  const products = editDraft?.products ?? serverProducts;

  // 편집 중에는 초안 기본 정보 및 이미지를 표시함
  const displayedPhotographer: PhotographerProfile | undefined =
    photographer && editDraft
      ? {
          ...photographer,
          ...editDraft.basicInfo,
          profileImageUrl:
            editDraft.profileImagePreviewUrl ?? photographer.profileImageUrl,
        }
      : photographer;

  // 기존 필수 항목 검증 정책 유지
  const localChecks = {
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

  // 서버 데이터를 확보한 뒤 편집 시작
  const handleStartProfileEdit = () => {
    if (!photographer?.isSelf || isSavingEdit) return;

    if (!productsData) {
      showToast('촬영 상품 목록을 확인한 뒤 다시 시도해 주세요.', 'error');
      return;
    }

    setEditDraft(createEditDraft(photographer, productsData.items));
    setIsEditingProfile(true);
  };

  // 기본 정보 모달에서 적용한 값을 초안에 반영
  const handleApplyBasicInfo = (
    input: UpdatePhotographerProfileInput,
    imageFile?: File,
  ) => {
    if (!editDraft || isSavingEdit) {
      return;
    }

    const previewUrl = imageFile ? URL.createObjectURL(imageFile) : null;

    setEditDraft((previous) =>
      previous
        ? {
            ...previous,
            basicInfo: {
              ...previous.basicInfo,
              ...input,
            },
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

  // 촬영 상품 등록 및 수정 내용을 초안에 반영
  const handleApplyProduct = (
    productId: string | null,
    input: CreatePhotographerProductInput,
  ) => {
    if (!editDraft || isSavingEdit) return;

    if (productId === null && editDraft.products.length >= 3) {
      showToast('촬영 상품은 최대 3개까지 등록할 수 있어요.', 'error');
      return;
    }

    setEditDraft((previous) => {
      if (!previous) return previous;

      if (productId === null) {
        return {
          ...previous,
          products: [
            ...previous.products,
            {
              productId: `draft-${crypto.randomUUID()}`,
              ...input,
            },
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

  // 상품 삭제 역시 최종 저장 전에는 초안에서만 처리
  const handleDeleteProduct = (productId: string) => {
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

  // 저장하지 않은 변경 사항 취소
  const handleCancelProfileEdit = () => {
    if (isSavingEdit) return;

    setIsBasicInfoModalOpen(false);
    setEditDraft(null);
    setIsEditingProfile(false);

    showToast('저장하지 않은 변경 사항을 취소했어요.');
  };

  // 저장 완료 후 관련 Query 데이터를 한 번 갱신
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
      productChangeRequested ? refetchProducts() : undefined,
    ]);
  };

  // 기본 정보 → 이미지 → 상품 순서로 최종 저장
  const handleCompleteProfileEdit = async () => {
    if (!editDraft || isSavingEdit) return;

    if (!isProfileReady) {
      showToast(
        `프로필 기본 정보를 설정해 주세요: ${missingReadinessLabels.join(', ')}`,
        'error',
      );
      return;
    }

    // 원본 상품과 편집 상품의 차이를 계산함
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
    let stage: SaveStage = '프로필을';

    try {
      // 1. 기본 정보 저장
      // 활동명 중복 오류를 이미지·상품 저장 전에 확인함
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
          if (
            error instanceof ApiError &&
            error.status === 409 &&
            error.code === 'NICKNAME_ALREADY_EXISTS'
          ) {
            showToast('이미 사용 중인 활동명이에요.', 'error');
            return;
          }

          throw error;
        }
      }

      // 2. 프로필 이미지 저장
      if (editDraft.profileImageFile) {
        stage = '프로필 이미지를';

        await savePhotographerProfileImage(
          editDraft.profileImageFile,
          fetchWithAuth,
        );

        requestedServerChange = true;

        // Header의 사용자 이미지도 갱신함
        await refreshUser();
      }

      // 3. 촬영 상품 저장
      // 최대 3개 제한을 고려하여 삭제를 먼저 실행함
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
        await saveMutation.mutateAsync({
          input: toProductInput(product),
        });
      }

      // 4. 서버 데이터 및 준비 상태 재확인
      const [readinessResult] = await refreshAfterSave(
        requestedServerChange,
        requestedProductChange,
      );

      if (readinessResult.isError || !readinessResult.data) {
        setIsEditingProfile(false);
        setEditDraft(null);

        showToast(
          '변경 사항은 저장했지만 준비 상태를 확인하지 못했어요.',
          'error',
        );
        return;
      }

      if (!readinessResult.data.isReady) {
        setIsEditingProfile(false);
        setEditDraft(null);

        showToast(
          '변경 사항은 저장했지만 프로필 준비가 완료되지 않았어요.',
          'error',
        );
        return;
      }

      setIsEditingProfile(false);
      setEditDraft(null);
      showToast('프로필 수정을 완료했어요.');
    } catch (error) {
      console.error('프로필 최종 저장 실패:', error);

      if (requestedServerChange) {
        // 여러 API는 하나의 트랜잭션이 아니므로
        // 일부 저장됐을 가능성을 고려함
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
        // 서버 변경이 확인되지 않은 경우 편집 초안 유지
        showToast(toSaveErrorMessage(error, stage), 'error');
      }
    } finally {
      setIsSavingEdit(false);
    }
  };

  return {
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
  };
}
