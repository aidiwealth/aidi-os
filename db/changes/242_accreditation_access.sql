-- 242_accreditation_access.sql — a verified accreditation record turns on pre-IPO access (wm.clients.accredited).
UPDATE wm.clients c SET accredited = true, accredited_at = coalesce(c.accredited_at, a.reviewed_at, now()), accredited_by = coalesce(c.accredited_by, a.reviewed_by)
  FROM wm.accreditation a WHERE a.client_id = c.id AND a.status = 'verified' AND NOT c.accredited;
