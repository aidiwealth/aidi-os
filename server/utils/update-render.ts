import { keyFigures, type KeyFigures, type FinRow } from '~/shared/fin-view'
import { compactNum, shortAmount } from '~/shared/compact'
import { mdPlain, mdRender } from '../../shared/markdown'
// Turning an update (cover + blocks) into HTML for email and the web. All user text is escaped first; charts are drawn
// with plain HTML (bars and tables) so they show in every email client.
const esc = (s: string): string => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export function mdToHtml(src: string): string {
  return mdRender(src, { p: 'margin:0 0 14px', h1: 'font-family:Georgia,serif;font-weight:500;font-size:26px;color:#0c1a2e;margin:22px 0 8px', h2: 'font-family:Georgia,serif;font-weight:500;font-size:21px;color:#0c1a2e;margin:22px 0 8px', h3: 'font-weight:600;font-size:17px;color:#0c1a2e;margin:18px 0 6px',
    ul: 'margin:0 0 14px;padding-left:22px', ol: 'margin:0 0 14px;padding-left:22px', li: 'margin:0 0 6px', quote: 'margin:0 0 14px;padding:4px 0 4px 16px;border-left:3px solid #c9c5ba;color:#4a4a4a', hr: 'border:none;border-top:1px solid #e6e4dd;margin:20px 0', a: 'color:#1c4f9c', code: 'font-family:Menlo,monospace;font-size:13px;background:#f4f3ef;padding:1px 5px' })
}
export interface Block { type: string; full?: boolean; link?: string; thumb?: 'auto' | 'upload' | 'none'; thumb_url?: string; thumb_id?: string; md?: string; title?: string; metrics?: string[]; period?: string; count?: number; left?: Block; right?: Block; media_id?: string; caption?: string; url?: string; name?: string; file_id?: string }
type Series = { labels: string[]; series: { key: string; label: string; values: (number | null)[] }[]; currency: string; ends?: string[] }
export const kpiAdds = (name: string) => /volume|transaction|txn|message|sms|call|minute|sent|order|gmv|tpv|processed|payment|signup|sign-up|download|unit|request|session|booking|trip|delivery|ticket/i.test(name) && !/rate|%|per |average|avg|ratio|margin|price|headcount|staff|employee/i.test(name)
const FLOWS = new Set(['revenue', 'cogs', 'gross_profit', 'opex_total', 'ebitda', 'net_income', 'operating_cf', 'burn'])
const COLORS = ['#1c3d63', '#5b8fd1', '#46a7dc', '#8aa4c4', '#2b5a8c', '#b9c9dc']
// Metric series from the company's statements: monthly, quarterly or yearly (flows summed, balances at period end).
export async function updateSubject(subject?: string | null): Promise<string | null> {
  const org = (await currentOrg())!
  // A company: the one asked for (the group, or one of its own companies, e.g. on Boards), else the main company.
  if (org.kind === 'company') {
    if (subject === 'group') return 'group'
    if (subject?.startsWith('entity:') && (await db().query('SELECT 1 FROM core.entities WHERE id = $1', [subject.slice(7)]).catch(() => ({ rowCount: 0 }))).rowCount) return subject
    return analysisSubject()
  }
  return subject || 'group'
}
export async function metricSeries(metrics: string[], period: string, count: number, subject?: string | null): Promise<Series> {
  const org = (await currentOrg())!
  const subj = await updateSubject(subject)
  const cur = org.kind === 'company' && subj === 'group' ? await subjectCurrency('group') : (org.settings.currency as string) || 'USD'
  const rows = subj ? await loadStatements(subj, 'month', cur) : []
  const groups = new Map<string, { label: string; rows: typeof rows }>()
  for (const r of rows) {
    const d = new Date(r.period_end + 'T00:00:00Z'); const y = d.getUTCFullYear(), m = d.getUTCMonth()
    const key = period === 'year' ? String(y) : period === 'quarter' ? y + '-Q' + (Math.floor(m / 3) + 1) : r.period_end.slice(0, 7)
    const label = period === 'year' ? String(y) : period === 'quarter' ? 'Q' + (Math.floor(m / 3) + 1) + ' ' + y : d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
    const g = groups.get(key) ?? { label, rows: [] }; g.rows.push(r); groups.set(key, g)
  }
  const keys = [...groups.keys()].sort().slice(-Math.max(1, Math.min(count || 12, 36)))
  // Customer metrics (retention, recurring revenue…) at the end of each period, and the company's own KPIs.
  const ends = keys.map((gk) => { const g = groups.get(gk)!; return g.rows[g.rows.length - 1]!.period_end.slice(0, 7) })
  const cust = await customerSeries(metrics.filter(isCustKey), ends)
  const kfMemo = new Map<string, KeyFigures>()
  const kfAt = (end: string) => { let v = kfMemo.get(end); if (!v) { v = keyFigures(rows.filter((r) => r.period_end <= end) as unknown as FinRow[]); kfMemo.set(end, v) } return v }
  const series = metrics.filter(isMetricKey).map((k) => ({ key: k, label: metricLabel(k), values: isCustKey(k) ? cust[k] ?? keys.map(() => null) : keys.map((gk) => {
    const g = groups.get(gk)!
    // A KPI that counts activity in the month (transactions, messages, volume, orders…) adds up over a quarter or a
    // year; one that is a level (headcount, customers, branches) is taken at the period's end.
    if (k.startsWith('kpi:')) {
      const name = k.slice(4), vs = g.rows.map((r) => r.kpis?.[name]).filter((v): v is number => typeof v === 'number')
      if (!vs.length) return null
      return kpiAdds(name) ? vs.reduce((a, b) => a + b, 0) : vs[vs.length - 1]!
    }
    // Cash, burn and runway as every page shows them (keyFigures): at the period's last month, cash with treasury bills,
    // burn the 3-month average to then, runway cash ÷ burn.
    if (k === 'cash' || k === 'burn' || k === 'runway') { const kf = kfAt(g.rows[g.rows.length - 1]!.period_end); return k === 'cash' ? kf.cash : k === 'burn' ? kf.burn : kf.runway }
    const ds = g.rows.map((r) => derive(r.lines, 'month'))
    if (FLOWS.has(k)) { const v = ds.map((x) => x[k]).filter((x): x is number => typeof x === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) : null }
    if (k === 'gross_margin') { const rev = ds.reduce((a, x) => a + (x.revenue ?? 0), 0), gp = ds.reduce((a, x) => a + (x.gross_profit ?? 0), 0); return rev ? Math.round((gp / rev) * 1000) / 10 : null }
    return ds[ds.length - 1]?.[k] ?? null
  }) }))
  return { labels: keys.map((k) => groups.get(k)!.label), series, currency: rows[rows.length - 1]?.currency ?? cur, ends }
}
const SYM: Record<string, string> = { USD: '$', NGN: '₦', GBP: '£', EUR: '€' }
function fmt(k: string, v: number | null, cur: string, short = false): string {
  if (v == null) return '—'
  const u = metricUnit(k)
  if (u === 'pct') return v + '%'
  if (u === 'months') return v + ' mo'
  if (u === 'number') return (short ? compactNum(v) : null) ?? Math.round(v).toLocaleString('en-US')
  const a = Math.abs(v), s = SYM[cur] ?? cur + ' '
  const n = short ? shortAmount(a, '') : Math.round(a).toLocaleString('en-US')
  return (v < 0 ? '-' : '') + s + n
}
function chartHtml(b: Block, d: Series): string {
  if (!d.labels.length || !d.series.length) return '<div style="padding:18px;background:#f4f3ef;color:#8a8a8a;font-size:13px">No figures yet for this chart. Add them in Financials.</div>'
  const max = Math.max(1, ...d.series.flatMap((s) => s.values.map((v) => Math.abs(v ?? 0))))
  const rows = d.labels.map((lab, i) => '<tr><td style="padding:6px 10px 6px 0;font-size:12px;color:#6b6b6b;white-space:nowrap;vertical-align:middle;width:1%">' + esc(lab) + '</td><td style="padding:4px 0;width:99%">' +
    d.series.map((s, si) => { const v = s.values[i] ?? null; const w = v == null ? 0 : Math.max(1, Math.round((Math.abs(v) / max) * 82)); return '<div style="white-space:nowrap;margin:2px 0;line-height:16px"><span style="display:inline-block;height:14px;width:' + w + '%;background:' + (v != null && v < 0 ? '#d04444' : COLORS[si % COLORS.length]) + ';vertical-align:middle"></span><span style="font-size:11.5px;color:#3a3a3a;margin-left:6px;vertical-align:middle">' + esc(fmt(s.key, v, d.currency, !b.full)) + '</span></div>' }).join('') + '</td></tr>').join('')
  const legend = d.series.map((s, si) => '<span style="display:inline-block;margin-right:14px;font-size:12px;color:#3a3a3a"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' + COLORS[si % COLORS.length] + ';margin-right:5px"></span>' + esc(s.label) + '</span>').join('')
  return '<div style="border:1px solid #e6e4dd;padding:16px 18px;margin:0 0 18px">' + (b.title ? '<div style="font-weight:600;font-size:15px;color:#0c1a2e;margin:0 0 10px">' + esc(b.title) + '</div>' : '') + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + rows + '</table><div style="margin-top:10px;text-align:right">' + legend + '</div></div>'
}
function tableHtml(b: Block, d: Series): string {
  if (!d.labels.length || !d.series.length) return chartHtml(b, d)
  const th = (s: string, left = false) => '<th style="text-align:' + (left ? 'left' : 'right') + ';font-weight:500;font-size:12px;color:#6b6b6b;padding:7px 8px;border-bottom:1px solid #e6e4dd">' + esc(s) + '</th>'
  return '<div class="tw" style="border:1px solid #e6e4dd;padding:14px 16px;margin:0 0 18px;overflow-x:auto">' + (b.title ? '<div style="font-weight:600;font-size:15px;color:#0c1a2e;margin:0 0 8px">' + esc(b.title) + '</div>' : '') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>' + th('Metric', true) + d.labels.map((l) => th(l)).join('') + '</tr>' +
    d.series.map((s) => '<tr><td style="font-size:13px;padding:7px 8px;border-bottom:1px solid #f0efea">' + esc(s.label) + '</td>' + s.values.map((v) => '<td style="text-align:right;font-size:13px;padding:7px 8px;border-bottom:1px solid #f0efea">' + esc(fmt(s.key, v, d.currency, !b.full)) + '</td>').join('') + '</tr>').join('') + '</table></div>'
}
// Revenue by customer sector: shares only, never customer names.
export function sectorsHtml(title: string, d: Awaited<ReturnType<typeof sectorShares>>): string {
  if (!d || !d.sectors.length) return '<div style="padding:18px;background:#f4f3ef;color:#8a8a8a;font-size:13px">No customer data yet. Add it on the Customers page.</div>'
  const max = Math.max(...d.sectors.map((x) => x.share), 1)
  return '<div style="border:1px solid #e6e4dd;padding:16px 18px;margin:0 0 18px"><div style="font-weight:600;font-size:15px;color:#0c1a2e;margin:0 0 4px">' + esc(title) + '</div><div style="font-size:12px;color:#6b6b6b;margin:0 0 10px">Share of revenue over the last 12 months</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
    d.sectors.map((x) => '<tr><td style="padding:5px 10px 5px 0;font-size:13px;white-space:nowrap;width:1%">' + esc(x.sector) + '</td><td style="padding:5px 0;width:99%"><span style="display:inline-block;height:12px;width:' + Math.max(1, Math.round((x.share / max) * 80)) + '%;background:#1c3d63;vertical-align:middle"></span><span style="font-size:12px;color:#3a3a3a;margin-left:6px">' + x.share + '%</span></td></tr>').join('') + '</table></div>'
}
// The picture shown for a video: an uploaded one, or the video site's own snapshot (from known image hosts only).
function videoThumb(b: Block, base: string): string | null {
  if (b.thumb === 'upload' && b.thumb_id && /^[0-9a-f-]{36}$/.test(b.thumb_id)) return base + '/api/public/media/' + b.thumb_id
  if (b.thumb === 'auto' && b.thumb_url && /^https:\/\/(i\.ytimg\.com|img\.youtube\.com|i\.vimeocdn\.com|cdn\.loom\.com)\/[^"'<>\s]+$/.test(b.thumb_url)) return b.thumb_url
  return null
}
export async function renderBlocks(blocks: Block[], base: string, subject?: string | null): Promise<string> {
  const out: string[] = []
  for (const b of blocks.slice(0, 80)) {
    if (b.type === 'text') out.push(mdToHtml(b.md ?? ''))
    else if (b.type === 'chart') out.push(chartHtml(b, await metricSeries(b.metrics ?? [], b.period ?? 'month', b.count ?? 12, subject)))
    else if (b.type === 'metrics_table') out.push(tableHtml(b, await metricSeries(b.metrics ?? [], b.period ?? 'month', b.count ?? 6, subject)))
    else if (b.type === 'two_charts') { const l = b.left ?? { type: 'chart' }, r = b.right ?? { type: 'chart' }
      out.push('<table class="two" role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="50%" style="vertical-align:top;padding-right:6px">' + chartHtml(l, await metricSeries(l.metrics ?? [], l.period ?? 'month', l.count ?? 6, subject)) + '</td><td width="50%" style="vertical-align:top;padding-left:6px">' + chartHtml(r, await metricSeries(r.metrics ?? [], r.period ?? 'month', r.count ?? 6, subject)) + '</td></tr></table>') }
    else if (b.type === 'sectors') out.push(sectorsHtml(b.title || 'Revenue by customer sector', await sectorShares()))
    else if (b.type === 'image' && b.media_id && /^[0-9a-f-]{36}$/.test(b.media_id)) {
      // A picture can open a link when clicked.
      const img = '<img src="' + base + '/api/public/media/' + b.media_id + '" alt="' + esc(b.caption ?? '') + '" style="max-width:100%;display:block;border:0">'
      out.push('<div style="margin:0 0 18px">' + (b.link && /^https?:\/\//i.test(b.link) ? '<a href="' + esc(b.link) + '" style="display:block">' + img + '</a>' : img) + (b.caption ? '<div style="font-size:12.5px;color:#6b6b6b;margin-top:6px">' + esc(b.caption) + '</div>' : '') + '</div>')
    }
    else if (b.type === 'file' && b.media_id && /^[0-9a-f-]{36}$/.test(b.media_id)) out.push('<div style="margin:0 0 18px;border:1px solid #e6e4dd;padding:12px 14px"><a href="' + base + '/api/public/media/' + b.media_id + '" style="color:#1c4f9c;font-weight:600;text-decoration:none">📎 ' + esc(b.name || 'Attachment') + '</a></div>')
    else if (b.type === 'video' && b.url && /^https?:\/\//i.test(b.url) && videoThumb(b, base)) {
      // The video's snapshot cut to a 16:9 frame (YouTube's letterbox bars fall outside it) with a faded play button in
      // the middle; it opens the video. Email apps that ignore background pictures (older Outlook) show a navy frame with
      // the play button.
      const href = esc(b.url), img = videoThumb(b, base)!, title = esc(b.title || 'Watch the video')
      out.push('<div style="margin:0 0 18px"><a href="' + href + '" style="display:block;text-decoration:none"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
        '<td class="vid" height="320" align="center" valign="middle" background="' + esc(img) + '" bgcolor="#0c1a2e" style="height:320px;background-color:#0c1a2e;background-image:url(\'' + esc(img) + '\');background-size:cover;background-position:center center;background-repeat:no-repeat;text-align:center;vertical-align:middle">' +
        '<img src="' + base + '/brand/play-circle.png" width="68" height="68" alt="Play: ' + title + '" style="display:inline-block;width:68px;height:68px;border:0;max-width:68px!important"></td></tr></table></a></div>')
    }
    else if ((b.type === 'video' || b.type === 'deck') && b.url && /^https?:\/\//i.test(b.url)) out.push('<div style="margin:0 0 18px;border:1px solid #e6e4dd;padding:14px 16px;background:#f7f9fc"><div style="font-size:12px;color:#6b6b6b;text-transform:uppercase;letter-spacing:.08em">' + (b.type === 'video' ? 'Video' : 'Deck') + '</div><a href="' + esc(b.url) + '" style="color:#1c4f9c;font-weight:600;text-decoration:none;font-size:15px">' + esc(b.title || (b.type === 'video' ? 'Watch the video' : 'View our deck')) + ' →</a></div>')
  }
  return out.join('')
}
// The full email (or web) document for one reader.
export const REACTIONS: [string, string][] = [['up', '👍'], ['love', '❤️'], ['party', '🎉'], ['rocket', '🚀'], ['clap', '👏'], ['think', '🤔']]
export async function renderUpdateDoc(u: { title: string; blocks: Block[]; cover_id: string | null; from_name: string | null; subject?: string | null; greeting?: string | null; kind?: string; eyebrow?: string | null; lead?: string | null; sent_at?: string | null }, o: { company: string; base: string; email: boolean; greeting?: string; viewUrl?: string; unsubUrl?: string; pixelUrl?: string; logoUrl?: string | null; hideFinvry?: boolean }): Promise<string> {
  const body = await renderBlocks(u.blocks, o.base, u.subject)
  // No sender line in the report itself (the email's From already says who it is from) and no greeting.
  const head = (o.logoUrl ? '<img src="' + o.logoUrl + '" alt="" style="max-height:44px;max-width:180px;display:block;margin:0 0 14px">' : '') + '<h1 class="uh" style="font-family:Georgia,serif;font-weight:500;font-size:30px;line-height:1.2;color:#0c1a2e;margin:0 0 18px">' + esc(u.title) + '</h1>'
  const cover = u.cover_id ? '<img src="' + o.base + '/api/public/media/' + u.cover_id + '" alt="" style="width:100%;display:block;margin:0 0 20px">' : ''
  const so = (((await currentOrg())?.settings as Record<string, unknown> | undefined)?.update_signoff ?? {}) as { enabled?: boolean; closing?: string; name?: string; title?: string; photo_id?: string | null; footer?: string }
  const sign = so.enabled !== false && so.name ? '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0 0;border-top:1px solid #e8e6e0;width:100%"><tr>' +
    (so.photo_id ? '<td width="64" valign="middle" style="padding:18px 16px 0 0"><img src="' + o.base + '/api/public/media/' + so.photo_id + '" width="60" height="60" alt="" style="display:block;width:60px;height:60px;border-radius:50%;object-fit:cover;border:2px solid #ffffff;box-shadow:0 0 0 1px #e1ded6"></td>' : '') +
    '<td valign="middle" style="padding:18px 0 0">' + (so.closing ? '<div style="font-family:Georgia,serif;font-style:italic;font-size:15px;color:#4a4a4a;margin:0 0 4px">' + esc(so.closing) + '</div>' : '') +
    '<div style="font-weight:600;font-size:15.5px;color:#0c1a2e">' + esc(so.name) + '</div>' + (so.title ? '<div style="font-size:13px;color:#6b6b6b">' + esc(so.title) + '</div>' : '') + '</td></tr></table>' : ''
  // A campaign (marketing email) reads like an article: a navy band with the topic, title, standfirst and byline, the
  // cover under it, and a centred footer with small website, X and LinkedIn icons and the unsubscribe link.
  const camp = u.kind === 'campaign'
  const st = ((await currentOrg())?.settings ?? {}) as Record<string, unknown>
  const pub = String(st.public_name || o.company)
  const band = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="band" bgcolor="#111b2e" style="background:#111b2e;padding:40px 36px ' + (u.cover_id ? '28px' : '36px') + '">' +
    (o.logoUrl ? '<img src="' + o.logoUrl + '" alt="" style="max-height:36px;max-width:160px;display:block;margin:0 0 22px">' : '') +
    (u.eyebrow ? '<div style="font-family:Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:#9aa6b8;margin:0 0 14px">' + esc(u.eyebrow) + '</div>' : '') +
    '<h1 class="uh" style="font-family:\'Cormorant Garamond\',Garamond,Georgia,serif;font-weight:500;font-size:38px;line-height:1.12;color:#ffffff;margin:0 0 16px">' + esc(u.title) + '</h1>' +
    (u.lead ? '<div style="font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.6;color:#c9d1dd;margin:0">' + esc(u.lead) + '</div>' : '') + '</td></tr>' +
    // The cover sits half on the navy band and half on the white card (the band's colour stops halfway down the
    // picture). Mail apps without gradients (older Outlook) show it on navy.
    (u.cover_id ? '<tr><td class="bcov" bgcolor="#111b2e" style="padding:0 20px;background-color:#111b2e;background-image:linear-gradient(to bottom,#111b2e 0%,#111b2e 50%,#ffffff 50%,#ffffff 100%)"><img src="' + o.base + '/api/public/media/' + u.cover_id + '" alt="" style="width:100%;display:block;border:0"></td></tr>' : '') + '</table>'
  const soc = (st.campaign_social ?? {}) as { website?: string; x?: string; linkedin?: string }
  const icon = (href: string | undefined, img: string, alt: string) => (href && /^https?:\/\//i.test(href) ? '<a href="' + esc(href) + '" style="display:inline-block;margin:0 7px;text-decoration:none"><img src="' + o.base + '/brand/social/' + img + '.png" width="18" height="18" alt="' + alt + '" style="display:block;width:18px;height:18px;border:0"></a>' : '')
  const icons = icon(soc.website, 'web', 'Website') + icon(soc.x, 'x', 'X') + icon(soc.linkedin, 'linkedin', 'LinkedIn')
  const campFoot = '<div style="max-width:640px;margin:22px 0 0;text-align:center;font-family:Helvetica,Arial,sans-serif">' + (icons ? '<div style="margin:0 0 12px">' + icons + '</div>' : '') +
    '<div style="font-size:11.5px;line-height:1.6;color:#8a8a8a">' + esc(so.footer || 'You are receiving this because you are connected with ' + pub + '.') + '</div>' +
    (o.unsubUrl ? '<div style="margin:10px 0 0"><a href="' + o.unsubUrl + '" style="display:inline-block;font-size:12px;color:#555555;border:1px solid #d6d3cb;padding:6px 14px;text-decoration:none">Unsubscribe</a></div>' : '') + '</div>'
  const inner = camp ? body + sign : head + cover + body + sign
  if (!o.email && camp) return '<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15.5px;line-height:1.65;color:#1d1d1f">' + band + '<div style="padding:28px 0 0">' + inner + '</div></div>'
  if (camp) {
    const mobileC = '<style>img{max-width:100%!important;height:auto}table{max-width:100%}@media only screen and (max-width:600px){.vid{height:190px!important}.wrap{padding:12px 10px!important}.card{padding:22px 18px!important}.band{padding:28px 20px 24px!important}.bcov{padding:0 10px!important}.uh{font-size:28px!important}.two td{display:block!important;width:100%!important;padding:0!important}.tw{overflow-x:auto!important}}</style>'
    return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500&amp;display=swap" rel="stylesheet">' + mobileC + '</head><body style="margin:0;background:#f4f3ef;-webkit-text-size-adjust:100%"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="wrap" align="center" style="padding:24px 12px">' +
      (o.viewUrl ? '<div style="max-width:640px;font-size:12px;color:#8a8a8a;text-align:right;margin:0 0 8px;font-family:Helvetica,Arial,sans-serif"><a href="' + o.viewUrl + '" style="color:#8a8a8a">View in browser</a></div>' : '') +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff"><tr><td>' + band + '</td></tr><tr><td class="card" style="padding:32px 36px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15.5px;line-height:1.7;color:#1d1d1f">' + inner + '</td></tr></table>' +
      campFoot + (o.pixelUrl ? '<img src="' + o.pixelUrl + '" width="1" height="1" alt="" style="display:block">' : '') + '</td></tr></table></body></html>'
  }
  if (!o.email) return '<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15.5px;line-height:1.65;color:#1d1d1f">' + inner + '</div>'
  // Phones: the card fills the width with smaller padding, headings shrink, side-by-side charts stack, wide tables
  // scroll, and pictures never overflow (clients that ignore <style> still get the inline layout).
  const mobile = '<style>img{max-width:100%!important;height:auto}table{max-width:100%}@media only screen and (max-width:600px){.vid{height:190px!important}.wrap{padding:12px 10px!important}.card{padding:22px 18px!important}.uh{font-size:24px!important}.two td{display:block!important;width:100%!important;padding:0!important}.tw{overflow-x:auto!important}.rx a{font-size:20px!important;padding:4px 6px!important}}</style>'
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">' + mobile + '</head><body style="margin:0;background:#f4f3ef;-webkit-text-size-adjust:100%"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="wrap" align="center" style="padding:24px 12px">' +
    (o.viewUrl ? '<div style="max-width:640px;font-size:12px;color:#8a8a8a;text-align:right;margin:0 0 8px;font-family:Helvetica,Arial,sans-serif"><a href="' + o.viewUrl + '" style="color:#8a8a8a">View in browser</a></div>' : '') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff"><tr><td class="card" style="padding:32px 36px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15.5px;line-height:1.65;color:#1d1d1f">' + inner + '</td></tr></table>' +
    (o.viewUrl ? '<table role="presentation" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;margin:14px 0 0"><tr><td style="font-family:Helvetica,Arial,sans-serif;font-size:13px;color:#555;padding:0 0 6px">React to this update</td></tr><tr><td>' + REACTIONS.map(([k, e]) => '<a href="' + o.viewUrl + '?react=' + k + '" style="display:inline-block;text-decoration:none;font-size:22px;line-height:1;padding:8px 10px;margin:0 6px 6px 0;background:#ffffff;border:1px solid #e6e4dd;border-radius:20px">' + e + '</a>').join('') + '<a href="' + o.viewUrl + '?reply=1" style="display:inline-block;font-family:Helvetica,Arial,sans-serif;font-size:13px;color:#1c4f9c;padding:10px 6px">Leave a note</a></td></tr></table>' : '') +
    '<div style="max-width:640px;font-size:11.5px;color:#8a8a8a;margin:14px 0 0;font-family:Helvetica,Arial,sans-serif">' + (so.footer ? esc(so.footer) + (o.hideFinvry ? '' : (' · Sent with ' + businessName() + '.')) : 'Sent by ' + esc(o.company) + (o.hideFinvry ? '.' : (' with ' + businessName() + '.'))) + (o.unsubUrl ? ' <a href="' + o.unsubUrl + '" style="color:#8a8a8a">Unsubscribe</a>' : '') + '</div>' +
    (o.pixelUrl ? '<img src="' + o.pixelUrl + '" width="1" height="1" alt="" style="display:block">' : '') + '</td></tr></table></body></html>'
}
export function blocksText(blocks: Block[]): string { return blocks.filter((b) => b.type === 'text').map((b) => mdPlain(b.md ?? '').replace(/^#+\s|^>\s?/gm, '')).join('\n\n').slice(0, 4000) }
export interface Recipients { lists: string[]; stages: string[]; contacts: string[]; emails: string[]; audiences?: string[] }
// Everyone an update goes to (unique emails), leaving out unsubscribed contacts.
// Links in a reader's email go through the click counter (by their number in the update's list of links); the
// update's own links (web version, reactions, unsubscribe, the open pixel) are left as they are.
export function trackLinks(html: string, base: string, token: string, list: string[]): { html: string; added: boolean } {
  let added = false
  const out = html.replace(/href="(https?:\/\/[^"]+)"/g, (m, url: string) => {
    const raw = url.replace(/&amp;/g, '&')
    if (raw.startsWith(base + '/u/') || raw.startsWith(base + '/unsub/') || raw.startsWith(base + '/api/public/')) return m
    let i = list.indexOf(raw)
    if (i < 0) { if (list.length >= 500) return m; list.push(raw); i = list.length - 1; added = true }
    return 'href="' + base + '/api/public/u/' + token + '/c/' + i + '"'
  })
  return { html: out, added }
}

// Everyone once: a person on several lists, stages or typed in again counts once (emails compared in lower case).
export async function resolveRecipients(r: Recipients): Promise<{ email: string; name: string }[]> {
  const out = new Map<string, string>(), off = new Set<string>()
  const q = await db().query<{ email: string; name: string; subscribed: boolean }>(`SELECT DISTINCT c.email, c.name, c.subscribed FROM crm.contacts c WHERE c.id = ANY($1::uuid[])
      OR EXISTS (SELECT 1 FROM crm.list_members m WHERE m.contact_id = c.id AND m.list_id = ANY($2::uuid[]))
      OR EXISTS (SELECT 1 FROM crm.deals d WHERE d.contact_id = c.id AND d.stage_id = ANY($3::uuid[]))`, [r.contacts, r.lists, r.stages])
  for (const c of q.rows) { const e = c.email.trim().toLowerCase(); if (!c.subscribed) off.add(e); else if (!out.has(e)) out.set(e, c.name) }
  for (const e of off) out.delete(e)
  const blocked = new Set((await db().query<{ email: string }>('SELECT lower(email) AS email FROM crm.contacts WHERE NOT subscribed AND lower(email) = ANY($1::text[])', [r.emails.map((e) => e.trim().toLowerCase())])).rows.map((x) => x.email))
  for (const e of r.emails) { const x = e.trim().toLowerCase(); if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && !blocked.has(x) && !out.has(x)) out.set(x, x.split('@')[0]!) }
  return [...out.entries()].map(([email, name]) => ({ email, name }))
}
