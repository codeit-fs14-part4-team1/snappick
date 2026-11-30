import type {
  PhotographerProfile,
  PhotographerProduct,
  CreatePhotographerProductInput,
} from './types';

// 편집에 필요한 작가 기본 정보 필드만 정의함
export type BasicInfoValues = Pick<
  PhotographerProfile,
  'nickname' | 'career' | 'introduction' | 'regions' | 'categories'
>;

// 서버 원본과 아직 저장하지 않은 편집 내용을 분리해 관리함
export type ProfileEditDraft = {
  originalBasicInfo: BasicInfoValues;
  basicInfo: BasicInfoValues;
  originalProducts: PhotographerProduct[];
  products: PhotographerProduct[];

  // 서버에 저장하지 않은 프로필 이미지 파일
  profileImageFile: File | null;

  // 편집 화면에 표시할 이미지 미리보기 URL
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

// 편집 시작 시점의 서버 데이터를 보존함
export function createEditDraft(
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
export function sameBasicInfo(a: BasicInfoValues, b: BasicInfoValues) {
  return (
    a.nickname === b.nickname &&
    a.career === b.career &&
    a.introduction === b.introduction &&
    sameChoices(a.regions, b.regions) &&
    sameChoices(a.categories, b.categories)
  );
}

// 화면 데이터에서 실제 상품 API 입력 데이터만 추출함
export function toProductInput(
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
export function sameProduct(a: PhotographerProduct, b: PhotographerProduct) {
  return (
    JSON.stringify(toProductInput(a)) === JSON.stringify(toProductInput(b))
  );
}

// 편집 시작 시점과 비교하여 저장하지 않은 변경 사항을 확인함
export function hasDraftChanges(draft: ProfileEditDraft) {
  if (draft.profileImageFile) return true;

  if (!sameBasicInfo(draft.originalBasicInfo, draft.basicInfo)) {
    return true;
  }

  if (draft.originalProducts.length !== draft.products.length) {
    return true;
  }

  const originalById = new Map(
    draft.originalProducts.map((product) => [product.productId, product]),
  );

  // 신규 상품 또는 변경된 상품이 있는지 확인함
  return draft.products.some((product) => {
    const original = originalById.get(product.productId);
    return original === undefined || !sameProduct(original, product);
  });
}
