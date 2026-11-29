-- Opt-out of operator announcement emails. Null means the user still receives them.
ALTER TABLE "User" ADD COLUMN "announcementsOptOutAt" TIMESTAMP(3);
