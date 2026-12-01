import type {
  SocialAuthIntent,
  SocialLinkIntent,
  SocialProvider,
} from './types';

// 소셜 회원가입, 로그인 및 계정 연동 목적을 통합함
type SocialAuthRequestIntent = SocialAuthIntent | SocialLinkIntent;

// 소셜 인증 요청 중 임시로 저장할 데이터 타입 정의
type PendingSocialAuth = SocialAuthRequestIntent & {
  provider: SocialProvider;
  state: string;
  redirectUri: string;
  createdAt: number;

  // 새 창에서 진행한 인증이면 원래 창을 찾기 위한 ID (만료 후 다시 시작해도 유지함)
  popupId?: string;
};

// 요청 정보가 유효 시간을 넘겨 만료된 경우, 같은 목적으로 다시 인증을 시작할 수 있도록 원래 요청을 담음
export class SocialAuthExpiredError extends Error {
  readonly provider: SocialProvider;
  readonly intent: SocialAuthRequestIntent;
  readonly popupId: string | undefined;

  constructor(pendingAuth: PendingSocialAuth) {
    super('소셜 인증 요청이 만료되었어요. 다시 시도해 주세요.');
    this.name = 'SocialAuthExpiredError';
    this.provider = pendingAuth.provider;
    this.intent = toIntent(pendingAuth);
    this.popupId = pendingAuth.popupId;
  }
}

// 저장된 요청 정보에서 인증 목적만 꺼냄 (state 등 요청 정보는 다시 시작할 때 새로 만듦)
function toIntent(pendingAuth: PendingSocialAuth): SocialAuthRequestIntent {
  if (pendingAuth.mode === 'signup') {
    return { mode: 'signup', accountType: pendingAuth.accountType };
  }

  if (pendingAuth.mode === 'link') {
    return { mode: 'link', accountId: pendingAuth.accountId };
  }

  return { mode: 'login' };
}

// 소셜 인증 요청 정보의 저장 키 및 유효 시간 정의
const SOCIAL_AUTH_STORAGE_KEY = 'snappick:social-auth';
const PENDING_AUTH_KEY_PREFIX = `${SOCIAL_AUTH_STORAGE_KEY}:`;
const SOCIAL_AUTH_TTL_MS = 10 * 60 * 1000;
// 만료된 콜백의 재시작을 위해 요청 정보를 하루 동안 보관함
const POPUP_REQUEST_RETENTION_MS = 24 * 60 * 60 * 1000;

// 새 창 인증 설정: 창 이름(같은 창 재사용), 크기, 결과를 원래 창에 알리는 채널
// 구글 등 제공자 화면을 거치면 보안 정책(COOP)으로 window.opener가 끊길 수 있어 같은 출처의 BroadcastChannel을 사용함
export const SOCIAL_AUTH_POPUP_NAME = 'snappick-social-auth';
const SOCIAL_AUTH_POPUP_WIDTH = 500;
const SOCIAL_AUTH_POPUP_HEIGHT = 700;
const SOCIAL_AUTH_CHANNEL = 'snappick:social-auth-result';

// 새 창에서 원래 창으로 보내는 인증 결과
// useReturnPath: 로그인 후 돌아갈 화면은 원래 창의 sessionStorage에 있어 원래 창에서 꺼냄
// 토스트보다 눈에 띄게 알려야 하는 오류는 모달 제목과 다음 행동(버튼)을 함께 보냄 (예: 가입되지 않은 계정)
export type SocialAuthNotice = {
  title: string;
  action: { href: string; label: string };
};

export type SocialAuthPopupResult =
  | { status: 'success'; href: string; useReturnPath?: boolean }
  | { status: 'error'; message: string; notice?: SocialAuthNotice };

type SocialAuthPopupMessage = SocialAuthPopupResult & { popupId: string };

// 이 창에서 연 새 창의 ID (다른 탭의 결과에는 반응하지 않도록 비교함)
let activePopupId: string | null = null;
let popupWindowName: string | undefined;

// 소셜 서비스별 인증 URL 및 환경 변수 정의
const SOCIAL_AUTH_CONFIG = {
  KAKAO: {
    authorizeUrl: 'https://kauth.kakao.com/oauth/authorize',
    clientId: process.env.NEXT_PUBLIC_KAKAO_REST_API_KEY,
    redirectUri: process.env.NEXT_PUBLIC_KAKAO_REDIRECT_URI,
  },
  NAVER: {
    authorizeUrl: 'https://nid.naver.com/oauth2.0/authorize',
    clientId: process.env.NEXT_PUBLIC_NAVER_CLIENT_ID,
    redirectUri: process.env.NEXT_PUBLIC_NAVER_REDIRECT_URI,
  },
  GOOGLE: {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    clientId: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
    redirectUri: process.env.NEXT_PUBLIC_GOOGLE_REDIRECT_URI,
  },
};

// 등록된 콜백 주소가 현재 서비스에서 사용할 수 있는 주소인지 확인함
function getRedirectUri(provider: SocialProvider): string {
  const redirectUri = SOCIAL_AUTH_CONFIG[provider].redirectUri?.trim();

  if (!redirectUri) {
    throw new Error('소셜 로그인 콜백 주소가 설정되지 않았어요.');
  }

  const url = new URL(redirectUri);

  if (url.origin !== window.location.origin || url.search || url.hash) {
    throw new Error('소셜 로그인 콜백 주소가 올바르지 않아요.');
  }

  // 서로 다른 소셜 서비스에서 동일한 콜백 주소를 사용하지 않도록 함
  const isDuplicated = Object.entries(SOCIAL_AUTH_CONFIG).some(
    ([key, config]) =>
      key !== provider && config.redirectUri?.trim() === redirectUri,
  );

  if (isDuplicated) {
    throw new Error('소셜 서비스별 콜백 주소를 확인해 주세요.');
  }

  return redirectUri;
}

// 브라우저에 저장된 소셜 인증 요청 정보의 유효성을 확인함
function isPendingSocialAuth(value: unknown): value is PendingSocialAuth {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const data = value as Record<string, unknown>;

  return (
    (data.provider === 'KAKAO' ||
      data.provider === 'NAVER' ||
      data.provider === 'GOOGLE') &&
    typeof data.state === 'string' &&
    data.state.length > 0 &&
    typeof data.redirectUri === 'string' &&
    typeof data.createdAt === 'number' &&
    Number.isFinite(data.createdAt) &&
    (data.popupId === undefined || typeof data.popupId === 'string') &&
    (data.mode === 'login' ||
      (data.mode === 'signup' &&
        (data.accountType === 'USER' || data.accountType === 'PHOTOGRAPHER')) ||
      (data.mode === 'link' &&
        typeof data.accountId === 'string' &&
        data.accountId.trim().length > 0))
  );
}

// 요청 정보를 저장함 (새 창 인증은 창 사이에 sessionStorage가 복사되지 않는 브라우저가 있어 localStorage 사용)
function savePendingAuth(pendingAuth: PendingSocialAuth) {
  const storage = pendingAuth.popupId ? localStorage : sessionStorage;
  storage.setItem(
    getPendingAuthKey(pendingAuth.state),
    JSON.stringify(pendingAuth),
  );
}

function getPendingAuthKey(state: string) {
  return `${PENDING_AUTH_KEY_PREFIX}${state}`;
}

function clearOldPopupRequests() {
  const cutoff = Date.now() - POPUP_REQUEST_RETENTION_MS;
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(PENDING_AUTH_KEY_PREFIX)) continue;

    const value = localStorage.getItem(key);
    if (value === null) continue;

    let request: unknown;
    try {
      request = JSON.parse(value);
    } catch {
      localStorage.removeItem(key);
      continue;
    }

    if (!isPendingSocialAuth(request) || request.createdAt < cutoff) {
      localStorage.removeItem(key);
    }
  }
}

// 현재 화면 가운데에 새 창을 열 위치와 크기
function getPopupFeatures(): string {
  const left = Math.max(
    0,
    window.screenX + (window.outerWidth - SOCIAL_AUTH_POPUP_WIDTH) / 2,
  );
  const top = Math.max(
    0,
    window.screenY + (window.outerHeight - SOCIAL_AUTH_POPUP_HEIGHT) / 2,
  );

  return [
    'popup',
    `width=${SOCIAL_AUTH_POPUP_WIDTH}`,
    `height=${SOCIAL_AUTH_POPUP_HEIGHT}`,
    `left=${Math.round(left)}`,
    `top=${Math.round(top)}`,
  ].join(',');
}

type StartSocialAuthOptions = {
  // popup: 새 창에서 진행 (기본값), current: 지금 창에서 이동
  target?: 'popup' | 'current';

  // 새 창 안에서 만료 후 다시 시작할 때 원래 창의 ID를 유지함
  popupId?: string;
};

// 소셜 회원가입, 로그인 또는 계정 연동을 시작함
// 새 창을 열었으면 'popup', 새 창이 막혀 지금 창에서 이동하면 'redirect'를 반환함
export function startSocialAuth(
  provider: SocialProvider,
  intent: SocialAuthRequestIntent,
  options: StartSocialAuthOptions = {},
): 'popup' | 'redirect' {
  // 계정 연동 요청에는 연동을 시작한 계정 정보가 필요함
  if (intent.mode === 'link' && !intent.accountId.trim()) {
    throw new Error('연동할 계정 정보를 확인하지 못했어요.');
  }

  const config = SOCIAL_AUTH_CONFIG[provider];
  const clientId = config.clientId?.trim();

  if (!clientId) {
    throw new Error('소셜 로그인 설정을 확인해 주세요.');
  }

  const redirectUri = getRedirectUri(provider);

  // 인증 요청 위조 방지를 위해 요청마다 고유한 state를 생성함
  const state = window.crypto.randomUUID();
  const target = options.target ?? 'popup';

  const pendingAuth: PendingSocialAuth = {
    ...intent,
    provider,
    state,
    redirectUri,
    createdAt: Date.now(),
    popupId:
      options.popupId ??
      (target === 'popup' ? window.crypto.randomUUID() : undefined),
  };

  // 소셜 서비스별 인가 코드 요청 URL을 생성함
  const authorizeUrl = new URL(config.authorizeUrl);

  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('client_id', clientId);
  authorizeUrl.searchParams.set('redirect_uri', redirectUri);
  authorizeUrl.searchParams.set('state', state);

  // 구글은 사용자 식별 정보 및 이메일 조회 권한만 요청함
  if (provider === 'GOOGLE') {
    authorizeUrl.searchParams.set('scope', 'openid email');
  }

  // 소셜 인증 페이지에서 돌아온 후에도 기존 인증 목적을 유지함
  clearOldPopupRequests();
  savePendingAuth(pendingAuth);

  if (target === 'popup' && pendingAuth.popupId) {
    // 같은 탭에서는 팝업을 재사용하되 다른 탭의 팝업은 건드리지 않음
    popupWindowName ??= `${SOCIAL_AUTH_POPUP_NAME}-${pendingAuth.popupId}`;
    // 클릭 직후 동기적으로 열어야 팝업 차단을 피할 수 있음
    const popup = window.open(
      authorizeUrl.toString(),
      popupWindowName,
      getPopupFeatures(),
    );

    if (popup) {
      activePopupId = pendingAuth.popupId;
      popup.focus();
      return 'popup';
    }

    // 새 창이 차단되면 지금 창에서 진행함
    localStorage.removeItem(getPendingAuthKey(state));
    savePendingAuth({ ...pendingAuth, popupId: undefined });
  }

  window.location.assign(authorizeUrl.toString());
  return 'redirect';
}

// 새 창에서 인증을 마친 결과를 원래 창에 알림
export function notifySocialAuthOpener(
  popupId: string,
  result: SocialAuthPopupResult,
) {
  const channel = new BroadcastChannel(SOCIAL_AUTH_CHANNEL);
  const message: SocialAuthPopupMessage = { ...result, popupId };
  channel.postMessage(message);
  channel.close();
}

// 원래 창에서 이 창이 연 새 창의 인증 결과를 받음
export function subscribeSocialAuthResult(
  onResult: (result: SocialAuthPopupResult) => void,
): () => void {
  const channel = new BroadcastChannel(SOCIAL_AUTH_CHANNEL);

  channel.onmessage = (event: MessageEvent<SocialAuthPopupMessage>) => {
    const message = event.data;
    if (!message || !activePopupId || message.popupId !== activePopupId) {
      return;
    }

    activePopupId = null;
    onResult(
      message.status === 'success'
        ? {
            status: 'success',
            href: message.href,
            useReturnPath: message.useReturnPath,
          }
        : {
            status: 'error',
            message: message.message,
            // 모달로 알릴 오류(가입되지 않은 계정 등)는 제목과 다음 행동도 함께 넘김
            ...(message.notice && { notice: message.notice }),
          },
    );
  };

  return () => channel.close();
}

// 콜백에서 전달받은 state와 기존 인증 요청 정보를 검증함
export function consumeSocialAuth(returnedState: string): PendingSocialAuth {
  const storageKey = getPendingAuthKey(returnedState);
  const sessionAuth = sessionStorage.getItem(storageKey);
  const storage = sessionAuth === null ? localStorage : sessionStorage;
  const storedAuth = sessionAuth ?? storage.getItem(storageKey);

  if (!storedAuth) {
    throw new Error('소셜 인증 요청 정보가 없어요. 다시 시도해 주세요.');
  }

  let pendingAuth: unknown;

  try {
    pendingAuth = JSON.parse(storedAuth);
  } catch {
    storage.removeItem(storageKey);
    throw new Error('소셜 인증 요청 정보가 올바르지 않아요.');
  }

  if (!isPendingSocialAuth(pendingAuth) || pendingAuth.createdAt > Date.now()) {
    storage.removeItem(storageKey);
    throw new Error('소셜 인증 요청 정보가 올바르지 않아요.');
  }

  if (pendingAuth.state !== returnedState) {
    throw new Error('소셜 인증 요청을 확인하지 못했어요.');
  }

  const redirectUri = getRedirectUri(pendingAuth.provider);
  const callbackUrl = new URL(redirectUri);

  // 최초 인증 요청과 실제 콜백 주소가 일치하는지 확인함
  if (
    pendingAuth.redirectUri !== redirectUri ||
    callbackUrl.origin !== window.location.origin ||
    callbackUrl.pathname !== window.location.pathname
  ) {
    throw new Error('소셜 로그인 콜백 주소가 일치하지 않아요.');
  }

  // 동일한 인증 요청 정보가 재사용되지 않도록 검증 후 제거함
  storage.removeItem(storageKey);

  // 검증된 요청이 만료된 경우 원래 인증 목적을 복원할 수 있도록 전달함
  if (Date.now() - pendingAuth.createdAt > SOCIAL_AUTH_TTL_MS) {
    throw new SocialAuthExpiredError(pendingAuth);
  }

  return pendingAuth;
}
