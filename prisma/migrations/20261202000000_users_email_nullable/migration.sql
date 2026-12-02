-- AlterTable
-- Parents created by an admin with only a phone number have no email. The unique index stays:
-- Postgres allows many NULLs in a unique column.
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;
