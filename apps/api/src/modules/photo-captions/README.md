# 사진 캡션 · 벡터 (photo_features 채우기)

작가가 사진을 올리면 LLM이 캡션 v17을 적고, 캡션 JSON 글을 임베딩해 `photo_features`에 저장하는 모듈이에요. 사용자 취향(`user-preferences`)은 이 행을 읽어 사진 벡터와 비교해요.

## 흐름

1. `uploads.service.ts`가 사진 등록을 끝낸 뒤 `kickPhotoCaptionWorker()`를 불러요. 응답은 기다리지 않아요.
2. `photo-caption.service.ts`가 벡터가 없는 사진을 골라 처리해요.
3. 사진을 긴 변 1024px로 줄여 캡션을 받아요 (`gpt-6-luna`, reasoning none, detail high).
4. 캡션을 `toEmbeddingText`(사용자 취향과 같은 함수)로 JSON 한 줄로 만들어요.
5. `text-embedding-3-small` 128차원으로 임베딩해 `photo_features`에 저장해요.
6. `server.ts`가 5분마다 같은 처리기를 돌려, 놓친 사진과 실패한 사진을 다시 처리해요.

## 처리할 사진

`photo_features.embedding`이 비어 있는 사진만 처리해요. 시드나 배치로 벡터가 있는 행은 건드리지 않아요.

| 경우                                                            | 처리                                      |
| --------------------------------------------------------------- | ----------------------------------------- |
| `photo_features` 행이 없음 (새 사진)                            | 바로 처리                                 |
| 처리 중 표시(`last_attempt_result` 비어 있음)가 15분보다 오래됨 | 서버가 중간에 꺼진 것으로 보고 다시 처리  |
| `INVALID`, `ERROR`로 실패                                       | 1시간마다 다시 시도, 첫 시도부터 하루까지 |
| `REFUSED`                                                       | 다시 시도하지 않음                        |

- 기존 테이블에 시도 횟수 칸이 없어서, 재시도 간격(1시간)과 기간(하루, `photo_features.created_at` 기준)으로 비용을 막아요. 한 사진은 최대 약 24번 시도해요.
- 하루가 지나도 실패한 사진을 다시 돌리려면 그 행을 지우고 `captions:backfill`을 실행해요.
- 캡션은 받자마자 저장해요. 임베딩만 실패하면 다음 시도에서 캡션을 다시 받지 않아요.
- 실패해도 마지막으로 성공한 캡션 칸은 지우지 않고 `last_attempt_result`만 바꿔요.
- 캡션 칸이 다 있고 `prompt_version`이 `caption-v17-short`이면 캡션은 다시 받지 않고 임베딩만 해요.
- `cluster_id`와 `photographer_features`는 이 모듈에서 채우지 않아요.

## 파일

| 파일                       | 하는 일                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `photo-caption.config.ts`  | 모델, 재시도 간격, 묶음 크기, 켜는 스위치                                                |
| `photo-caption-prompt.ts`  | 캡션 프롬프트 v17-short, 응답 스키마 (칸과 코드는 `user-preference.config.ts`의 것을 씀) |
| `photo-caption-ai.ts`      | 캡션 요청, 임베딩 요청                                                                   |
| `photo-image.ts`           | 저장소나 목데이터 폴더에서 사진을 읽어 줄임                                              |
| `photo-caption.service.ts` | 처리할 사진 고르기, 저장                                                                 |
| `photo-caption.jobs.ts`    | 업로드 직후 처리, 겹쳐 돌지 않게 막기                                                    |

## 켜기

기본은 꺼져 있어요. 배포만으로 API 비용이 나가지 않게 하려고 `USER_PREFERENCE_ENABLED`와 같은 방식으로 했어요.

| 변수                    | 기본값            | 설명                                   |
| ----------------------- | ----------------- | -------------------------------------- |
| `PHOTO_CAPTION_ENABLED` | 없음              | `true`일 때만 캡션 · 임베딩을 만들어요 |
| `OPENAI_API_KEY`        | 없음              | 없으면 만들지 않아요                   |
| `PHOTO_CAPTION_MODEL`   | `gpt-6-luna`      | 캡션 모델                              |
| `MOCK_PHOTO_DIR`        | `apps/web/public` | 목데이터 사진(`/mock/...`) 위치        |

서버 없이 한 번에 채우려면 아래 명령을 써요. 중간에 멈춰도 다시 실행하면 이어서 해요.

```bash
PHOTO_CAPTION_ENABLED=true pnpm --filter api captions:backfill
```

## 비용 (추정)

캡션은 장당 약 4,300토큰(입력 약 4,150, 출력 약 160), 임베딩은 장당 약 180토큰이에요. 목업 135장으로 잰 값이고, 같은 프롬프트를 쓰는 둘째 요청부터는 입력 중 약 2,450토큰이 캐시로 읽혀요.
