'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Category, Region } from '@snappick/shared';

import Button from '@/components/ui/Button';
import Chip from '@/components/ui/Chip';
import Modal from '@/components/ui/Modal';
import { useToast } from '@/components/ui/ToastProvider';

import { CategoryLabel, RegionLabel } from '@/constants/enum-labels';
import { useAuth } from '@/features/auth/context/AuthContext';
import { checkNicknameAvailability } from '@/features/profile/api';
import { usePopover } from '@/hooks/usePopover';
import type {
  PhotographerProfile,
  UpdatePhotographerProfileInput,
} from '@/features/profile/types';

import styles from './PhotographerBasicInfoModal.module.css';

// 서버에서 허용하는 프로필 이미지 최대 크기를 5MB로 정의함
const PROFILE_IMAGE_MAX_FILE_SIZE = 5 * 1024 * 1024;

// 경력은 숫자만 허용함 (number 입력창이 받는 지수 e, 부호, 소수점 제외)
const CAREER_PATTERN = /^\d+$/;
const CAREER_BLOCKED_KEYS = ['e', 'E', '+', '-', '.'];
const CAREER_INTEGER_MESSAGE = '경력은 0~80 사이의 정수로 입력해 주세요.';

// 활동명 중복 확인 상태 (checkedNickname: 마지막으로 확인한 활동명)
type NicknameCheck =
  | { status: 'idle' }
  | { status: 'checking'; checkedNickname: string }
  | { status: 'available' | 'taken'; checkedNickname: string }
  | { status: 'error'; checkedNickname: string };

// 기본 정보 수정 모달에서 사용할 Props 정의
type PhotographerBasicInfoModalProps = {
  open: boolean;
  onClose: () => void;
  photographer: PhotographerProfile;

  // 프로필 변경 사항을 서버에 저장 중인지 확인함
  isSavingEdit?: boolean;

  // 기본 정보와 선택한 이미지를 서버에 저장하지 않고 임시 상태에 반영함
  onApply: (input: UpdatePhotographerProfileInput, imageFile?: File) => void;
};

export default function PhotographerBasicInfoModal({
  open,
  onClose,
  photographer,
  onApply,
  isSavingEdit = false,
}: PhotographerBasicInfoModalProps) {
  // 입력 폼과 각 입력 요소의 고유 ID를 생성함
  const formId = useId();
  const { fetchWithAuth } = useAuth();
  const [nickname, setNickname] = useState(photographer.nickname);
  const [nicknameTooShort, setNicknameTooShort] = useState(false);

  // 활동명을 바꾸면 중복 확인을 마쳐야 적용할 수 있음
  const [nicknameCheck, setNicknameCheck] = useState<NicknameCheck>({
    status: 'idle',
  });

  // 경력 미입력 상태와 0년을 구분하여 관리함
  const [careerInput, setCareerInput] = useState(
    photographer.career?.toString() ?? '',
  );

  const [careerError, setCareerError] = useState('');
  const [introduction, setIntroduction] = useState(
    photographer.introduction ?? '',
  );

  // 입력값 초기화를 위해 폼 요소를 참조함
  const formRef = useRef<HTMLFormElement>(null);

  // 프로필 이미지 파일 선택창을 열기 위해 input 요소를 참조함
  const imageInputRef = useRef<HTMLInputElement>(null);

  // 이미지 미리보기에 사용하는 임시 URL을 관리함
  const imagePreviewUrlRef = useRef<string | null>(null);

  // 선택한 프로필 이미지 파일과 미리보기 URL을 관리함
  const [selectedImage, setSelectedImage] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);

  // 입력값 오류와 저장 결과를 안내하는 Toast를 사용함
  const { showToast } = useToast();

  // 현재 등록된 촬영 카테고리를 초기 선택값으로 설정함
  const [selectedCategories, setSelectedCategories] = useState(() => [
    ...photographer.categories,
  ]);

  // 현재 등록된 활동 지역을 초기 선택값으로 설정함
  const [selectedRegions, setSelectedRegions] = useState(() => [
    ...photographer.regions,
  ]);

  // 활동 지역 추가 목록의 열림 상태를 관리함
  const [isRegionPickerOpen, setIsRegionPickerOpen] = useState(false);

  // 팝오버 내부에서 선택한 활동 지역을 임시로 관리함
  const [draftRegions, setDraftRegions] = useState(() => [
    ...photographer.regions,
  ]);

  // 컴포넌트가 제거될 때 이미지 미리보기 URL을 해제함
  useEffect(() => {
    return () => {
      if (imagePreviewUrlRef.current) {
        URL.revokeObjectURL(imagePreviewUrlRef.current);
      }
    };
  }, []);

  // 선택한 프로필 이미지와 미리보기 상태를 초기화함
  const resetSelectedImage = () => {
    if (imagePreviewUrlRef.current) {
      URL.revokeObjectURL(imagePreviewUrlRef.current);
      imagePreviewUrlRef.current = null;
    }

    setSelectedImage(null);

    if (imageInputRef.current) {
      imageInputRef.current.value = '';
    }
  };

  // 이미지 파일의 형식을 확인하고 미리보기를 생성함
  const handleSelectImage = (file: File | undefined) => {
    // 서버 저장 중에는 새로운 이미지 선택을 처리하지 않음
    if (isSavingEdit || !file) {
      return;
    }

    // JPG, PNG, WebP 형식의 이미지 파일만 허용함
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];

    if (!allowedTypes.includes(file.type)) {
      resetSelectedImage();

      showToast('JPG, PNG, WebP 이미지 파일만 선택할 수 있어요.', 'error');
      return;
    }

    // 빈 이미지 파일은 선택할 수 없도록 처리함
    if (file.size === 0) {
      resetSelectedImage();
      showToast('빈 이미지 파일은 선택할 수 없어요.', 'error');
      return;
    }

    // 서버의 업로드 제한과 동일하게 5MB 초과 파일을 차단함
    if (file.size > PROFILE_IMAGE_MAX_FILE_SIZE) {
      resetSelectedImage();
      showToast('프로필 이미지는 5MB 이하만 업로드할 수 있어요.', 'error');
      return;
    }

    // 이전에 생성한 이미지 미리보기 URL을 해제함
    if (imagePreviewUrlRef.current) {
      URL.revokeObjectURL(imagePreviewUrlRef.current);
    }

    // 선택한 이미지의 미리보기 URL을 생성함
    const previewUrl = URL.createObjectURL(file);

    imagePreviewUrlRef.current = previewUrl;

    setSelectedImage({
      file,
      previewUrl,
    });
  };

  // 활동 지역 선택 창도 피드 지역 필터처럼 바깥 클릭·ESC·Tab 이탈 시 닫음
  // (닫으면 고르던 지역은 반영하지 않고, 다시 열 때 현재 선택값으로 초기화됨)
  const regionPickerContainerRef = useRef<HTMLDivElement>(null);
  const regionPickerPanelRef = useRef<HTMLDivElement>(null);
  const regionPickerTriggerRef = useRef<HTMLButtonElement>(null);

  const { closeAndRestoreFocus: closeRegionPicker } = usePopover({
    isOpen: isRegionPickerOpen,
    onClose: () => setIsRegionPickerOpen(false),
    containerRef: regionPickerContainerRef,
    panelRef: regionPickerPanelRef,
    triggerRef: regionPickerTriggerRef,
  });

  // 선택 창이 + 지역 추가 버튼을 덮도록, 버튼 아래쪽 끝과 왼쪽 끝에 맞춰 띄움
  // (버튼 위에 띄울 때보다 버튼 높이만큼 위쪽 공간을 덜 씀)
  // 버튼 위치는 선택된 지역 칩 개수에 따라 달라지므로 열릴 때마다 계산하고,
  // 오른쪽으로 넘치면 영역 안으로 당겨 붙임
  useLayoutEffect(() => {
    if (!isRegionPickerOpen) return;

    const anchor = regionPickerContainerRef.current;
    const trigger = regionPickerTriggerRef.current;
    const panel = regionPickerPanelRef.current;
    if (!anchor || !trigger || !panel) return;

    const updatePosition = () => {
      const maxLeft = anchor.clientWidth - panel.offsetWidth;
      const left = Math.max(0, Math.min(trigger.offsetLeft, maxLeft));
      const bottom =
        anchor.clientHeight - (trigger.offsetTop + trigger.offsetHeight);

      panel.style.left = `${left}px`;
      panel.style.bottom = `${bottom}px`;
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);

    return () => window.removeEventListener('resize', updatePosition);
  }, [isRegionPickerOpen, selectedRegions]);

  // 팝오버를 열 때 현재 선택된 지역을 임시 상태에 복사함
  const handleOpenRegionPicker = () => {
    if (isRegionPickerOpen) {
      setIsRegionPickerOpen(false);
      return;
    }

    setDraftRegions([...selectedRegions]);
    setIsRegionPickerOpen(true);
  };

  // 팝오버 내부에서 활동 지역을 선택하거나 해제함
  const handleToggleDraftRegion = (region: Region) => {
    setDraftRegions((prev) =>
      prev.includes(region)
        ? prev.filter((selectedRegion) => selectedRegion !== region)
        : [...prev, region],
    );
  };

  // 팝오버에서 선택한 활동 지역을 모두 해제함
  const handleResetDraftRegions = () => {
    setDraftRegions([]);
  };

  // 팝오버에서 선택한 활동 지역을 폼에 반영함
  const handleApplyRegions = () => {
    setSelectedRegions([...draftRegions]);
    closeRegionPicker();
  };

  // 모달을 닫을 때 저장하지 않은 입력값과 선택 상태를 초기화함
  const handleClose = () => {
    // 서버 저장 중에는 모달 닫기 요청을 처리하지 않음
    if (isSavingEdit) return;

    formRef.current?.reset();
    setNickname(photographer.nickname);
    setNicknameTooShort(false);
    setNicknameCheck({ status: 'idle' });
    setCareerInput(photographer.career?.toString() ?? '');
    setCareerError('');
    setIntroduction(photographer.introduction ?? '');

    // 선택한 프로필 이미지와 미리보기 상태를 초기화함
    resetSelectedImage();

    setSelectedRegions([...photographer.regions]);
    setDraftRegions([...photographer.regions]);
    setSelectedCategories([...photographer.categories]);
    setIsRegionPickerOpen(false);

    onClose();
  };

  // 모달을 닫으면 아직 적용하지 않은 입력 내용만 초기화함
  const handleRequestClose = () => {
    handleClose();
  };

  // 필수 항목의 유효성을 확인함
  const trimmedNickname = nickname.trim();
  const nicknameLength = trimmedNickname.length;
  const isNicknameLengthValid = nicknameLength >= 2 && nicknameLength <= 20;
  const introductionLength = introduction.trim().length;
  const parsedCareer = Number(careerInput);

  // 현재 활동명을 그대로 쓰면 중복 확인 없이 통과함
  const isNicknameUnchanged = trimmedNickname === photographer.nickname.trim();

  // 마지막으로 확인한 활동명과 지금 입력한 활동명이 같을 때만 확인 결과를 사용함
  const isCheckForCurrentNickname =
    nicknameCheck.status !== 'idle' &&
    nicknameCheck.checkedNickname === trimmedNickname;

  const isNicknameVerified =
    isNicknameUnchanged ||
    (isCheckForCurrentNickname && nicknameCheck.status === 'available');

  const isCheckingNickname =
    isCheckForCurrentNickname && nicknameCheck.status === 'checking';

  // 지금 입력한 활동명이 이미 사용 중으로 확인됨
  const isNicknameTaken =
    isCheckForCurrentNickname && nicknameCheck.status === 'taken';

  // 확인 결과는 버튼 문구로만 보여줌 (입력값이 바뀌면 다시 '중복 확인'으로 돌아감)
  const nicknameCheckLabel = isCheckingNickname
    ? '확인 중'
    : isNicknameVerified
      ? '확인 완료'
      : isNicknameTaken
        ? '사용 중'
        : isCheckForCurrentNickname && nicknameCheck.status === 'error'
          ? '다시 확인'
          : '중복 확인';

  // 입력한 활동명이 이미 사용 중인지 서버에 확인함
  const handleCheckNickname = async () => {
    if (isSavingEdit || isCheckingNickname || isNicknameUnchanged) {
      return;
    }

    // 공백만 넣는 등 길이 조건을 벗어나면 서버에 묻기 전에 안내함
    if (!isNicknameLengthValid) {
      showToast(
        '활동명은 앞뒤 공백을 제외하고 2~20자로 입력해 주세요.',
        'error',
      );
      return;
    }

    const target = trimmedNickname;
    setNicknameCheck({ status: 'checking', checkedNickname: target });

    try {
      const available = await checkNicknameAvailability(target, fetchWithAuth);

      // 확인하는 동안 활동명을 다시 바꿨다면 이전 결과는 반영하지 않음
      setNicknameCheck((current) =>
        current.status === 'checking' && current.checkedNickname === target
          ? {
              status: available ? 'available' : 'taken',
              checkedNickname: target,
            }
          : current,
      );
    } catch (error) {
      console.error('활동명 중복 확인 실패:', error);
      setNicknameCheck((current) =>
        current.status === 'checking' && current.checkedNickname === target
          ? { status: 'error', checkedNickname: target }
          : current,
      );
    }
  };

  const hasProfileImage = Boolean(
    selectedImage?.file || photographer.profileImageUrl?.trim(),
  );

  // 모든 필수 항목이 유효한 경우에만 기본 정보 적용을 허용함
  const canApply =
    !isSavingEdit &&
    hasProfileImage &&
    isNicknameLengthValid &&
    isNicknameVerified &&
    CAREER_PATTERN.test(careerInput.trim()) &&
    parsedCareer >= 0 &&
    parsedCareer <= 80 &&
    introductionLength > 0 &&
    introductionLength <= 1000 &&
    selectedRegions.length > 0 &&
    selectedCategories.length > 0;

  return (
    <Modal
      open={open}
      onClose={handleRequestClose}
      title="기본 정보 수정"
      className={styles.modalSurface}
      footer={
        <>
          {/* 모달의 취소는 적용하지 않은 입력값만 폐기함 */}
          <Button
            variant="outline"
            size="lg"
            onClick={handleRequestClose}
            disabled={isSavingEdit}
          >
            취소
          </Button>

          {/* 모든 필수 항목이 유효할 때만 입력값을 임시 적용함 */}
          <Button
            type="submit"
            form={formId}
            variant="primary"
            size="lg"
            disabled={!canApply}
          >
            저장하기
          </Button>
        </>
      }
    >
      {/* 사진작가 기본 정보 입력 폼 */}
      <form
        ref={formRef}
        id={formId}
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();

          // 서버 저장 중에는 기본 정보 변경 사항을 임시 적용하지 않음
          if (isSavingEdit) return;

          // 폼에 입력한 기본 정보 값을 가져옴
          const formData = new FormData(event.currentTarget);

          const nickname = String(formData.get('nickname') ?? '').trim();
          const career = String(formData.get('career') ?? '').trim();
          const introduction = String(
            formData.get('introduction') ?? '',
          ).trim();

          // 활동명이 2~20자인지 확인함
          // (버튼 비활성화를 개발자 도구로 우회해 제출한 경우를 막는 보조 검사)
          if (nickname.length < 2 || nickname.length > 20) {
            showToast(
              '활동명은 앞뒤 공백을 제외하고 2~20자로 입력해 주세요.',
              'error',
            );
            return;
          }

          // 활동명을 바꿨다면 중복 확인을 마쳐야 적용할 수 있음
          if (!isNicknameVerified) {
            showToast('활동명 중복 확인을 해 주세요.', 'error');
            return;
          }

          // 경력 미입력 상태와 1년 미만에 해당하는 0을 구분함
          if (career === '') {
            showToast(
              '경력을 입력해 주세요. 1년 미만인 경우 0을 입력해 주세요.',
              'error',
            );
            return;
          }

          const careerYears = Number(career);

          // 경력이 숫자로만 된 0~80 사이의 정수인지 확인함 (1e1 같은 지수 표기 차단)
          if (
            !CAREER_PATTERN.test(career) ||
            careerYears < 0 ||
            careerYears > 80
          ) {
            showToast(CAREER_INTEGER_MESSAGE, 'error');
            return;
          }

          // 상세 소개가 최대 1000자를 초과하지 않는지 확인함
          if (introduction.length > 1000) {
            showToast('상세 소개는 1000자 이하로 입력해 주세요.', 'error');
            return;
          }

          // 필수 항목이 누락되었거나 유효하지 않으면 적용하지 않음
          if (!canApply) {
            return;
          }

          // 최종 수정 완료를 누르기 전에는 PATCH 요청을 실행하지 않음
          onApply(
            {
              nickname,
              career: careerYears,
              introduction,
              regions: selectedRegions,
              categories: selectedCategories,
            },
            selectedImage?.file,
          );

          // 선택한 이미지와 기본 정보가 임시 상태에 반영되었음을 안내함
          showToast(
            '기본 정보를 임시 저장했어요. 수정 완료를 눌러 저장해 주세요.',
          );

          onClose();
        }}
      >
        {/* 현재 등록된 프로필 이미지와 이미지 변경 영역을 표시함 */}
        <div className={styles.field}>
          <span className={styles.label}>
            프로필 이미지 <span className={styles.requiredMark}>*</span>
          </span>

          <div className={styles.profileImageRow}>
            {/* 새로 선택한 이미지를 우선 표시하고 없으면 기존 이미지를 표시함 */}
            <div className={styles.profileImagePreview}>
              {selectedImage?.previewUrl || photographer.profileImageUrl ? (
                <Image
                  src={
                    selectedImage?.previewUrl ?? photographer.profileImageUrl!
                  }
                  alt={
                    selectedImage
                      ? '선택한 프로필 이미지 미리보기'
                      : `${photographer.nickname} 프로필 이미지`
                  }
                  fill
                  sizes="96px"
                  unoptimized
                />
              ) : (
                <span
                  className={styles.profileImagePlaceholder}
                  role="img"
                  aria-label="등록된 프로필 이미지 없음"
                />
              )}
            </div>

            {/* 이미지 변경 버튼과 지원 형식을 표시함 */}
            <div className={styles.profileImageActions}>
              {/* 이미지 변경 버튼에서 사용할 파일 선택창을 숨겨서 제공함 */}
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                disabled={isSavingEdit}
                onChange={(event) =>
                  handleSelectImage(event.currentTarget.files?.[0])
                }
              />

              {/* 이미지 변경 버튼을 누르면 파일 선택창을 표시함 */}
              <button
                type="button"
                className={styles.imageChangeButton}
                onClick={() => imageInputRef.current?.click()}
                disabled={isSavingEdit}
              >
                이미지 변경
              </button>

              <p className={styles.imageHint}>JPG · PNG · WebP</p>
            </div>
          </div>
        </div>

        {/* 활동명과 경력 입력 영역 */}
        <div className={styles.fieldRow}>
          {/* 활동명 입력 */}
          <div className={styles.field}>
            <div className={styles.labelWithCount}>
              <label htmlFor={`${formId}-nickname`} className={styles.label}>
                활동명 <span className={styles.requiredMark}>*</span>
              </label>
              <p
                id={`${formId}-nickname-count`}
                className={styles.characterCount}
              >
                2~20자 · {nickname.length} / 20
              </p>
            </div>

            {/* 활동명 입력창 오른쪽 안에 중복 확인 버튼을 둠 */}
            <div className={styles.nicknameInputWrapper}>
              <input
                id={`${formId}-nickname`}
                name="nickname"
                type="text"
                className={styles.input}
                value={nickname}
                onFocus={() => setNicknameTooShort(false)}
                onBlur={(event) =>
                  setNicknameTooShort(
                    event.currentTarget.value.trim().length === 1,
                  )
                }
                onChange={(event) => {
                  const input = event.currentTarget;
                  if (input.value.length > input.maxLength) {
                    input.value = nickname;
                    return;
                  }
                  setNickname(input.value);
                }}
                minLength={2}
                maxLength={20}
                aria-invalid={nicknameTooShort || isNicknameTaken || undefined}
                aria-describedby={
                  nicknameTooShort
                    ? `${formId}-nickname-count ${formId}-nickname-error`
                    : `${formId}-nickname-count`
                }
                disabled={isSavingEdit}
                required
              />

              <button
                type="button"
                className={styles.nicknameCheckButton}
                onClick={() => void handleCheckNickname()}
                // 길이 조건을 벗어나도 눌러서 안내 토스트를 볼 수 있게 활성 상태로 둠
                disabled={
                  isSavingEdit ||
                  isCheckingNickname ||
                  isNicknameVerified ||
                  isNicknameTaken
                }
                // 화면 낭독기에는 버튼 문구로 확인 결과를 알림
                aria-live="polite"
              >
                {nicknameCheckLabel}
              </button>
            </div>
            <p
              id={`${formId}-nickname-error`}
              className={styles.fieldError}
              role="alert"
            >
              {nicknameTooShort ? '활동명은 2자 이상 입력해 주세요.' : ''}
            </p>
          </div>

          {/* 경력 입력 */}
          <div className={styles.field}>
            {/* 경력 라벨 옆에 1년 미만 입력 기준을 안내함 (활동명 글자 수와 같은 배치) */}
            <div className={styles.labelWithCount}>
              <label htmlFor={`${formId}-career`} className={styles.label}>
                경력 <span className={styles.requiredMark}>*</span>
              </label>
              <p id={`${formId}-career-hint`} className={styles.careerHint}>
                1년 미만은 0으로 입력해 주세요.
              </p>
            </div>

            {/* 경력 미입력 상태와 1년 미만인 경우를 구분함 */}
            <div className={styles.careerInputWrapper}>
              <input
                id={`${formId}-career`}
                name="career"
                type="number"
                className={styles.input}
                value={careerInput}
                onChange={(event) => setCareerInput(event.currentTarget.value)}
                min={0}
                max={80}
                step={1}
                inputMode="numeric"
                // 지수(e)·부호·소수점은 입력되지 않게 막음
                onKeyDown={(event) => {
                  if (CAREER_BLOCKED_KEYS.includes(event.key)) {
                    event.preventDefault();
                  }
                }}
                onFocus={() => setCareerError('')}
                onBlur={(event) => {
                  const input = event.currentTarget;
                  const { rangeOverflow, rangeUnderflow, badInput } =
                    input.validity;
                  const value = input.value.trim();
                  if (
                    badInput ||
                    (value !== '' && !CAREER_PATTERN.test(value))
                  ) {
                    // 붙여넣기 등으로 들어온 지수·소수 값을 안내함
                    setCareerError(CAREER_INTEGER_MESSAGE);
                  } else if (rangeOverflow) {
                    setCareerError('경력은 80년 이하로 입력해 주세요.');
                  } else if (rangeUnderflow) {
                    setCareerError('경력은 0년 이상으로 입력해 주세요.');
                  }
                }}
                disabled={isSavingEdit}
                required
                aria-invalid={Boolean(careerError) || undefined}
                aria-describedby={
                  careerError
                    ? `${formId}-career-unit ${formId}-career-hint ${formId}-career-error`
                    : `${formId}-career-unit ${formId}-career-hint`
                }
              />

              <span id={`${formId}-career-unit`} className={styles.careerUnit}>
                년
              </span>
            </div>

            <p
              id={`${formId}-career-error`}
              className={styles.fieldError}
              role="alert"
            >
              {careerError}
            </p>
          </div>
        </div>

        {/* 상세 소개 입력 영역 */}
        <div className={styles.field}>
          <div className={styles.labelWithCount}>
            <label htmlFor={`${formId}-introduction`} className={styles.label}>
              상세 소개 <span className={styles.requiredMark}>*</span>
            </label>
            <p
              id={`${formId}-introduction-count`}
              className={styles.characterCount}
            >
              {introduction.length} / 1000
            </p>
          </div>

          <textarea
            id={`${formId}-introduction`}
            name="introduction"
            className={styles.textarea}
            value={introduction}
            onChange={(event) => {
              const textarea = event.currentTarget;
              const value = textarea.value.slice(0, textarea.maxLength);
              if (textarea.value !== value) textarea.value = value;
              setIntroduction(value);
            }}
            maxLength={1000}
            aria-describedby={`${formId}-introduction-count`}
            rows={5}
            disabled={isSavingEdit}
          />
        </div>

        {/* 활동 지역 선택 및 추가 영역 */}
        <div className={styles.field}>
          <span className={styles.label}>
            활동 지역 <span className={styles.requiredMark}>*</span>
          </span>

          <div
            className={styles.regionPickerAnchor}
            ref={regionPickerContainerRef}
          >
            {/* 적용된 활동 지역과 지역 추가 버튼을 표시함 */}
            <div className={styles.regionChips}>
              {selectedRegions.map((region) => (
                <Chip as="span" key={region} data-selected="true">
                  {RegionLabel[region as keyof typeof RegionLabel] ?? region}
                </Chip>
              ))}

              <button
                type="button"
                ref={regionPickerTriggerRef}
                className={styles.addRegionButton}
                aria-expanded={isRegionPickerOpen}
                aria-controls={`${formId}-region-picker`}
                onClick={handleOpenRegionPicker}
                disabled={isSavingEdit}
              >
                + 지역 추가
              </button>
            </div>

            {/* 활동 지역을 선택하는 팝오버를 표시함 */}
            {isRegionPickerOpen && (
              <div
                id={`${formId}-region-picker`}
                ref={regionPickerPanelRef}
                className={styles.regionPicker}
                role="group"
                aria-labelledby={`${formId}-region-picker-title`}
              >
                <p
                  id={`${formId}-region-picker-title`}
                  className={styles.regionPickerTitle}
                >
                  작가 활동 지역
                </p>

                {/* 전체 활동 지역을 체크박스로 표시함 */}
                <div className={styles.regionOptions}>
                  {Object.values(Region).map((region) => (
                    <label key={region} className={styles.regionOption}>
                      <input
                        type="checkbox"
                        className={styles.regionCheckbox}
                        checked={draftRegions.includes(region)}
                        onChange={() => handleToggleDraftRegion(region)}
                        disabled={isSavingEdit}
                      />

                      <span>{RegionLabel[region]}</span>
                    </label>
                  ))}
                </div>

                {/* 지역 선택 초기화 및 적용 버튼 */}
                <div className={styles.regionPickerActions}>
                  <button
                    type="button"
                    className={styles.regionResetButton}
                    onClick={handleResetDraftRegions}
                    disabled={isSavingEdit}
                  >
                    초기화
                  </button>

                  <button
                    type="button"
                    className={styles.regionApplyButton}
                    onClick={handleApplyRegions}
                    disabled={isSavingEdit}
                  >
                    적용
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        {/* 촬영 카테고리 선택 영역 */}
        <div className={styles.field}>
          <span id={`${formId}-categories-label`} className={styles.label}>
            촬영 카테고리 <span className={styles.requiredMark}>*</span>
          </span>

          {/* 촬영 카테고리 9개를 복수 선택할 수 있도록 표시함 */}
          <div
            className={styles.categoryChips}
            role="group"
            aria-labelledby={`${formId}-categories-label`}
          >
            {Object.values(Category).map((category) => {
              const isSelected = selectedCategories.includes(category);

              return (
                <Chip
                  key={category}
                  aria-pressed={isSelected}
                  onClick={() =>
                    setSelectedCategories((prev) =>
                      prev.includes(category)
                        ? prev.filter((item) => item !== category)
                        : [...prev, category],
                    )
                  }
                  disabled={isSavingEdit}
                >
                  {CategoryLabel[category]}
                </Chip>
              );
            })}
          </div>
        </div>
      </form>
    </Modal>
  );
}
