'use client';

import { useId, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Category, Style } from '@snappick/shared';
import Chip from '@/components/ui/Chip';
import { CategoryLabel, StyleLabel } from '@/constants/enum-labels';
import styles from './PhotoMetadataForm.module.css';

//시안 순서
const CATEGORY_ORDER: Category[] = [
  Category.WEDDING,
  Category.FRIENDS,
  Category.COUPLE,
  Category.FAMILY,
  Category.PROFILE,
  Category.GRADUATION,
  Category.EVENT,
  Category.PET,
  Category.ETC,
];

const STYLE_ORDER: Style[] = [
  Style.NATURAL,
  Style.BRIGHT,
  Style.FILM,
  Style.VINTAGE,
  Style.MONOCHROME,
  Style.CINEMATIC,
  Style.DREAMY,
  Style.MINIMAL,
];

//서버 규칙과 같은 값 (photo-info.ts)
export const MAX_STYLES = 3;
export const MAX_KEYWORDS = 5;
export const MAX_KEYWORD_LENGTH = 10; //String.length 기준
export const MAX_DESCRIPTION_LENGTH = 50;

type PhotoMetadataFormProps = {
  categories: Category[];
  onToggleCategory: (category: Category) => void;
  styles: Style[];
  onToggleStyle: (style: Style) => void;
  keywords: string[];
  //키워드 추가
  onKeywordSubmit: (keyword: string) => boolean;
  onKeywordRemove: (keyword: string) => void;
  //입력 중인 키워드를 고치면 이전 오류 문구를 지움
  onKeywordEdit: () => void;
  keywordError: string | null;
  description: string;
  onDescriptionChange: (description: string) => void;
};

//오른쪽 정보 입력 폼 (카테고리 필수 / 스타일 최대 3 / 키워드 최대 5 / 한 줄 설명)
export default function PhotoMetadataForm({
  categories,
  onToggleCategory,
  styles: selectedStyles,
  onToggleStyle,
  keywords,
  onKeywordSubmit,
  onKeywordRemove,
  onKeywordEdit,
  keywordError,
  description,
  onDescriptionChange,
}: PhotoMetadataFormProps) {
  const id = useId();
  //입력 중인 키워드
  const [draft, setDraft] = useState('');
  const styleFull = selectedStyles.length >= MAX_STYLES;

  const submitDraft = () => {
    if (draft === '') return;
    if (onKeywordSubmit(draft)) setDraft('');
  };

  const handleKeywordKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    //한글 조합 중 Enter 무시
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      submitDraft();
    }
    //빈 입력창 Backspace: 마지막 키워드 빼기
    if (event.key === 'Backspace' && draft === '' && keywords.length > 0) {
      onKeywordRemove(keywords[keywords.length - 1]);
    }
  };

  return (
    <div className={styles.form}>
      <div
        className={styles.field}
        role="group"
        aria-labelledby={`${id}-category`}
      >
        <p id={`${id}-category`} className={styles.label}>
          <span>
            촬영 카테고리{' '}
            <span className={styles.required} aria-label="필수">
              *
            </span>
          </span>
          <span className={styles.meta}>여러 개 선택 가능</span>
        </p>
        <div className={styles.chips}>
          {CATEGORY_ORDER.map((category) => (
            <Chip
              key={category}
              aria-pressed={categories.includes(category)}
              onClick={() => onToggleCategory(category)}
            >
              {CategoryLabel[category]}
            </Chip>
          ))}
        </div>
      </div>

      <div
        className={styles.field}
        role="group"
        aria-labelledby={`${id}-style`}
      >
        <p id={`${id}-style`} className={styles.label}>
          스타일 태그
          <span className={styles.meta}>
            최대 {MAX_STYLES}개 · {selectedStyles.length}/{MAX_STYLES}
          </span>
        </p>
        <div className={styles.chips}>
          {STYLE_ORDER.map((style) => {
            const selected = selectedStyles.includes(style);
            return (
              <Chip
                key={style}
                aria-pressed={selected}
                //3개 고르면 나머지 막기
                disabled={styleFull && !selected}
                onClick={() => onToggleStyle(style)}
              >
                #{StyleLabel[style]}
              </Chip>
            );
          })}
        </div>
      </div>

      <div className={styles.field}>
        <label
          className={`${styles.label} ${styles.labelStacked}`}
          htmlFor={`${id}-keyword`}
        >
          자유 키워드
          <span className={styles.meta}>
            최대 {MAX_KEYWORDS}개 · 키워드당 {MAX_KEYWORD_LENGTH}자 · 띄어쓰기
            없이
          </span>
        </label>
        <div
          className={styles.keywordBox}
          data-error={keywordError ? true : undefined}
        >
          {keywords.map((keyword) => (
            <span key={keyword} className={styles.keyword}>
              {keyword}
              <button
                type="button"
                className={styles.keywordRemove}
                aria-label={`${keyword} 키워드 빼기`}
                onClick={() => onKeywordRemove(keyword)}
              >
                <span aria-hidden="true">✕</span>
              </button>
            </span>
          ))}
          {keywords.length < MAX_KEYWORDS && (
            <input
              id={`${id}-keyword`}
              className={styles.keywordInput}
              value={draft}
              placeholder={keywords.length === 0 ? '입력 후 Enter' : undefined}
              aria-invalid={keywordError ? true : undefined}
              aria-describedby={
                keywordError ? `${id}-keyword-error` : undefined
              }
              onChange={(e) => {
                setDraft(e.target.value);
                //띄어쓰기를 지우거나 모두 지우는 등 입력을 고치면 오류 문구를 숨김 (Enter로 추가할 때 다시 검사)
                if (keywordError) onKeywordEdit();
              }}
              onKeyDown={handleKeywordKeyDown}
            />
          )}
        </div>
        {keywordError && (
          <p id={`${id}-keyword-error`} className={styles.error} role="alert">
            {keywordError}
          </p>
        )}
      </div>

      <div className={styles.descriptionField}>
        <label className={styles.label} htmlFor={`${id}-description`}>
          한 줄 설명
          {/* 다른 라벨의 개수 표시처럼 입력한 글자 수를 표시함 (읽기 이름에는 넣지 않음) */}
          <span className={styles.meta} aria-hidden="true">
            {description.length}/{MAX_DESCRIPTION_LENGTH}
          </span>
        </label>
        <input
          id={`${id}-description`}
          className={styles.textInput}
          value={description}
          maxLength={MAX_DESCRIPTION_LENGTH}
          placeholder="사진을 한 줄로 소개해 주세요"
          onChange={(e) => {
            // 한글 조합 중에는 maxLength가 잠시 적용되지 않아 51번째 글자가 보였다 사라지므로
            // 입력할 때마다 최대 길이로 잘라 입력란에 바로 반영함
            const input = e.currentTarget;
            const value = input.value.slice(0, MAX_DESCRIPTION_LENGTH);
            if (input.value !== value) input.value = value;
            onDescriptionChange(value);
          }}
        />
      </div>
    </div>
  );
}
