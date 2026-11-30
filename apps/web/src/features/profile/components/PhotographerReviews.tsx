'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Pagination from '@/components/ui/Pagination';
import StateMessage from '@/components/ui/StateMessage';
import { useToast } from '@/components/ui/ToastProvider';
import { formatRelativeTime } from '@/utils/formatRelativeTime';
import SectionLoadState, {
  isSectionLoading,
  type SectionLoadStatus,
} from './SectionLoadState';
import stateStyles from './ProfileStateMessage.module.css';
import styles from './PhotographerReviews.module.css';

// 한 페이지에 표시할 리뷰 개수
const REVIEW_PAGE_SIZE = 3;

// 리뷰별 사진작가 답글 데이터 타입 정의
type PhotographerReviewReply = {
  createdAt: string;
  comment: string;
};

// 작가 리뷰 데이터 타입 정의
export type PhotographerReview = {
  reviewId: string;
  authorName: string;
  createdAt: string;
  rating: number;
  comment: string;
  reply: PhotographerReviewReply | null;
};

// 서버 페이지네이션 데이터 타입 정의
type ReviewPagination = {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
};

// 리뷰 목록 컴포넌트 Props 정의
type PhotographerReviewsProps = {
  reviews: PhotographerReview[];
  reviewCount: number;
  ratingAvg: number | null;
  pagination?: ReviewPagination;
  isSelf?: boolean;
  isReady?: boolean;

  // 사진작가가 자신의 리뷰에 답글을 작성할 때 호출함
  onCreateReply?: (reviewId: string, comment: string) => Promise<void>;

  // 사진작가가 기존 답글을 수정할 때 호출함
  onUpdateReply?: (reviewId: string, comment: string) => Promise<void>;

  // 사진작가가 기존 답글을 삭제할 때 호출함
  onDeleteReply?: (reviewId: string) => Promise<void>;

  // 리뷰 목록 조회 상태 (로딩·실패면 제목 아래에 안내를 표시함)
  loadStatus?: SectionLoadStatus;
};

export default function PhotographerReviews({
  reviews,
  reviewCount,
  ratingAvg,
  pagination,
  isSelf = false,
  onCreateReply,
  onUpdateReply,
  onDeleteReply,
  loadStatus,
}: PhotographerReviewsProps) {
  // 리뷰 목록을 아직 받지 못했으면 리뷰 수는 표시하지 않음 (0개로 잘못 보이지 않게)
  const isLoadingReviews = isSectionLoading(loadStatus);

  // API 연결 전 기존 Mock 페이지네이션 상태 유지
  const [mockCurrentPage, setMockCurrentPage] = useState(1);

  // 리뷰 답글 등록 결과를 사용자에게 안내함
  const { showToast } = useToast();

  // 현재 답글 작성 중인 리뷰 ID를 관리함
  const [replyReviewId, setReplyReviewId] = useState<string | null>(null);

  // 작성 중인 답글 내용을 관리함
  const [replyComment, setReplyComment] = useState('');

  // 답글 저장 중 중복 요청을 방지함
  const [isSavingReply, setIsSavingReply] = useState(false);

  // 현재 답글 수정 중인 리뷰 ID를 관리함
  const [editingReplyReviewId, setEditingReplyReviewId] = useState<
    string | null
  >(null);

  // 삭제 확인창을 띄운 답글의 리뷰 ID를 관리함
  const [deletingReplyReviewId, setDeletingReplyReviewId] = useState<
    string | null
  >(null);

  // 서버 페이지네이션이 전달되면 해당 페이지 번호를 사용함
  const currentPage = pagination?.currentPage ?? mockCurrentPage;

  // 서버 페이지 수를 우선 사용하고 Mock에서는 직접 계산함
  const totalPages =
    pagination?.totalPages ?? Math.ceil(reviewCount / REVIEW_PAGE_SIZE);

  // 서버 데이터는 그대로 표시하고 Mock 데이터만 분할함
  const currentReviews = pagination
    ? reviews
    : reviews.slice(
        (currentPage - 1) * REVIEW_PAGE_SIZE,
        currentPage * REVIEW_PAGE_SIZE,
      );

  // 서버 페이지네이션과 Mock 페이지네이션 동작을 구분함
  const handlePageChange = pagination?.onPageChange ?? setMockCurrentPage;

  // 답글 작성 버튼을 클릭하면 해당 리뷰의 입력창을 표시함
  const handleStartReply = (reviewId: string) => {
    if (isSavingReply) return;

    // 다른 리뷰에서 진행 중이던 답글 수정 상태를 종료함
    setEditingReplyReviewId(null);

    setReplyReviewId(reviewId);
    setReplyComment('');
  };

  // 답글 작성 또는 수정을 취소하고 입력 내용을 초기화함
  const handleCancelReply = () => {
    if (isSavingReply) return;

    setReplyReviewId(null);
    setEditingReplyReviewId(null);
    setReplyComment('');
  };
  // 작성한 답글을 서버에 등록함
  const handleSubmitReply = async () => {
    if (!replyReviewId || !onCreateReply || isSavingReply) return;

    const comment = replyComment.trim();

    // 서버의 답글 입력 조건을 확인함
    if (comment.length === 0) {
      showToast('답글 내용을 입력해 주세요.', 'error');
      return;
    }

    if (comment.length > 1000) {
      showToast('답글은 최대 1,000자까지 작성할 수 있어요.', 'error');
      return;
    }

    setIsSavingReply(true);

    try {
      // 기존 Mutation을 통해 답글 작성 API를 호출함
      await onCreateReply(replyReviewId, comment);

      // 등록 성공 후 입력 상태를 초기화함
      setReplyReviewId(null);
      setReplyComment('');

      showToast('답글을 등록했어요.');
    } catch (error) {
      console.error('리뷰 답글 등록 실패:', error);
      showToast('답글을 등록하지 못했어요.', 'error');
    } finally {
      setIsSavingReply(false);
    }
  };

  // 기존 답글 수정 버튼을 클릭하면 입력창에 현재 내용을 표시함
  const handleStartEditReply = (reviewId: string, comment: string) => {
    if (isSavingReply) return;

    // 다른 리뷰에서 진행 중이던 답글 작성 상태를 종료함
    setReplyReviewId(null);

    // 수정할 리뷰와 기존 답글 내용을 저장함
    setEditingReplyReviewId(reviewId);
    setReplyComment(comment);
  };

  // 수정한 답글을 서버에 저장함
  const handleSubmitEditReply = async () => {
    if (!editingReplyReviewId || !onUpdateReply || isSavingReply) return;

    const comment = replyComment.trim();

    // 서버의 답글 입력 조건을 확인함
    if (comment.length === 0) {
      showToast('답글 내용을 입력해 주세요.', 'error');
      return;
    }

    if (comment.length > 1000) {
      showToast('답글은 최대 1,000자까지 작성할 수 있어요.', 'error');
      return;
    }

    setIsSavingReply(true);

    try {
      // 기존 Mutation을 통해 답글 수정 API를 호출함
      await onUpdateReply(editingReplyReviewId, comment);

      // 수정 성공 후 입력 상태를 초기화함
      setEditingReplyReviewId(null);
      setReplyComment('');

      showToast('답글을 수정했어요.');
    } catch (error) {
      console.error('리뷰 답글 수정 실패:', error);
      showToast('답글을 수정하지 못했어요.', 'error');
    } finally {
      setIsSavingReply(false);
    }
  };

  // 삭제 버튼을 누르면 삭제 확인창을 표시함
  const handleRequestDeleteReply = (reviewId: string) => {
    if (!onDeleteReply || isSavingReply) return;

    setDeletingReplyReviewId(reviewId);
  };

  // 삭제 요청 중에는 확인창을 닫지 않음
  const handleCloseDeleteReply = () => {
    if (isSavingReply) return;

    setDeletingReplyReviewId(null);
  };

  // 확인창에서 삭제를 확정하면 기존 리뷰 답글을 삭제함
  const handleDeleteReply = async () => {
    if (!deletingReplyReviewId || !onDeleteReply || isSavingReply) return;

    // 삭제 중 중복 요청을 방지함
    setIsSavingReply(true);

    try {
      // 기존 Mutation을 통해 답글 삭제 API를 호출함
      await onDeleteReply(deletingReplyReviewId);

      setDeletingReplyReviewId(null);
      showToast('답글을 삭제했어요.');
    } catch (error) {
      console.error('리뷰 답글 삭제 실패:', error);
      showToast('답글을 삭제하지 못했어요.', 'error');
    } finally {
      setIsSavingReply(false);
    }
  };

  return (
    <section
      id="reviews"
      aria-labelledby="reviews-title"
      className={styles.reviews}
    >
      {/* 리뷰 제목, 평균 평점 및 전체 리뷰 수 표시 */}
      <div className={styles.header}>
        <h2 id="reviews-title" className={styles.title}>
          리뷰
        </h2>

        {ratingAvg !== null && (
          <span
            className={styles.rating}
            aria-label={`평균 평점 ${ratingAvg.toFixed(1)}점`}
          >
            ★ {ratingAvg.toFixed(1)}
          </span>
        )}

        {!isLoadingReviews && (
          <span className={styles.reviewCount}>
            {reviewCount.toLocaleString('ko-KR')}개
          </span>
        )}
      </div>

      {/* 조회 중·실패면 제목은 두고 안내를, 리뷰가 0개이면 빈 상태를 표시함 */}
      {isLoadingReviews ? (
        <SectionLoadState subject="리뷰를" {...loadStatus} />
      ) : currentReviews.length === 0 ? (
        reviewCount === 0 ? (
          <StateMessage
            className={stateStyles.section}
            title={
              isSelf ? '아직 받은 리뷰가 없어요' : '아직 작성된 리뷰가 없어요'
            }
          />
        ) : (
          // 리뷰는 있지만 현재 페이지에 표시할 항목이 없는 경우를 처리함
          <StateMessage
            className={stateStyles.section}
            title="현재 페이지에 표시할 리뷰가 없어요"
          />
        )
      ) : (
        // 리뷰 목록 표시
        <ul className={styles.reviewList}>
          {currentReviews.map((review) => (
            <li key={review.reviewId} className={styles.reviewItem}>
              {/* 리뷰 작성자 및 작성일 표시 */}
              <div className={styles.reviewMeta}>
                <strong className={styles.author}>{review.authorName}</strong>

                <time dateTime={review.createdAt} className={styles.date}>
                  {formatRelativeTime(review.createdAt)}
                </time>
              </div>

              {/* 리뷰 별점 표시 */}
              <div
                className={styles.stars}
                role="img"
                aria-label={`5점 만점에 ${review.rating}점`}
              >
                {'★'.repeat(review.rating)}
                {'☆'.repeat(Math.max(0, 5 - review.rating))}
              </div>

              {/* 리뷰 내용 표시 */}
              <p className={styles.comment}>{review.comment}</p>

              {/* 사진작가 답글이 있는 경우 표시함 */}
              {review.reply &&
                (isSelf &&
                onUpdateReply &&
                editingReplyReviewId === review.reviewId ? (
                  // 답글 수정 중에는 회색 박스 대신 입력창을 표시함
                  <form
                    className={styles.replyEditor}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleSubmitEditReply();
                    }}
                  >
                    <textarea
                      id={`edit-reply-${review.reviewId}`}
                      aria-label="작가 답글 수정"
                      aria-describedby={`edit-reply-count-${review.reviewId}`}
                      className={styles.replyTextarea}
                      value={replyComment}
                      onChange={(event) => setReplyComment(event.target.value)}
                      placeholder="답글 내용을 입력해 주세요."
                      maxLength={1000}
                      rows={3}
                      disabled={isSavingReply}
                    />

                    {/* 답글 수정 취소 및 완료 버튼을 표시함 */}
                    <div className={styles.replyEditorFooter}>
                      <p
                        id={`edit-reply-count-${review.reviewId}`}
                        className={styles.replyCount}
                      >
                        {replyComment.length} / 1000
                      </p>
                      <div className={styles.replyEditorButtons}>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleCancelReply}
                          disabled={isSavingReply}
                        >
                          취소
                        </Button>

                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          disabled={isSavingReply || !replyComment.trim()}
                        >
                          {isSavingReply ? '수정 중...' : '수정 완료'}
                        </Button>
                      </div>
                    </div>
                  </form>
                ) : (
                  // 등록된 답글은 기존 회색 박스를 유지함
                  <div className={styles.reply}>
                    <div className={styles.replyMeta}>
                      {/* 답글 제목과 작성일을 왼쪽에 표시함 */}
                      <div className={styles.replyMetaInfo}>
                        <strong className={styles.replyTitle}>작가 답글</strong>

                        <time
                          dateTime={review.reply.createdAt}
                          className={styles.replyDate}
                        >
                          {formatRelativeTime(review.reply.createdAt)}
                        </time>
                      </div>

                      {/* 작가 본인에게만 수정 및 삭제 버튼을 표시함 */}
                      {isSelf && (onUpdateReply || onDeleteReply) && (
                        <div className={styles.replyHeaderActions}>
                          {onUpdateReply && (
                            <button
                              type="button"
                              className={styles.replyTextButton}
                              onClick={() =>
                                handleStartEditReply(
                                  review.reviewId,
                                  review.reply?.comment ?? '',
                                )
                              }
                              disabled={isSavingReply}
                            >
                              수정
                            </button>
                          )}

                          {onDeleteReply && (
                            <button
                              type="button"
                              className={styles.replyTextButton}
                              onClick={() =>
                                handleRequestDeleteReply(review.reviewId)
                              }
                              disabled={isSavingReply}
                            >
                              삭제
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 기존 답글 내용을 표시함 */}
                    <p className={styles.replyComment}>
                      {review.reply.comment}
                    </p>
                  </div>
                ))}

              {/* 작가 본인이고 답글이 없는 리뷰에만 작성 기능을 제공함 */}
              {isSelf && !review.reply && onCreateReply && (
                <div className={styles.replyActionArea}>
                  {replyReviewId === review.reviewId ? (
                    // 답글 작성 중에는 입력 영역을 표시함
                    <form
                      className={styles.replyEditor}
                      onSubmit={(event) => {
                        event.preventDefault();
                        void handleSubmitReply();
                      }}
                    >
                      {/* 별도 제목 없이 답글 입력창만 표시함 */}
                      <textarea
                        id={`reply-${review.reviewId}`}
                        aria-label="작가 답글 작성"
                        aria-describedby={`reply-count-${review.reviewId}`}
                        className={styles.replyTextarea}
                        value={replyComment}
                        onChange={(event) =>
                          setReplyComment(event.target.value)
                        }
                        placeholder="리뷰에 대한 답글을 작성해 주세요."
                        maxLength={1000}
                        rows={3}
                        disabled={isSavingReply}
                      />

                      {/* 입력창 오른쪽 하단에 취소 및 등록 버튼을 표시함 */}
                      <div className={styles.replyEditorFooter}>
                        <p
                          id={`reply-count-${review.reviewId}`}
                          className={styles.replyCount}
                        >
                          {replyComment.length} / 1000
                        </p>
                        <div className={styles.replyEditorButtons}>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleCancelReply}
                            disabled={isSavingReply}
                          >
                            취소
                          </Button>

                          <Button
                            type="submit"
                            variant="primary"
                            size="sm"
                            disabled={isSavingReply || !replyComment.trim()}
                          >
                            {isSavingReply ? '등록 중...' : '등록'}
                          </Button>
                        </div>
                      </div>
                    </form>
                  ) : (
                    // 답글을 작성하지 않은 경우 작성 버튼을 표시함
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleStartReply(review.reviewId)}
                      disabled={isSavingReply}
                    >
                      답글 작성
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* 리뷰가 있는 경우 페이지네이션 표시 */}
      {!isLoadingReviews && currentReviews.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={handlePageChange}
          className={styles.pagination}
          aria-label="작가 리뷰 페이지 이동"
        />
      )}

      {/* 답글 삭제 확인창 (리뷰 삭제 확인창과 같은 형태) */}
      <Modal
        open={deletingReplyReviewId !== null}
        onClose={handleCloseDeleteReply}
        closeOnEscape={!isSavingReply}
        closeOnBackdrop={!isSavingReply}
        variant="confirm"
        title="답글을 삭제하시겠어요?"
        description="삭제한 답글은 복구할 수 없어요."
        className={styles.confirm}
        footer={
          <>
            <Button
              variant="outline"
              disabled={isSavingReply}
              onClick={handleCloseDeleteReply}
            >
              취소
            </Button>
            <Button
              variant="danger"
              disabled={isSavingReply}
              onClick={() => void handleDeleteReply()}
            >
              삭제
            </Button>
          </>
        }
      />
    </section>
  );
}
