-- Optional email a commenter can leave so the owner can follow up.
-- Only the admin API returns it; it is never shown on the site.
ALTER TABLE comments ADD COLUMN email TEXT;
