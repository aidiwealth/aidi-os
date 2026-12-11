-- 219_joinaidi_domain.sql — Aidi's public site is joinaidi.com again (aidiwealth.com redirects there): blog articles
-- point to joinaidi.com instead of aidiwealth.com (reverses 053). Safe to run again.
BEGIN;
SELECT set_config('app.bypass', 'on', true);
SELECT count(*) AS articles_updated FROM content.posts WHERE concat_ws(' ', title, description, body, seo_description, source) ILIKE '%aidiwealth.com%';
UPDATE content.posts SET
  title = regexp_replace(title, '(https?://)?(www\.)?aidiwealth\.com', '\1joinaidi.com', 'gi'),
  description = regexp_replace(description, '(https?://)?(www\.)?aidiwealth\.com', '\1joinaidi.com', 'gi'),
  body = regexp_replace(body, '(https?://)?(www\.)?aidiwealth\.com', '\1joinaidi.com', 'gi'),
  seo_description = regexp_replace(coalesce(seo_description, ''), '(https?://)?(www\.)?aidiwealth\.com', '\1joinaidi.com', 'gi'),
  source = CASE WHEN source ILIKE '%aidiwealth%' THEN 'joinaidi.com' ELSE source END, updated_at = now()
WHERE concat_ws(' ', title, description, body, seo_description, source) ILIKE '%aidiwealth.com%';
COMMIT;
