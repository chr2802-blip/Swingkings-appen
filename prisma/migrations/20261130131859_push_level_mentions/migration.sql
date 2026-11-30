-- CreateEnum
CREATE TYPE "PushLevel" AS ENUM ('ALL', 'MENTIONS', 'NONE');

-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'MENTIONS';

-- AlterTable
ALTER TABLE "Poll" ALTER COLUMN "question" DROP NOT NULL;

-- AlterTable
ALTER TABLE "TeamMember" ADD COLUMN     "pushLevel" "PushLevel" NOT NULL DEFAULT 'ALL';
