'use client';

import { useState } from 'react';
import Image from 'next/image';
import styles from './Avatar.module.css';

//프로필 아바타 (시안 Avatar)
//크기 이름 → 지름·글자 크기 → 이미지 없음 · 로드 실패면 닉네임 첫 글자
//ring: 사진 위에 올라가는 24px (흰 테두리 1.5 안쪽)
//alt: 아바타가 주된 내용일 때만 (없으면 옆 닉네임이 있는 장식으로 숨김)

const AVATAR_SIZES = {
  xs: { diameter: 24, fontSize: 10 },
  sm: { diameter: 32, fontSize: 13 },
  md: { diameter: 40, fontSize: 16 },
  lg: { diameter: 48, fontSize: 18 },
  xl: { diameter: 96, fontSize: 38 },
  xxl: { diameter: 160, fontSize: 56 },
} as const;

export type AvatarSize = keyof typeof AVATAR_SIZES;

export default function Avatar({
  src,
  nickname,
  size = 'md',
  ring = false,
  alt,
  className,
}: {
  src: string | null;
  nickname: string | null;
  size?: AvatarSize;
  ring?: boolean;
  alt?: string;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src && failedSrc !== src);
  const initial = nickname?.trim().charAt(0) ?? '';
  const { diameter, fontSize } = AVATAR_SIZES[size];

  //접근성 (alt가 있으면 이미지로 읽힘)
  const a11y = alt
    ? { role: 'img', 'aria-label': alt }
    : { 'aria-hidden': true };

  return (
    <span
      {...a11y}
      className={[styles.avatar, className].filter(Boolean).join(' ')}
      style={{ width: diameter, height: diameter, fontSize }}
      data-fallback={!showImage && Boolean(initial)}
      data-ring={ring || undefined}
    >
      {src && showImage ? (
        <Image
          src={src}
          alt=""
          fill
          sizes={`${diameter}px`}
          unoptimized
          onError={() => setFailedSrc(src)}
        />
      ) : (
        initial
      )}
    </span>
  );
}
