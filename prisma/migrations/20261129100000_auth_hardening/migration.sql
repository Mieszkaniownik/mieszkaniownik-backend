-- JWT revocation: bumped on password change/reset; embedded in every JWT.
ALTER TABLE "users" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- Verify-first registration: every account that exists before this migration
-- is grandfathered as verified (so nobody is locked out at deploy time).
UPDATE "users" SET "emailVerified" = true;

-- Case-insensitive unique usernames. Resolve existing duplicates first: the
-- oldest account (lowest id) keeps its name, the others get "_<id>" appended
-- (truncated so the result still fits in VARCHAR(255)).
UPDATE "users" u
SET "username" = left(u."username", 240) || '_' || u."id"::text
WHERE u."username" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "users" o
    WHERE o."username" IS NOT NULL
      AND lower(o."username") = lower(u."username")
      AND o."id" < u."id"
  );

CREATE UNIQUE INDEX "users_username_lower_key"
  ON "users" (lower("username"))
  WHERE "username" IS NOT NULL;
