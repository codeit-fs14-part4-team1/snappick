'use client';

import { useState } from 'react';

import Button from '@/components/ui/Button';
import StateMessage from '@/components/ui/StateMessage';
import { useToast } from '@/components/ui/ToastProvider';

import PhotographerProductModal from './PhotographerProductModal';

import type { CreatePhotographerProductInput } from '../types';

import SectionLoadState, {
  isSectionLoading,
  type SectionLoadStatus,
} from './SectionLoadState';
import stateStyles from './ProfileStateMessage.module.css';
import styles from './PhotographerProducts.module.css';

// 촬영 상품 데이터 타입 정의
export type PhotographerProduct = {
  productId: string;
  name: string;
  price: number;
  durationMinutes: number;
  photoCount: number;
  includesOriginal: boolean;
  commonNotice: string | null;
};

type PhotographerProductsProps = {
  products: PhotographerProduct[];
  isSelf?: boolean;
  isReady?: boolean;
  isEditing?: boolean;

  // 프로필 변경 사항을 서버에 저장 중인지 확인함
  isSavingEdit?: boolean;

  isBasicInfoComplete: boolean;
  // 편집 중 변경 사항은 서버에 저장하지 않고 상위 임시 상태에 반영함
  onApplyProduct?: (
    productId: string | null,
    input: CreatePhotographerProductInput,
  ) => void;
  onDeleteProduct?: (productId: string) => void;

  // 상품 목록 조회 상태 (로딩·실패면 제목 아래에 안내를 표시함)
  loadStatus?: SectionLoadStatus;
};

// 촬영 시간을 시간과 분으로 변환함
function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;

  if (hours === 0) return `${remainingMinutes}분`;
  if (remainingMinutes === 0) return `${hours}시간`;

  return `${hours}시간 ${remainingMinutes}분`;
}

export default function PhotographerProducts({
  products,
  isSelf = false,
  isReady = true,
  isEditing = false,
  isSavingEdit = false,
  isBasicInfoComplete,
  onApplyProduct,
  onDeleteProduct,
  loadStatus,
}: PhotographerProductsProps) {
  // 상품 목록을 아직 받지 못했으면 개수에 따라 달라지는 UI는 숨김
  const isLoadingProducts = isSectionLoading(loadStatus);

  // 상품 등록 제한 및 처리 결과를 안내하는 Toast를 사용함
  const { showToast } = useToast();

  // 상품 등록·수정 모달 상태를 관리함
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);

  // 수정할 상품을 관리하고 null이면 등록 모드로 사용함
  const [editingProduct, setEditingProduct] =
    useState<PhotographerProduct | null>(null);

  // 임시 프로필 기본 정보 완료 여부를 확인한 뒤 상품 등록 모달을 표시함
  const handleCreateProduct = () => {
    // 서버 저장 중에는 상품 등록 모달을 열지 않음
    if (isSavingEdit) return;

    if (!isBasicInfoComplete) {
      showToast(
        '촬영 상품을 등록하려면 먼저 프로필 기본 정보 설정을 완료해 주세요.',
        'error',
      );
      return;
    }

    setEditingProduct(null);
    setIsProductModalOpen(true);
  };

  // 상품 수정 모달을 표시함
  const handleEditProduct = (product: PhotographerProduct) => {
    // 서버 저장 중에는 상품 수정 모달을 열지 않음
    if (isSavingEdit) return;

    setEditingProduct(product);
    setIsProductModalOpen(true);
  };

  // 상품 모달의 저장은 API 호출이 아닌 임시 적용으로 처리함
  const handleApplyProduct = (
    productId: string | null,
    input: CreatePhotographerProductInput,
  ) => {
    // 서버 저장 중에는 상품 변경 사항을 임시 적용하지 않음
    if (isSavingEdit) return;

    onApplyProduct?.(productId, input);
    setIsProductModalOpen(false);
    showToast(
      '상품 변경 사항을 임시 적용했어요. 수정 완료를 눌러 저장해 주세요.',
    );
  };

  // 상품 삭제 역시 임시 목록에서만 삭제함
  const handleDeleteProduct = (productId: string) => {
    // 서버 저장 중에는 상품 삭제를 임시 적용하지 않음
    if (isSavingEdit) return;

    onDeleteProduct?.(productId);
    setIsProductModalOpen(false);
    showToast('상품 삭제를 임시 적용했어요. 수정 완료를 눌러 저장해 주세요.');
  };

  return (
    <section
      id="products"
      aria-labelledby="products-title"
      className={styles.products}
    >
      {/* 촬영 상품 제목과 상품 관리 영역을 표시함 */}
      <div className={styles.heading}>
        <h2 id="products-title" className={styles.title}>
          촬영 상품
        </h2>

        {/* 작가 본인의 편집 모드에서 상품 등록 안내와 추가 버튼을 표시함 */}
        {isSelf && isEditing && !isLoadingProducts && (
          <div className={styles.headingActions}>
            <p className={styles.productLimitNotice}>
              상품은 최대 3개까지 등록할 수 있어요
            </p>

            {/* 상품이 3개 미만일 때만 추가 버튼을 표시함 */}
            {products.length < 3 && (
              <div className={styles.addProductButton}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleCreateProduct}
                  // 기본 정보를 모두 채우기 전에는 상품 추가를 비활성화함
                  disabled={isSavingEdit || !isBasicInfoComplete}
                >
                  + 상품 추가
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      {/* 조회 중·실패면 제목은 두고 안내를, 상품이 없으면 빈 상태를 표시함 */}
      {isLoadingProducts ? (
        <SectionLoadState subject="촬영 상품을" {...loadStatus} />
      ) : products.length === 0 ? (
        <StateMessage
          className={stateStyles.section}
          title={
            isSelf ? '아직 등록한 상품이 없어요' : '아직 등록된 상품이 없어요'
          }
          // 본인 프로필이 준비되지 않은 경우 상품 등록 제한을 안내함
          description={
            isSelf && !isReady
              ? '상품은 최대 3개까지 등록할 수 있어요.'
              : undefined
          }
        />
      ) : (
        <ul className={styles.productList}>
          {products.map((product) => (
            <li key={product.productId} className={styles.productCard}>
              <h3 className={styles.productName}>{product.name}</h3>

              <p className={styles.price}>
                {product.price.toLocaleString('ko-KR')}원~
              </p>

              <dl className={styles.details}>
                <div className={styles.detail}>
                  <dt>촬영 시간</dt>
                  <dd>{formatDuration(product.durationMinutes)}</dd>
                </div>
                <div className={styles.detail}>
                  <dt>제공 사진</dt>
                  <dd>{product.photoCount}장</dd>
                </div>
                <div className={styles.detail}>
                  <dt>원본 제공</dt>
                  <dd>{product.includesOriginal ? '제공' : '미제공'}</dd>
                </div>
                <div className={styles.detail}>
                  <dt>전달 예정</dt>
                  <dd>촬영 다음 날부터 14일 이내</dd>
                </div>
              </dl>

              {/* 안내 문구가 있는 상품은 상세 정보 아래에 표시함 */}
              {product.commonNotice?.trim() && (
                <p className={styles.commonNotice}>{product.commonNotice}</p>
              )}

              {/* 작가 본인 편집 모드에서 상품 수정 버튼을 표시함 */}
              {isSelf && isEditing && (
                <div className={styles.productEditAction}>
                  {/* 수정 모드의 다른 버튼과 같은 공통 버튼 크기(sm)를 사용함 */}
                  <Button
                    variant="outline"
                    size="sm"
                    fullWidth
                    onClick={() => handleEditProduct(product)}
                    disabled={isSavingEdit || !isBasicInfoComplete}
                  >
                    상품 수정
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* 상품 등록 여부와 관계없이 가격 안내 문구를 표시함 */}
      <p className={styles.priceNotice}>
        표시된 가격은 참고용이에요. 촬영 조건에 따라 달라질 수 있어요.
      </p>

      {/* 상품 등록·수정·삭제를 임시 상태에만 반영함 */}
      {isSelf && isEditing && isProductModalOpen && (
        <PhotographerProductModal
          open
          product={editingProduct}
          isSavingEdit={isSavingEdit}
          onClose={() => setIsProductModalOpen(false)}
          onApply={handleApplyProduct}
          onDelete={handleDeleteProduct}
        />
      )}
    </section>
  );
}
