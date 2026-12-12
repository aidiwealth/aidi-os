-- 226_page_image_switches.sql — investor page: switches to show or hide the logo and the cover image. Safe to run again.
ALTER TABLE financials.public_pages ADD COLUMN IF NOT EXISTS show_logo boolean NOT NULL DEFAULT true;
ALTER TABLE financials.public_pages ADD COLUMN IF NOT EXISTS show_cover boolean NOT NULL DEFAULT true;
