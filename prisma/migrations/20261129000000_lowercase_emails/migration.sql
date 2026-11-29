-- Emails are now normalised to lowercase on register/login. Lowercase existing
-- rows, but only when that cannot violate the unique index: rows whose
-- lowercase form collides with another row are left untouched (resolve those
-- manually: SELECT lower(email), count(*) FROM users GROUP BY 1 HAVING count(*) > 1).
UPDATE "users" u
SET "email" = lower(u."email")
WHERE u."email" <> lower(u."email")
  AND NOT EXISTS (
    SELECT 1 FROM "users" o
    WHERE o."id" <> u."id" AND lower(o."email") = lower(u."email")
  );
