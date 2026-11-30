ALTER TABLE "ScheduledPublication" ADD COLUMN "collaborators" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "SpeedPostBatch" ADD COLUMN "collaborators" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
