import { useEffect } from 'react';

// 저장하지 않은 변경 사항이 있을 때 새로고침·탭 닫기 전에 브라우저 기본 확인 창을 띄움
// 문구는 브라우저가 정하며, 모바일 브라우저는 대부분 확인 창을 띄우지 않음 (PC 대상)
// 사이트 안 링크 이동과 뒤로가기는 막지 않음
export function useBeforeUnloadWarning(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();

      // 이전 버전 크롬·사파리는 returnValue를 설정해야 확인 창을 띄움
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [enabled]);
}
