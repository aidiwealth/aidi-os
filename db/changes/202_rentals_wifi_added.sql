-- Wi-Fi guests added by an admin: by hand ('added') or from an Excel/CSV sheet of past guests ('import').
BEGIN;
ALTER TABLE rentals.wifi_signins DROP CONSTRAINT IF EXISTS wifi_signins_page_check;
ALTER TABLE rentals.wifi_signins ADD CONSTRAINT wifi_signins_page_check CHECK (page IN ('freewifi', 'freewifi2', 'wifi2', 'added', 'import'));
ALTER TABLE rentals.wifi_signins ADD COLUMN IF NOT EXISTS added_by uuid REFERENCES core.users(id) ON DELETE SET NULL;
COMMIT;
