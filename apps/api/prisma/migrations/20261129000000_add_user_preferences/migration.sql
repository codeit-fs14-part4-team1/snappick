-- 사용자 취향 (추천 피드 ① 유사도의 h)
-- user_features(사용자 1명 = 1벡터, 채우는 코드 없어 비어 있음)를 지우고
-- user_preferences(한 번 만들 때 1~2행 세트, 최신 · 직전 세트 보관) + user_preference_states(생성 상태 · 비용 상한)로 바꾼다
-- photo_features에 look 1~3순위 추가 (사용자 취향 글과 같은 17칸 + summary 형식으로 임베딩)

-- CreateEnum
CREATE TYPE "PreferenceMethod" AS ENUM ('LLM', 'MEAN');

-- AlterTable
ALTER TABLE "photo_features" ADD COLUMN     "look" TEXT,
ADD COLUMN     "look_2" TEXT,
ADD COLUMN     "look_3" TEXT;

-- DropForeignKey
ALTER TABLE "user_features" DROP CONSTRAINT "user_features_user_id_fkey";

-- DropTable
DROP TABLE "user_features";

-- CreateTable
CREATE TABLE "user_preferences" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "version" TIMESTAMP(3) NOT NULL,
    "side" INTEGER NOT NULL,
    "method" "PreferenceMethod" NOT NULL,
    "subject" TEXT,
    "place" TEXT,
    "time" TEXT,
    "weather" TEXT,
    "light_source" TEXT,
    "light_direction" TEXT,
    "exposure" TEXT,
    "color" TEXT,
    "shot_size" TEXT,
    "angle" TEXT,
    "people_count" TEXT,
    "pose" TEXT,
    "gaze" TEXT,
    "mood" TEXT,
    "look" TEXT,
    "look_2" TEXT,
    "look_3" TEXT,
    "summary" TEXT,
    "embedding" DOUBLE PRECISION[],
    "embedding_model" TEXT NOT NULL,
    "model" TEXT,
    "prompt_version" TEXT,
    "source_interaction_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_preference_states" (
    "user_id" UUID NOT NULL,
    "build_date" DATE,
    "build_count" INTEGER NOT NULL DEFAULT 0,
    "building_since" TIMESTAMP(3),
    "last_attempt_result" "FeatureAnalysisResult",
    "last_attempt_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_preference_states_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_user_id_version_side_key" ON "user_preferences"("user_id", "version", "side");

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_preference_states" ADD CONSTRAINT "user_preference_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
