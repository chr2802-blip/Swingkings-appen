-- A player an admin deleted keeps their row, renamed "Slettet spiller <n>", so their fines,
-- posts and messages stand under that name. The number tells two deleted players apart.
ALTER TABLE "User" ADD COLUMN "deletedNumber" INTEGER;

CREATE UNIQUE INDEX "User_deletedNumber_key" ON "User"("deletedNumber");
