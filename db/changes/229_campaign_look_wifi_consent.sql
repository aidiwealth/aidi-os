-- 229_campaign_look_wifi_consent.sql — campaigns: a topic line and standfirst for the article-style template; Aidi
-- Haven Wi-Fi: whether the guest agreed to marketing emails (only those who did are in the Wi-Fi guests audience).
-- Safe to run again.
ALTER TABLE financials.updates ADD COLUMN IF NOT EXISTS eyebrow text CHECK (eyebrow IS NULL OR length(eyebrow) <= 60);
ALTER TABLE financials.updates ADD COLUMN IF NOT EXISTS lead text CHECK (lead IS NULL OR length(lead) <= 400);
-- Guests who signed in before the form asked count as agreed (the owner's decision); new sign-ins record the tickbox.
-- Only done the first time the column is added, so running this again never changes anyone's answer.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'rentals' AND table_name = 'wifi_signins' AND column_name = 'marketing_ok') THEN
    ALTER TABLE rentals.wifi_signins ADD COLUMN marketing_ok boolean NOT NULL DEFAULT true;
    ALTER TABLE rentals.wifi_signins ALTER COLUMN marketing_ok SET DEFAULT false;
  END IF;
END $$;
SELECT count(*) FILTER (WHERE marketing_ok) AS wifi_guests_agreed, count(*) AS wifi_sign_ins FROM rentals.wifi_signins;
