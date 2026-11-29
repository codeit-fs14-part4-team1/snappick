'use client';

import { useMutation } from '@tanstack/react-query';

import { useAuth } from '@/features/auth/context/AuthContext';

import {
  createPhotographerProduct,
  updatePhotographerProduct,
  deletePhotographerProduct,
} from '../api';

import type { CreatePhotographerProductInput } from '../types';

// 상품 등록 또는 수정에 필요한 데이터 타입 정의
type SaveProductParams = {
  productId?: string;
  input: CreatePhotographerProductInput;
};

// 사진작가 본인의 촬영 상품 등록·수정·삭제를 처리함
// 프로필 수정 완료 시 여러 상품을 연달아 저장하므로, 요청마다 목록·준비 상태를 다시 조회하지 않도록
// 조회 데이터 갱신은 호출하는 쪽에서 저장을 모두 마친 뒤 한 번만 처리함
export function useManagePhotographerProducts() {
  const { user, fetchWithAuth } = useAuth();

  // 상품 등록과 수정을 처리함
  const saveMutation = useMutation({
    mutationFn: ({ productId, input }: SaveProductParams) => {
      if (user?.accountType !== 'PHOTOGRAPHER') {
        throw new Error('사진작가만 촬영 상품을 관리할 수 있어요.');
      }

      return productId
        ? updatePhotographerProduct(productId, input, fetchWithAuth)
        : createPhotographerProduct(input, fetchWithAuth);
    },
  });

  // 상품 삭제를 처리함
  const deleteMutation = useMutation({
    mutationFn: (productId: string) => {
      if (user?.accountType !== 'PHOTOGRAPHER') {
        throw new Error('사진작가만 촬영 상품을 삭제할 수 있어요.');
      }

      return deletePhotographerProduct(productId, fetchWithAuth);
    },
  });

  return {
    saveMutation,
    deleteMutation,
  };
}
