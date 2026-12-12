// Sending a campaign: the same rendering, tracked links, open pixel and unsubscribe as investor updates, but each
// email is kept by address (not as an investor), suppressed addresses are skipped, and it runs in the background
// with a pause between emails so a large list doesn't trip the email service's limits.
import type { H3Event } from 'h3'
type U = { title: string; blocks: Block[]; cover_id: string | null; from_name: string | null; recipients: Recipients; subject: string | null; greeting: string | null }
export async function startCampaign(event: H3Event, id: string, u: U, user: { userId: string; email: string; platform?: boolean }, again: boolean): Promise<{ queued: number; skipped: number }> {
  const h = await sendHealth()
  if (h.state === 'paused') throw apiError('paused', 'Campaign sending is paused: ' + Math.round(h.bounce_rate * 1000) / 10 + '% bounced and ' + Math.round(h.complaint_rate * 1000) / 10 + '% marked as spam in the last 30 days. Clean the lists (bounced addresses are already skipped) and wait for the rates to fall before sending more.', 409)
  const state = (await db().query<{ send_state: string | null }>('SELECT send_state FROM financials.updates WHERE id = $1', [id])).rows[0]?.send_state
  if (state === 'sending') throw apiError('busy', 'This campaign is still sending.', 409)
  const people = await campaignRecipients(u.recipients ?? { lists: [], stages: [], contacts: [], emails: [], audiences: [] }, !!user.platform)
  if (!people.length) throw apiError('invalid', 'Choose who to send it to in step 2.')
  const had = new Set(again ? [] : (await db().query<{ email: string }>("SELECT email FROM financials.update_sends WHERE update_id = $1 AND investor_id IS NULL AND coalesce(delivery, 'sent') <> 'failed'", [id])).rows.map((x) => x.email))
  const todo = people.filter((p) => !had.has(p.email))
  const org = (await currentOrg())!, base = org.kind === 'company' ? brands().finvry.url : brands().aidi.url, text = blocksText(u.blocks)
  const br = await brandingOf(org.id), look = { logoUrl: br.logo_url, hideFinvry: br.hide_finvry || org.kind !== 'company' }
  const as = await updateSendAs(org.id, user.email)
  const labels = await campaignLabels(u.recipients, !!user.platform)
  await db().query("UPDATE financials.updates SET send_state = 'sending', sent_at = coalesce(sent_at, now()), sent_to = $2 WHERE id = $1", [id, labels])
  const run = (async () => {
    const links: string[] = (await db().query<{ l: string[] }>('SELECT link_urls AS l FROM financials.updates WHERE id = $1', [id])).rows[0]?.l ?? []
    for (const p of todo) {
      try {
        const token = randomToken()
        const sid = (await db().query<{ id: string }>("INSERT INTO financials.update_sends (update_id, email, name, token_hash, delivery) VALUES ($1,$2,$3,$4,'sent') ON CONFLICT (update_id, email) WHERE investor_id IS NULL DO UPDATE SET token_hash = EXCLUDED.token_hash, sent_at = now(), delivery = 'sent', email_id = NULL, delivery_at = NULL RETURNING id", [id, p.email, p.name.slice(0, 200), sha256(token)])).rows[0]!.id
        const unsub = base + '/unsub/' + token
        const doc = await renderUpdateDoc(u, { company: org.name, base, email: true, viewUrl: base + '/u/' + token, unsubUrl: unsub, pixelUrl: base + '/api/public/u/' + token + '/o', ...look })
        const tl = trackLinks(doc, base, token, links)
        if (tl.added) await db().query('UPDATE financials.updates SET link_urls = $2 WHERE id = $1', [id, JSON.stringify(links)])
        try {
          const eid = await sendEmail({ fromName: u.from_name || org.name, ...as, to: p.email, subject: u.subject || u.title, text: text + '\n\nRead online: ' + base + '/u/' + token + '\nUnsubscribe: ' + unsub, html: tl.html,
            // One-click unsubscribe in the mail app (Gmail and Yahoo require it for bulk senders).
            headers: { 'List-Unsubscribe': '<' + base + '/api/public/unsub/' + token + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } })
          if (eid) await db().query('UPDATE financials.update_sends SET email_id = $2 WHERE id = $1', [sid, eid])
        } catch (err) { console.error('[campaign] email failed', (err as Error).message); await db().query("UPDATE financials.update_sends SET delivery = 'failed', delivery_at = now() WHERE id = $1", [sid]) }
      } catch (err) { console.error('[campaign] send row', (err as Error).message) }
      await new Promise((r) => setTimeout(r, 250))
    }
    await db().query("UPDATE financials.updates SET send_state = 'done', sent_count = (SELECT count(*) FROM financials.update_sends WHERE update_id = $1) WHERE id = $1", [id]).catch(() => {})
    await audit({ event, actorUserId: user.userId, action: 'campaigns.send', objectType: 'update', objectId: id, detail: { queued: todo.length } }).catch(() => {})
  })()
  event.waitUntil?.(run)
  return { queued: todo.length, skipped: people.length - todo.length }
}
async function campaignLabels(r: Recipients, platform: boolean): Promise<string[]> {
  const aud = r.audiences ?? [], out: string[] = []
  if (aud.length) { const all = await audienceList(platform); for (const k of aud) { const a = all.find((x) => x.key === k); if (a) out.push(a.label) } }
  out.push(...(await db().query<{ name: string }>('SELECT name FROM crm.lists WHERE id = ANY($1::uuid[])', [r.lists ?? []])).rows.map((x) => x.name))
  return out
}
