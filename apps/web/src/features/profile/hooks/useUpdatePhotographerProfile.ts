'use client';

import { useMutation } from '@tanstack/react-query';

import { useAuth } from '@/features/auth/context/AuthContext';

import { updatePhotographerProfile } from '../api';
import type { UpdatePhotographerProfileInput } from '../types';

// 사진작가 본인의 기본 정보 수정을 처리함
export function useUpdatePhotographerProfile() {
  const { user, fetchWithAuth, refreshUser } = useAuth();

  return useMutation({
    mutationFn: (input: UpdatePhotographerProfileInput) => {
      // 사진작가 계정만 프로필을 수정할 수 있도록 확인함
      if (user?.accountType !== 'PHOTOGRAPHER') {
        throw new Error('사진작가만 프로필을 수정할 수 있어요.');
      }

      // 사진작가 본인의 기본 정보 수정 API를 호출함
      return updatePhotographerProfile(input, fetchWithAuth);
    },

    // 수정 성공 시 로그인 사용자 정보를 갱신함
    // 프로필·준비 상태 조회 데이터는 호출하는 쪽에서 저장을 모두 마친 뒤 한 번만 갱신함
    onSuccess: async () => {
      // 헤더에 표시되는 사용자 정보를 최신 상태로 갱신함
      try {
        await refreshUser();
      } catch (error) {
        // 프로필 저장 성공과 사용자 정보 재조회 실패를 구분함
        console.error('프로필 수정 후 사용자 정보 갱신 실패:', error);
      }
    },
  });
}
