import { isDebt } from '~/shared/bank'
import { z } from 'zod'
// Connected bank accounts with live balances (refreshed if older than an hour), plus a total in the reporting currency.
export default defineEventHandler(async (event): Promise<Record<string, unknown>> => {
  const user = await requireRole(event, 'admin', 'gp', 'team', 'family')
  const manage = user.roles.some((r) => r === 'admin' || r === 'gp')
  const org = (await currentOrg())!
  // Live balances come from US banks. Someone limited to companies outside the US (e.g. Nigerian ones) does not get
  // this section at all; others see only their companies' connections (row-level security).
  const scope = String(event.context.entityScope ?? '')
  if (scope && !(await db().query("SELECT 1 FROM core.entities WHERE id::text = ANY(string_to_array($1, ',')) AND jurisdiction ILIKE 'US%' LIMIT 1", [scope])).rowCount) return { available: false, enabled: false, env: '', items: [], accounts: [], total: 0, currency: 'USD' }
  // A Nigerian company or subsidiary: no US bank connections here, and no "Connect a bank" until Mono is switched on.
  const ent = z.string().uuid().safeParse(getQuery(event).entity)
  const ng = await nigerianBanking(ent.success ? ent.data : null)
  if (ng && ent.success) return { available: false, enabled: false, env: '', items: [], accounts: [], total: 0, currency: 'USD' }
  // history_from: the oldest payment the connection brought in. Connections made with 90 days of history (before two
  // years were asked for) are "short": reconnecting brings in two years.
  const items = await db().query<{ id: string; access_token_enc: string; institution: string | null; error: string | null; stale: boolean; history_from: string | null; short: boolean }>(`SELECT i.id, i.access_token_enc, i.institution, i.error, coalesce((SELECT min(a.updated_at) < now() - interval '1 hour' FROM banking.plaid_accounts a WHERE a.item_id = i.id), true) AS stale, h.first::text AS history_from,
      coalesce(h.first > (i.created_at::date - 150), false) AS short
    FROM banking.plaid_items i LEFT JOIN LATERAL (SELECT min(l.txn_date) AS first FROM banking.ledger l JOIN banking.plaid_accounts a ON a.item_id = i.id
      WHERE l.source = 'bank_feed' AND l.account_label = coalesce(i.institution, 'Bank') || ' · ' || a.name || coalesce(' ··' || a.mask, '')) h ON true
    WHERE i.wm_client_id IS NULL ORDER BY i.created_at`)
  // Refresh asked for: wait for the banks. Balances over an hour old: shown now, refreshed after the response.
  if (plaidOn() && getQuery(event).refresh === '1') for (const it of items.rows) await refreshItem(it.id, it.access_token_enc)
  else if (plaidOn() && getQuery(event).refresh !== '0' && items.rows.some((i) => i.stale)) inBackground('plaid-balances', async () => { for (const it of items.rows) if (it.stale) await refreshItem(it.id, it.access_token_enc) })
  // Each account belongs to a company (set on the account, else its connection's, else the main company). When the
  // request names a company, only that company's accounts are shown and added into the bank total, for every
  // workspace kind (a Finvry company and a family office). The group view names no company and shows them all, each once.
  const main = await bankHomeEntityId().catch(() => null)
  const all0 = (await db().query<{ id: string; item_id: string; name: string; mask: string | null; type: string | null; subtype: string | null; currency: string; current: string | null; available: string | null; updated_at: string; institution: string | null; error: string | null; entity_id: string | null }>(
    'SELECT a.id, a.item_id, a.name, a.mask, a.type, a.subtype, a.currency, a.current::text, a.available::text, a.updated_at, i.institution, i.error, coalesce(a.entity_id, i.entity_id) AS entity_id FROM banking.plaid_accounts a JOIN banking.plaid_items i ON i.id = a.item_id WHERE i.wm_client_id IS NULL ORDER BY i.institution, a.name')).rows
    .map((a) => ({ ...a, entity_id: a.entity_id ?? main }))
  // A person limited to some companies never sees another company's live account, even on a connection they can open.
  // A named company outside that limit is ignored. The group view names no company and shows every account they may see.
  const scopeIds = scope ? scope.split(',').filter(Boolean) : []
  const inLimit = (id: string | null) => !scopeIds.length || (!!id && scopeIds.includes(id))
  const only = ent.success && inLimit(ent.data) ? ent.data : null
  const visible = all0.filter((a) => inLimit(a.entity_id))
  const accts0 = only ? visible.filter((a) => a.entity_id === only) : visible
  // The companies an account can belong to: a Finvry company's own companies, or (Aidi OS) every company in the
  // workspace the person can see, so one bank login shared by several companies is split account by account.
  const lim = String(event.context.entityScope ?? '').split(',').filter(Boolean)
  const ents = org.kind === 'company' ? await custEntities() : (await db().query<{ id: string; name: string; hidden: boolean }>("SELECT id, name, hidden FROM core.entities WHERE status <> 'closed' ORDER BY name")).rows.filter((e) => (!e.hidden || seesHidden()) && (!lim.length || lim.includes(e.id)))
  const entName = new Map(ents.map((e) => [e.id, e.name]))
  // Accounts a connection returned that are not used: duplicates of ones already connected, or taken out by hand.
  const skipped = manage ? (await db().query<{ id: string; item_id: string; name: string; mask: string | null; reason: string; dup_entity: string | null; dup_item: string | null; institution: string | null; item_entity: string | null }>(
    `SELECT s.id, s.item_id, s.name, s.mask, s.reason, coalesce(k.entity_id, ki.entity_id) AS dup_entity, k.item_id AS dup_item, i.institution, i.entity_id AS item_entity FROM banking.plaid_skipped s JOIN banking.plaid_items i ON i.id = s.item_id
       LEFT JOIN banking.plaid_accounts k ON k.id = s.duplicate_of LEFT JOIN banking.plaid_items ki ON ki.id = k.item_id WHERE s.skip ORDER BY i.institution, s.name`)).rows
    // Every skipped account belongs to a company: a duplicate to the company of the account it duplicates, one taken out
    // to its connection's company. Someone limited to some companies sees only those (hidden companies are already
    // left out for non-admins by row-level security, 203_feed_repair.sql).
    .filter((s) => inLimit((s.reason === 'duplicate' ? s.dup_entity ?? s.item_entity : s.item_entity) ?? main))
    .map((s) => ({ id: s.id, item_id: s.item_id, name: s.name, mask: s.mask, institution: s.institution, reason: s.reason, dup_item: s.dup_item, kept_in: s.reason === 'duplicate' ? entName.get(s.dup_entity ?? main ?? '') ?? null : null })) : []
  const to = (org.settings.reporting_currency as string) || (org.settings.currency as string) || 'USD'
  // Cards and loans are money owed, not cash: shown apart and left out of the bank balance.
  const accts = accts0.map((a) => ({ ...a, debt: isDebt(a) }))
  let total = 0, owed = 0
  for (const a of accts) if (a.current !== null) { const k = await fxRate(a.currency, to); if (!k) continue; if (a.debt) owed += Math.abs(Number(a.current)) * k; else total += Number(a.current) * k }
  // How much of the company's cash these accounts are (they are US accounts only).
  const coverage = accts.length ? await bankCoverage(total, to).catch(() => null) : null
  const shownItems = only ? items.rows.filter((i) => visible.some((a) => a.item_id === i.id && a.entity_id === only) || !all0.some((a) => a.item_id === i.id)) : items.rows.filter((i) => !scopeIds.length || visible.some((a) => a.item_id === i.id) || !all0.some((a) => a.item_id === i.id))
  return { available: true, manage, enabled: plaidOn() && (!ng || await monoOn()), ng, env: (useRuntimeConfig().plaidEnv as string) || 'sandbox', items: shownItems.map((i) => ({ id: i.id, institution: i.institution, error: i.error, history_from: i.history_from, short: i.short })),
    accounts: accts.map((a) => ({ ...a, entity: entName.get(a.entity_id ?? '') ?? null })), companies: manage && ents.length > 1 ? ents.map((e) => ({ id: e.id, name: e.name })) : [], skipped: skipped.filter((s) => !only || shownItems.some((i) => i.id === s.item_id)), total: Math.round(total * 100) / 100, owed: Math.round(owed * 100) / 100, currency: to, coverage }
})
