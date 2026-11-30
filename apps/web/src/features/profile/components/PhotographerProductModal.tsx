'use client';

import { useId, useState, type FormEvent } from 'react';

import Button from '@/components/ui/Button';
import Chip from '@/components/ui/Chip';
import Modal from '@/components/ui/Modal';
import { useToast } from '@/components/ui/ToastProvider';
import { formatPriceInput } from '@/utils/formatPriceInput';

import type {
  PhotographerProduct,
  CreatePhotographerProductInput,
} from '../types';

import styles from './PhotographerProductModal.module.css';

// 촬영 상품 등록·수정 모달 Props 정의
type PhotographerProductModalProps = {
  open: boolean;
  product: PhotographerProduct | null;
  onClose: () => void;

  // 프로필 변경 사항을 서버에 저장 중인지 확인함
  isSavingEdit?: boolean;
  // 상위 컴포넌트의 임시 상품 목록만 변경함
  onApply: (
    productId: string | null,
    input: CreatePhotographerProductInput,
  ) => void;
  onDelete: (productId: string) => void;
};

// 촬영 시간이 1분 단위가 아니면 안내 문구를 반환함
function getDurationUnitError(value: string) {
  const minutes = Number(value) * 60;

  return value.trim() !== '' &&
    Number.isFinite(minutes) &&
    Math.abs(minutes - Math.round(minutes)) > 0.000001
    ? '촬영 시간은 1분 단위로 입력해 주세요.'
    : '';
}

export default function PhotographerProductModal({
  open,
  product,
  onClose,
  onApply,
  onDelete,
  isSavingEdit = false,
}: PhotographerProductModalProps) {
  const formId = useId();
  const [touched, setTouched] = useState({
    price: false,
    duration: false,
    photoCount: false,
  });

  const { showToast } = useToast();

  // 기존 상품이 있으면 수정 모드로 사용함
  const isEditing = product !== null;

  // 상품 입력값을 관리함
  const [name, setName] = useState(product?.name ?? '');

  const [price, setPrice] = useState(product ? String(product.price) : '');
  const [isPriceFocused, setIsPriceFocused] = useState(false);

  const [durationHours, setDurationHours] = useState(
    product ? String(product.durationMinutes / 60) : '',
  );

  const [photoCount, setPhotoCount] = useState(
    product ? String(product.photoCount) : '',
  );

  const [includesOriginal, setIncludesOriginal] = useState(
    product?.includesOriginal ?? true,
  );

  const [commonNotice, setCommonNotice] = useState(product?.commonNotice ?? '');

  // 상품 삭제 확인 화면의 표시 여부를 관리함
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  const priceValue = Number(price);
  const hoursValue = Number(durationHours);
  const minutesValue = hoursValue * 60;
  const durationMinutes = Math.round(minutesValue);

  const priceValidation =
    !Number.isInteger(priceValue) || priceValue < 1 || priceValue > 100_000_000
      ? '기본 가격은 1~100,000,000원으로 입력해 주세요.'
      : '';

  const durationValidation =
    !Number.isFinite(hoursValue) || hoursValue < 1 || hoursValue > 48
      ? '촬영 시간은 1~48시간 범위로 입력해 주세요.'
      : getDurationUnitError(durationHours);

  const photoCountValue = Number(photoCount);
  const photoCountValidation =
    !Number.isInteger(photoCountValue) ||
    photoCountValue < 1 ||
    photoCountValue > 10_000
      ? '제공 사진 수는 1~10,000장의 정수로 입력해 주세요.'
      : '';

  const priceError = touched.price && price ? priceValidation : '';
  const durationError =
    touched.duration && durationHours ? durationValidation : '';
  const photoCountError =
    touched.photoCount && photoCount ? photoCountValidation : '';
  const canApply =
    name.trim().length > 0 &&
    !priceValidation &&
    !durationValidation &&
    !photoCountValidation;

  // 서버 저장 중에는 모달을 닫지 않도록 보호함
  const handleClose = () => {
    if (isSavingEdit) return;

    onClose();
  };

  // 상품 입력값을 검증한 뒤 임시 상품 목록에 적용함
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    // 서버 저장 중에는 상품 변경 사항을 임시 적용하지 않음
    if (isSavingEdit) return;

    if (!event.currentTarget.checkValidity()) return;

    const trimmedName = name.trim();
    const trimmedNotice = commonNotice.trim();

    // 상품명을 확인함
    if (trimmedName.length < 1 || trimmedName.length > 50) {
      showToast('상품명은 1~50자로 입력해 주세요.', 'error');
      return;
    }

    // 공통 안내사항의 길이를 확인함
    if (trimmedNotice.length > 1000) {
      showToast('공통 안내사항은 1,000자 이하로 입력해 주세요.', 'error');
      return;
    }

    // 서버 요청에 필요한 상품 데이터를 생성함
    const input: CreatePhotographerProductInput = {
      name: trimmedName,
      price: priceValue,
      durationMinutes,
      photoCount: photoCountValue,
      includesOriginal,
      commonNotice: trimmedNotice || null,
    };

    // 실제 API는 상단의 수정 완료 버튼을 누를 때만 호출함
    onApply(product?.productId ?? null, input);
  };

  // 삭제를 확정해도 서버에서 삭제하지 않고 임시 목록에서만 제거함
  const handleDelete = () => {
    // 서버 저장 중에는 상품 삭제를 차단함
    if (!product || isSavingEdit) return;

    onDelete(product.productId);
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      // 상품 삭제 확인은 다른 삭제 확인창(리뷰 삭제)과 같은 확인창 형태로 표시함
      variant={isDeleteConfirmOpen ? 'confirm' : 'default'}
      title={
        isDeleteConfirmOpen
          ? '상품을 삭제할까요?'
          : isEditing
            ? '상품 수정'
            : '상품 추가'
      }
      description={
        isDeleteConfirmOpen ? '수정 완료를 눌러야 최종 삭제돼요.' : undefined
      }
      className={
        isDeleteConfirmOpen ? styles.deleteConfirmSurface : styles.modalSurface
      }
      footer={
        isDeleteConfirmOpen ? (
          <>
            <Button
              variant="outline"
              onClick={() => setIsDeleteConfirmOpen(false)}
              disabled={isSavingEdit}
            >
              취소
            </Button>
            <Button
              variant="danger"
              onClick={handleDelete}
              disabled={isSavingEdit}
            >
              삭제
            </Button>
          </>
        ) : (
          <div className={styles.footerActions}>
            {/* 수정 모드에서만 상품 삭제 버튼을 표시함 */}
            {isEditing ? (
              <button
                type="button"
                className={styles.deleteTrigger}
                onClick={() => setIsDeleteConfirmOpen(true)}
                disabled={isSavingEdit}
              >
                상품 삭제
              </button>
            ) : (
              <span />
            )}

            <div className={styles.footerRight}>
              <Button
                variant="outline"
                size="lg"
                onClick={handleClose}
                disabled={isSavingEdit}
              >
                취소
              </Button>

              <Button
                type="submit"
                form={formId}
                variant="primary"
                size="lg"
                disabled={isSavingEdit || !canApply}
              >
                적용
              </Button>
            </div>
          </div>
        )
      }
    >
      {/* 상품 삭제 확인 중에는 제목·설명만 표시하고 입력 폼을 숨김 */}
      {!isDeleteConfirmOpen && (
        <form
          id={formId}
          className={styles.form}
          onSubmit={handleSubmit}
          noValidate
        >
          {/* 상품명 입력 */}
          <div className={styles.field}>
            <div className={styles.labelWithCount}>
              <label htmlFor={`${formId}-name`} className={styles.label}>
                상품명 <span className={styles.required}>*</span>
              </label>
              <p id={`${formId}-name-help`} className={styles.fieldHint}>
                {name.length} / 50
              </p>
            </div>

            <input
              id={`${formId}-name`}
              className={styles.input}
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={50}
              aria-describedby={`${formId}-name-help`}
              disabled={isSavingEdit}
              required
            />
          </div>

          {/* 기본 가격과 촬영 시간을 가로로 배치함 */}
          <div className={styles.fieldRow}>
            <div className={styles.field}>
              <label htmlFor={`${formId}-price`} className={styles.label}>
                기본 가격 <span className={styles.required}>*</span>
              </label>

              <div className={styles.inputWrapper}>
                <input
                  id={`${formId}-price`}
                  ref={(input) => {
                    input?.setCustomValidity(price ? priceValidation : '');
                  }}
                  className={styles.input}
                  type="text"
                  inputMode="numeric"
                  value={isPriceFocused ? price : formatPriceInput(price)}
                  onChange={(event) =>
                    setPrice(event.currentTarget.value.replace(/\D/g, ''))
                  }
                  onFocus={() => setIsPriceFocused(true)}
                  onBlur={() => {
                    setIsPriceFocused(false);
                    setTouched((previous) => ({ ...previous, price: true }));
                  }}
                  aria-invalid={priceError ? true : undefined}
                  aria-describedby={
                    priceError ? `${formId}-price-error` : undefined
                  }
                  required
                />

                <span className={styles.inputUnit}>원</span>
              </div>
              {priceError && (
                <p
                  id={`${formId}-price-error`}
                  className={styles.fieldError}
                  role="alert"
                >
                  {priceError}
                </p>
              )}
            </div>

            <div className={styles.field}>
              <label htmlFor={`${formId}-hours`} className={styles.label}>
                촬영 시간 <span className={styles.required}>*</span>
              </label>

              <div className={styles.inputWrapper}>
                <input
                  id={`${formId}-hours`}
                  ref={(input) => {
                    input?.setCustomValidity(
                      durationHours ? durationValidation : '',
                    );
                  }}
                  className={styles.input}
                  type="text"
                  inputMode="decimal"
                  maxLength={24}
                  value={durationHours}
                  onChange={(event) => {
                    const next = event.target.value.replaceAll(',', '');
                    if (/^\d*(\.\d*)?$/.test(next)) setDurationHours(next);
                  }}
                  onBlur={() =>
                    setTouched((previous) => ({ ...previous, duration: true }))
                  }
                  aria-invalid={durationError ? true : undefined}
                  aria-describedby={
                    durationError ? `${formId}-hours-error` : undefined
                  }
                  required
                />

                <span className={styles.inputUnit}>시간</span>
              </div>
              {durationError && (
                <p
                  id={`${formId}-hours-error`}
                  className={styles.fieldError}
                  role="alert"
                >
                  {durationError}
                </p>
              )}
            </div>
          </div>

          {/* 제공 사진 수 입력 */}
          <div className={styles.field}>
            <label htmlFor={`${formId}-count`} className={styles.label}>
              제공 사진 수 <span className={styles.required}>*</span>
            </label>

            <div className={styles.inputWrapper}>
              <input
                id={`${formId}-count`}
                ref={(input) => {
                  input?.setCustomValidity(
                    photoCount ? photoCountValidation : '',
                  );
                }}
                className={styles.input}
                type="text"
                inputMode="numeric"
                maxLength={24}
                value={photoCount}
                onChange={(event) => {
                  const next = event.target.value.replaceAll(',', '');
                  if (/^\d*$/.test(next)) setPhotoCount(next);
                }}
                onBlur={() =>
                  setTouched((previous) => ({ ...previous, photoCount: true }))
                }
                aria-invalid={photoCountError ? true : undefined}
                aria-describedby={
                  photoCountError ? `${formId}-count-error` : undefined
                }
                required
              />

              <span className={styles.inputUnit}>장</span>
            </div>
            {photoCountError && (
              <p
                id={`${formId}-count-error`}
                className={styles.fieldError}
                role="alert"
              >
                {photoCountError}
              </p>
            )}
          </div>

          {/* 결과물 전달 기간을 고정된 정책으로 표시함 */}
          <div className={styles.field}>
            <label className={styles.label}>결과물 전달 기간</label>

            <div className={styles.fixedValue}>촬영 다음 날부터 14일 이내</div>

            <p className={styles.fieldHint}>
              스냅픽 정책에 따라 결과물 전달 기간은 고정되어 있어요.
            </p>
          </div>

          {/* 원본 제공 여부 선택 */}
          <div className={styles.field}>
            <span className={styles.label}>원본 제공 여부 (선택)</span>

            <div className={styles.choiceGroup}>
              {/* 원본 제공 선택 */}
              <Chip
                aria-pressed={includesOriginal}
                onClick={() => setIncludesOriginal(true)}
                disabled={isSavingEdit}
              >
                제공
              </Chip>

              {/* 원본 미제공 선택 */}
              <Chip
                aria-pressed={!includesOriginal}
                onClick={() => setIncludesOriginal(false)}
                disabled={isSavingEdit}
              >
                미제공
              </Chip>
            </div>
          </div>

          {/* 공통 안내사항 입력 */}
          <div className={styles.field}>
            <div className={styles.labelWithCount}>
              <label htmlFor={`${formId}-notice`} className={styles.label}>
                공통 안내사항 (선택)
              </label>
              <p id={`${formId}-notice-count`} className={styles.fieldHint}>
                {commonNotice.length} / 1000
              </p>
            </div>

            <textarea
              id={`${formId}-notice`}
              className={styles.textarea}
              value={commonNotice}
              onChange={(event) => {
                const textarea = event.currentTarget;
                const value = textarea.value.slice(0, textarea.maxLength);
                if (textarea.value !== value) textarea.value = value;
                setCommonNotice(value);
              }}
              maxLength={1000}
              aria-describedby={`${formId}-notice-count`}
              rows={4}
              placeholder="촬영 조건이나 추가 안내사항을 입력해 주세요."
            />
          </div>
        </form>
      )}
    </Modal>
  );
}
