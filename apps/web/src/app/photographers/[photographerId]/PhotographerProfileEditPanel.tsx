'use client';

import Button from '@/components/ui/Button';

import styles from './PhotographerProfileEdit.module.css';

// 프로필 편집 패널에 필요한 상태와 이벤트를 전달받음
type PhotographerProfileEditPanelProps = {
  isProfileReady: boolean;
  missingReadinessLabels: string[];
  isSavingEdit: boolean;
  onCancel: () => void;
  onComplete: () => void | Promise<void>;
};

// 프로필 편집 상태와 준비 현황, 수정 버튼을 표시함
export default function PhotographerProfileEditPanel({
  isProfileReady,
  missingReadinessLabels,
  isSavingEdit,
  onCancel,
  onComplete,
}: PhotographerProfileEditPanelProps) {
  return (
    <section className={styles.editPanel} aria-label="프로필 편집">
      <div className={styles.editHeader}>
        <div className={styles.editTitleArea}>
          {/* 프로필 수정 제목과 기본 정보 완료 상태 */}
          <div className={styles.editTitleRow}>
            <h2 className={styles.editTitle}>프로필 수정 중</h2>

            <span className={styles.readinessBadge} data-ready={isProfileReady}>
              {isProfileReady ? '기본 정보 ✓' : '기본 정보 미등록'}
            </span>
          </div>

          {/* 필수 항목 완료 여부 및 임시 저장 안내 */}
          <p className={styles.editDescription}>
            {isProfileReady
              ? '필수 항목을 모두 채웠어요.'
              : `미완료 항목: ${missingReadinessLabels.join(', ')}. 기본 정보를 설정해 주세요.`}
            {' 변경 사항은 수정 완료를 누르기 전까지 저장되지 않아요.'}
          </p>
        </div>

        {/* 프로필 편집 취소 및 최종 저장 */}
        <div className={styles.editAction}>
          <div className={styles.editButtonGroup}>
            <Button
              variant="outline"
              size="md"
              onClick={onCancel}
              disabled={isSavingEdit}
            >
              수정 취소
            </Button>

            <Button
              variant="primary"
              size="md"
              onClick={() => void onComplete()}
              disabled={isSavingEdit}
            >
              {isSavingEdit ? '저장 중...' : '수정 완료'}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
