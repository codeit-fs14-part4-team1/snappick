-- pgvector: 피드 유사도를 DB에서 C로 계산한다 (unnest 내적 대비 약 10배, 저장 크기 절반)
-- 확장은 슈퍼유저만 만들 수 있다. 로컬은 개발 DB와 template1(테스트 DB · shadow DB용)에 미리 만들어 둔다
-- 이미 있으면 앱 계정으로도 건너뛴다
CREATE EXTENSION IF NOT EXISTS vector;

-- embedding(float8[])에서 자동으로 만드는 생성 컬럼. 캡션 · 취향 코드는 embedding만 쓰고, 이 컬럼은 피드 계산 SQL만 읽는다
-- 임베딩 전(빈 배열)이거나 128차원이 아니면 null
ALTER TABLE "photo_features" ADD COLUMN "embedding_vec" vector(128)
  GENERATED ALWAYS AS (
    CASE WHEN cardinality("embedding") = 128 THEN "embedding"::vector(128) END
  ) STORED;
