import type { Request } from 'express';
import { rateLimit, type RateLimitInfo } from 'express-rate-limit';

// 같은 이메일로 15분 동안 로그인에 5번 실패하면 남은 시간 동안 로그인 요청을 막는다
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;

// 이메일 로그인 요청의 이메일 (소문자·앞뒤 공백 제거, 로그인 처리와 같은 기준)
function getLoginEmail(req: Request): string | null {
  const body: unknown = req.body;
  if (typeof body !== 'object' || body === null) return null;

  const { provider, providerEmail } = body as Record<string, unknown>;
  if (provider !== 'BASIC' || typeof providerEmail !== 'string') return null;

  const email = providerEmail.trim().toLowerCase();
  return email || null;
}

function getLoginKey(req: Request) {
  return `login:${getLoginEmail(req)}`;
}

/**
 * 이메일 로그인 무차별 대입 방지 (AUTH-L2-12)
 * - IP가 아닌 이메일 기준으로 센다. 프록시 뒤에서는 trust proxy 설정 없이 IP를 믿을 수 없어서다
 * - 실패한 요청(4xx·5xx)만 센다. 로그인에 성공하면 그 요청은 횟수에서 빠진다
 * - 소셜 로그인 요청과 이메일이 없는 요청은 세지 않는다 (입력값 검증에서 400으로 끝남)
 * - 기록은 서버 메모리에 둔다. 서버를 여러 대로 늘리면 공용 저장소(Redis 등)로 바꿔야 한다
 */
export const loginRateLimit = rateLimit({
  windowMs: LOGIN_WINDOW_MS,
  limit: LOGIN_MAX_FAILURES,
  skipSuccessfulRequests: true,
  requestWasSuccessful: async (req, res): Promise<boolean> => {
    if (res.statusCode === 200) {
      await loginRateLimit.resetKey(getLoginKey(req));
      return false;
    }

    return res.statusCode !== 401;
  },
  skip: (req) => getLoginEmail(req) === null,
  keyGenerator: getLoginKey,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // IP를 쓰지 않으므로 프록시 헤더(X-Forwarded-For) 관련 검사는 끈다
  validate: { xForwardedForHeader: false },
  handler: (req, res) => {
    // express-rate-limit이 req.rateLimit에 남은 횟수·초기화 시각을 넣어 둔다
    const { rateLimit: info } = req as Request & { rateLimit?: RateLimitInfo };
    const resetTime = info?.resetTime;
    const retryAfterSeconds = resetTime
      ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
      : Math.ceil(LOGIN_WINDOW_MS / 1000);

    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      code: 'TOO_MANY_LOGIN_ATTEMPTS',
      message: '로그인 시도가 너무 많아요. 잠시 후 다시 시도해 주세요.',
      details: { retryAfterSeconds },
    });
  },
});
