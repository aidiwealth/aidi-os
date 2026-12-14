// Staff: the entities that operate Aidi, Aidi Business and Aidi Money in each country, and the features each runs.
export default defineEventHandler(async (event) => {
  await requireRole(event, 'admin', 'gp')
  return { entities: (await db().query('SELECT id, name, country, parent, status, is_default, features, note FROM wm.operating_entities ORDER BY country, is_default DESC, name')).rows }
})
