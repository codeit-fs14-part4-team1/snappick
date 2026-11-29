import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

// 저장하지 않은 변경 사항이 있을 때 사이트 안 링크 이동을 잠시 멈추고 확인 모달을 띄우기 위한 훅
// Next.js Link는 페이지를 새로 불러오지 않아 beforeunload가 발생하지 않으므로 클릭을 직접 가로챔
// 새 탭 열기, 다운로드, 외부 사이트 링크, 같은 주소 링크는 그대로 둠 (뒤로가기는 막지 않음)
export function useLinkLeaveConfirm(enabled: boolean) {
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const handleClick = (event: MouseEvent) => {
      // 왼쪽 클릭이 아니거나 보조 키를 누른 경우는 새 탭·새 창 열기이므로 막지 않음
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const anchor =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href]')
          : null;
      if (!anchor) return;

      const target = anchor.getAttribute('target');
      if ((target && target !== '_self') || anchor.hasAttribute('download')) {
        return;
      }

      const url = new URL(anchor.href, window.location.href);

      // 외부 사이트로 가는 링크는 페이지를 새로 불러오므로 beforeunload 확인 창에 맡김
      if (url.origin !== window.location.origin) return;

      // 같은 페이지 안의 이동(해시 이동 포함)은 변경 사항이 사라지지 않으므로 막지 않음
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        return;
      }

      // Link의 이동보다 먼저 실행되도록 capture 단계에서 막고 확인 모달을 띄움
      event.preventDefault();
      event.stopPropagation();
      setPendingHref(`${url.pathname}${url.search}${url.hash}`);
    };

    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, [enabled]);

  // 확인 모달에서 나가기를 선택하면 멈춰 둔 주소로 이동함
  const confirmLeave = useCallback(() => {
    if (pendingHref === null) return;
    setPendingHref(null);
    router.push(pendingHref);
  }, [pendingHref, router]);

  // 계속 수정을 선택하면 이동을 취소함
  const cancelLeave = useCallback(() => setPendingHref(null), []);

  return {
    isLeaveConfirmOpen: enabled && pendingHref !== null,
    confirmLeave,
    cancelLeave,
  };
}
