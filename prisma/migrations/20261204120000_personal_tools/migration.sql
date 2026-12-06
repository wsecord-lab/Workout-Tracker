-- CreateEnum
CREATE TYPE "SessionKind" AS ENUM ('WEIGHTS', 'CARDIO');

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "personalTools" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "WorkoutSession" ADD COLUMN     "gymId" TEXT,
ADD COLUMN     "kind" "SessionKind" NOT NULL DEFAULT 'WEIGHTS',
ADD COLUMN     "plannedDate" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Gym" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Gym_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientExerciseSetting" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "exerciseKey" TEXT NOT NULL,
    "perGym" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientExerciseSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GymExerciseNote" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "exerciseKey" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GymExerciseNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardioEntry" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "activity" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "targetMinutes" DOUBLE PRECISION,
    "targetDistanceMi" DOUBLE PRECISION,
    "inclinePct" DOUBLE PRECISION,
    "speedMph" DOUBLE PRECISION,
    "level" DOUBLE PRECISION,
    "rounds" INTEGER,
    "workSeconds" INTEGER,
    "restSeconds" INTEGER,
    "workLevel" DOUBLE PRECISION,
    "restLevel" DOUBLE PRECISION,
    "roundsDone" INTEGER NOT NULL DEFAULT 0,
    "minutes" DOUBLE PRECISION,
    "distanceMi" DOUBLE PRECISION,
    "rpe" DOUBLE PRECISION,
    "notes" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardioEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Gym_clientId_idx" ON "Gym"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "Gym_clientId_name_key" ON "Gym"("clientId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ClientExerciseSetting_clientId_exerciseKey_key" ON "ClientExerciseSetting"("clientId", "exerciseKey");

-- CreateIndex
CREATE UNIQUE INDEX "GymExerciseNote_gymId_exerciseKey_key" ON "GymExerciseNote"("gymId", "exerciseKey");

-- CreateIndex
CREATE INDEX "CardioEntry_sessionId_orderIndex_idx" ON "CardioEntry"("sessionId", "orderIndex");

-- CreateIndex
CREATE INDEX "WorkoutSession_gymId_idx" ON "WorkoutSession"("gymId");

-- AddForeignKey
ALTER TABLE "Gym" ADD CONSTRAINT "Gym_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientExerciseSetting" ADD CONSTRAINT "ClientExerciseSetting_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GymExerciseNote" ADD CONSTRAINT "GymExerciseNote_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkoutSession" ADD CONSTRAINT "WorkoutSession_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardioEntry" ADD CONSTRAINT "CardioEntry_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WorkoutSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Data: turn personal tools on for Will's account ──────────────────────────
-- Only this one client. On any other database (local, preview) no row matches.
UPDATE "Client" SET "personalTools" = true WHERE "id" = 'cmouggase0001l404ehwy47vd';

-- ── Data: one-time exercise cleanup for personal-tools clients ───────────────
-- Every spelling of the same movement is renamed to one clean name, in their
-- own workouts only. The trainer's catalog is not touched. Keep in step with
-- MY_EXERCISE_GROUPS in src/lib/my-exercises.ts (a test checks).
UPDATE "Exercise" e
SET "name" = m.clean
FROM (VALUES
  ('ab crunch machine', 'Ab Crunch Machine'),
  ('ab machine', 'Ab Crunch Machine'),
  ('adductor machine', 'Adductor Machine'),
  ('back extension', 'Back Extension'),
  ('back squat', 'Back Squat'),
  ('barbell back squat', 'Back Squat'),
  ('barbell bench press', 'Barbell Bench Press'),
  ('barbell bicep curl', 'Barbell Curl'),
  ('barbell curl', 'Barbell Curl'),
  ('barbell curls', 'Barbell Curl'),
  ('barbell high bar squat', 'High Bar Squat'),
  ('barbell hip thrust', 'Hip Thrust'),
  ('barbell overhead press', 'Barbell Overhead Press'),
  ('barbell rdl', 'Barbell RDL'),
  ('barbell shoulder press', 'Barbell Overhead Press'),
  ('bench press', 'Barbell Bench Press'),
  ('bird dog', 'Bird Dogs'),
  ('bird dogs', 'Bird Dogs'),
  ('broad jump', 'Broad Jumps'),
  ('broad jumps', 'Broad Jumps'),
  ('bulgarian split squat', 'Bulgarian Split Squat'),
  ('bulgarian split squats', 'Bulgarian Split Squat'),
  ('cable bicep curl', 'Cable Bicep Curl'),
  ('cable bicep curls', 'Cable Bicep Curl'),
  ('cable face pulls', 'Cable Face Pulls'),
  ('cable overhead tricep extentions', 'Overhead Cable Tricep Extension'),
  ('cable pallof press', 'Pallof Press'),
  ('cable tricep', 'Tricep Pushdown'),
  ('cable tricep pushdown', 'Tricep Pushdown'),
  ('calf raise', 'Calf Raise'),
  ('chest fly machine', 'Pec Fly Machine'),
  ('db bench press', 'Dumbbell Bench Press'),
  ('db bicep curl', 'Dumbbell Bicep Curl'),
  ('db hammer curls', 'Dumbbell Hammer Curl'),
  ('db lateral raises', 'Dumbbell Lateral Raise'),
  ('db row', 'Single Arm Dumbbell Row'),
  ('db shoulder press', 'Dumbbell Shoulder Press'),
  ('db tricep kickbacks', 'Dumbbell Tricep Kickback'),
  ('dumbbell bench press', 'Dumbbell Bench Press'),
  ('dumbbell bicep curl', 'Dumbbell Bicep Curl'),
  ('dumbbell bicep curls', 'Dumbbell Bicep Curl'),
  ('dumbbell hammer curl', 'Dumbbell Hammer Curl'),
  ('dumbbell hammer curls', 'Dumbbell Hammer Curl'),
  ('dumbbell lateral raise', 'Dumbbell Lateral Raise'),
  ('dumbbell shoulder press', 'Dumbbell Shoulder Press'),
  ('dumbbell tricep kickback', 'Dumbbell Tricep Kickback'),
  ('face pulls', 'Cable Face Pulls'),
  ('hack squat machine', 'Hack Squat Machine'),
  ('hack squat machine press', 'Hack Squat Machine'),
  ('hammer curl', 'Dumbbell Hammer Curl'),
  ('hamstring curl machine', 'Leg Curl Machine'),
  ('hamstring curls', 'Leg Curl Machine'),
  ('high bar squat', 'High Bar Squat'),
  ('high bar squats', 'High Bar Squat'),
  ('hip thrust', 'Hip Thrust'),
  ('incline db bench', 'Incline Dumbbell Press'),
  ('incline db press', 'Incline Dumbbell Press'),
  ('incline dumbbell bench', 'Incline Dumbbell Press'),
  ('incline dumbbell bench press', 'Incline Dumbbell Press'),
  ('incline dumbbell press', 'Incline Dumbbell Press'),
  ('incline push up', 'Incline Push Ups'),
  ('incline push ups', 'Incline Push Ups'),
  ('incline smith machine bench', 'Incline Smith Machine Press'),
  ('incline smith machine press', 'Incline Smith Machine Press'),
  ('landmind press', 'Landmine Press'),
  ('landmine press', 'Landmine Press'),
  ('lat pulldown', 'Lat Pulldown'),
  ('leg curl machine', 'Leg Curl Machine'),
  ('leg extension', 'Leg Extension Machine'),
  ('leg extension machine', 'Leg Extension Machine'),
  ('leg press', 'Leg Press'),
  ('lying db tricep extension', 'Lying Dumbbell Tricep Extension'),
  ('lying dumbbell tricep extension', 'Lying Dumbbell Tricep Extension'),
  ('lying tricep extension', 'Lying Dumbbell Tricep Extension'),
  ('machine leg press', 'Leg Press'),
  ('machine row', 'Machine Row'),
  ('machine shoulder press', 'Shoulder Press Machine'),
  ('overhead cable tricep extension', 'Overhead Cable Tricep Extension'),
  ('pallof press', 'Pallof Press'),
  ('pallor press', 'Pallof Press'),
  ('pec fly machine', 'Pec Fly Machine'),
  ('rdl', 'Barbell RDL'),
  ('rear foot elevated split squat', 'Bulgarian Split Squat'),
  ('reverse bicep curls', 'Reverse Curl'),
  ('reverse curl', 'Reverse Curl'),
  ('row machine', 'Machine Row'),
  ('seated cable row', 'Seated Cable Row'),
  ('seated calf raise', 'Seated Calf Raise Machine'),
  ('seated calf raise machine', 'Seated Calf Raise Machine'),
  ('seated dumbbell shoulder pres', 'Dumbbell Shoulder Press'),
  ('seated dumbbell shoulder press', 'Dumbbell Shoulder Press'),
  ('seated leg extension', 'Leg Extension Machine'),
  ('shoulder press machine', 'Shoulder Press Machine'),
  ('single arm dumbbell row', 'Single Arm Dumbbell Row'),
  ('single arm dumbbell rows', 'Single Arm Dumbbell Row'),
  ('smith machine barbell bench press', 'Smith Machine Bench Press'),
  ('smith machine bench press', 'Smith Machine Bench Press'),
  ('split squat', 'Split Squat'),
  ('split squats', 'Split Squat'),
  ('tib raise', 'Tib Raise'),
  ('tib raises', 'Tib Raise'),
  ('tim raise', 'Tib Raise'),
  ('trap bar deadlift', 'Trap Bar Deadlift'),
  ('trap bar deadlifts', 'Trap Bar Deadlift'),
  ('tricep cable pushdown', 'Tricep Pushdown'),
  ('tricep extension machine', 'Tricep Extension Machine'),
  ('tricep machine', 'Tricep Extension Machine'),
  ('tricep push down', 'Tricep Pushdown'),
  ('tricep pushdown', 'Tricep Pushdown'),
  ('tricep rope pushdown', 'Tricep Rope Pushdown'),
  ('tricep rope pushdowns', 'Tricep Rope Pushdown'),
  ('v bar rows', 'Seated Cable Row'),
  ('v bar seated cable rows', 'Seated Cable Row'),
  ('walking lunges', 'Walking Lunges'),
  ('wall sit', 'Wall Sit'),
  ('wall sot', 'Wall Sit')
) AS m(variant, clean),
  "WorkoutSession" ws,
  "Client" c
WHERE e."sessionId" = ws."id"
  AND ws."clientId" = c."id"
  AND c."personalTools" = true
  AND lower(regexp_replace(btrim(e."name"), '\s+', ' ', 'g')) = m.variant
  AND e."name" <> m.clean;

-- ── Data: finished workouts move to the day they were started ────────────────
-- Days are compared in Eastern time (where these workouts happen). The planned
-- day is kept in "plannedDate" so every move can be seen and undone.
UPDATE "WorkoutSession" ws
SET "plannedDate" = ws."date",
    "date" = (((ws."startedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/New_York')::date + time '12:00')
FROM "Client" c
WHERE ws."clientId" = c."id"
  AND c."personalTools" = true
  AND ws."finishedAt" IS NOT NULL
  AND ws."startedAt" IS NOT NULL
  AND ((ws."startedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/New_York')::date
      <> ((ws."date" AT TIME ZONE 'UTC') AT TIME ZONE 'America/New_York')::date;
