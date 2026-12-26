-- One row per person per team per day the app was open, for the super admin's "Statistik".
CREATE TABLE "Visit" (
    "userId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "day" TEXT NOT NULL,

    CONSTRAINT "Visit_pkey" PRIMARY KEY ("userId","teamId","day")
);

CREATE INDEX "Visit_teamId_idx" ON "Visit"("teamId");

CREATE INDEX "Visit_day_idx" ON "Visit"("day");

ALTER TABLE "Visit" ADD CONSTRAINT "Visit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Visit" ADD CONSTRAINT "Visit_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Visit" ENABLE ROW LEVEL SECURITY;
