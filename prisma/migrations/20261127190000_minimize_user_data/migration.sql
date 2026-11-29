-- Data minimisation: the profile no longer holds a real name, phone number or
-- home city. Matching uses the location stored on each alert (city + district),
-- never the user's own. This drops the columns together with their data.
ALTER TABLE "users"
  DROP COLUMN "name",
  DROP COLUMN "surname",
  DROP COLUMN "phone",
  DROP COLUMN "city";
