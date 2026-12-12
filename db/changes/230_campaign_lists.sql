-- 230_campaign_lists.sql — campaign lists apart from LP & partner contacts. A list is for LP & partner contacts
-- ('investor', as before) or for campaigns ('marketing'); people added only through campaign lists are marked
-- marketing_only and stay off the LP & partner contacts page (adding them there later makes them full contacts).
-- Safe to run again.
ALTER TABLE crm.lists ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'investor';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lists_kind_check') THEN
    ALTER TABLE crm.lists ADD CONSTRAINT lists_kind_check CHECK (kind IN ('investor', 'marketing')); END IF;
END $$;
ALTER TABLE crm.contacts ADD COLUMN IF NOT EXISTS marketing_only boolean NOT NULL DEFAULT false;
