UPDATE "users"
SET "username" = NULL
WHERE "discordId" IS NOT NULL
  AND ("password" IS NULL OR "password" = '');

DELETE FROM "notifications"
WHERE "createdAt" < now() - interval '30 days';

DELETE FROM "admin_audit_logs"
WHERE "createdAt" < now() - interval '180 days';
