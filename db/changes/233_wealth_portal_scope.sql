-- 233_wealth_portal_scope.sql — a wealth client's portal login is limited to the company the client sits under.
-- 215 moved The Gbolade Family under the family company without moving its login's limit, so the portal
-- could no longer see its own record ("Your wealth account is not set up yet"). Line every portal login up
-- with its client's company.
BEGIN;
SET LOCAL app.bypass = 'on';
UPDATE core.user_roles r SET scope_entity_id = c.entity_id
  FROM wm.clients c
 WHERE c.user_id = r.user_id AND r.role_code = 'wealth_client'
   AND c.entity_id IS NOT NULL AND r.scope_entity_id IS DISTINCT FROM c.entity_id;
\echo Portal logins and the company each can see:
SELECT c.name AS client, u.email AS login, e.name AS company
  FROM wm.clients c JOIN core.users u ON u.id = c.user_id
  JOIN core.user_roles r ON r.user_id = c.user_id AND r.role_code = 'wealth_client'
  LEFT JOIN core.entities e ON e.id = r.scope_entity_id ORDER BY c.name;
COMMIT;
