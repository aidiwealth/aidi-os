-- Every data room link belongs to exactly one room, so a link never shows another room's files. The investor page's
-- "Open data room" link used to have no room, which showed every room's files; it now opens the company's first room
-- (changeable on the investor page).
BEGIN;
INSERT INTO fundraise.rooms (organization_id, name)
  SELECT DISTINCT x.o, 'Data room' FROM (SELECT organization_id AS o FROM fundraise.files WHERE room_id IS NULL UNION SELECT organization_id FROM fundraise.links WHERE room_id IS NULL) x
  WHERE NOT EXISTS (SELECT 1 FROM fundraise.rooms r WHERE r.organization_id = x.o);
UPDATE fundraise.files f SET room_id = (SELECT r.id FROM fundraise.rooms r WHERE r.organization_id = f.organization_id ORDER BY r.created_at LIMIT 1) WHERE f.room_id IS NULL;
UPDATE fundraise.links l SET room_id = (SELECT r.id FROM fundraise.rooms r WHERE r.organization_id = l.organization_id ORDER BY r.created_at LIMIT 1) WHERE l.room_id IS NULL;
ALTER TABLE fundraise.files ALTER COLUMN room_id SET NOT NULL;
ALTER TABLE fundraise.links ALTER COLUMN room_id SET NOT NULL;
COMMIT;
