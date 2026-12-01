-- An anonymous poll keeps a count per answer instead of rows of its own: a vote row written
-- in the same transaction as the ballot shares its xmin and usually its page, and so could be
-- matched to the voter. The counts move over, the rows go, and a vote row always has a voter.
ALTER TABLE "PollOption" ADD COLUMN "anonymousVotes" INTEGER NOT NULL DEFAULT 0;

UPDATE "PollOption" o
SET "anonymousVotes" = v.n
FROM (
  SELECT "optionId", COUNT(*)::INTEGER AS n
  FROM "PollVote"
  WHERE "voterId" IS NULL
  GROUP BY "optionId"
) v
WHERE v."optionId" = o."id";

DELETE FROM "PollVote" WHERE "voterId" IS NULL;

ALTER TABLE "PollVote" ALTER COLUMN "voterId" SET NOT NULL;
