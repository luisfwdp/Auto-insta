-- Opt-out of operator announcement emails. A row means the user unsubscribed.
CREATE TABLE "AnnouncementOptOut" (
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnnouncementOptOut_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "AnnouncementOptOut" ADD CONSTRAINT "AnnouncementOptOut_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
