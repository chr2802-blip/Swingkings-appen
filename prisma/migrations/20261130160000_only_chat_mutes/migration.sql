-- Notifications are simpler: everything pushes, and only the chat can be turned off.
-- AlterTable
ALTER TABLE "TeamMember" DROP COLUMN "pushLevel";

-- DropEnum
DROP TYPE "PushLevel";

-- Whatever else was muted pushes again; a muted chat stays muted.
UPDATE "TeamMember"
SET "mutedPush" = CASE WHEN 'CHAT' = ANY ("mutedPush") THEN ARRAY['CHAT']::"NotificationCategory"[] ELSE ARRAY[]::"NotificationCategory"[] END
WHERE "mutedPush" <> ARRAY[]::"NotificationCategory"[];
