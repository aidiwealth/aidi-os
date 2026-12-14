// Text documents (minutes, agreements, SAFEs, vouchers, letters) as a typeset PDF in the site's typeface (Instrument
// Sans): optional brand logo, centred title, section headings (##), subheadings (###), paragraphs with bold runs, notes,
// tables, signature blocks, page numbers. Several documents go into one file, each starting on a new page.
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import type { Drawing } from './inline-charts'
const clean = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2022/g, '-').replace(/\u2026/g, '...').replace(/\u20A6/g, 'NGN ').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '')
// Text written in the app's editor can carry HTML tables (<table><tr><td><p>…), escaped characters and pictures in
// the middle of a line. Make it plain: tables become | rows |, pictures get their own line, tags and entities go.
const ent = (t: string) => t.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&')
export function normalizeDocMd(md: string): string {
  let t = md.replace(/<table[\s\S]*?<\/table>/gi, (tb) => {
    const rows = [...tb.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1]!.matchAll(/<t([hd])[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => ent(c[2]!.replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>\s*<p[^>]*>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\|/g, '/').replace(/\s+/g, ' ').trim()))
    return rows.length ? '\n' + rows.map((r) => '| ' + r.join(' | ') + ' |').join('\n') + '\n' : ''
  })
  t = t.replace(/!\[([^\]]*)\]\((\S+?)\)/g, (_m, alt: string, url: string) => '\n![' + alt.replace(/\s+/g, ' ') + '](' + url + ')\n')
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6])>/gi, '\n').replace(/<[^>]+>/g, '')
  return ent(t).replace(/\\([\\`*_{}\[\]()#+\-.!|$>])/g, '$1').replace(/\n{3,}/g, '\n\n')
}
// stats: a row of headline figures under the details panel (large value, small label).
export interface DocHeader { eyebrow?: string; badge?: string; fields: { label: string; value: string; wide?: boolean }[]; stats?: { label: string; value: string }[] }
// style 'memo': an investment memo's cover block (eyebrow, large title, company and date) and navy table headings.
export async function legalPdf(company: string, docs: { title: string; md: string; header?: DocHeader }[], opts: { logo?: 'aidi' | 'finvry' | null; font?: 'garamond'; style?: 'memo'; ownLogo?: { data: Buffer; ext: 'png' | 'jpeg' } | null; accent?: string | null; drawings?: Record<string, Drawing> } = {}): Promise<Uint8Array> {
  docs = docs.map((d) => ({ ...d, md: normalizeDocMd(d.md) }))
  const pdf = await PDFDocument.create(); pdf.registerFontkit(fontkit)
  pdf.setTitle(docs.map((d) => d.title).join(' + ')); pdf.setProducer(opts.logo === 'aidi' ? 'Aidi OS' : businessName()); pdf.setCreator(clean(company))
  // Aidi client documents (wealth reports) can be set in Garamond; everything else keeps the site's typeface.
  const F = opts.font === 'garamond' ? { regular: GARAMOND_TTF.regular, semibold: GARAMOND_TTF.semibold, italic: GARAMOND_TTF.regular } : INSTRUMENT_TTF
  const reg = await pdf.embedFont(Buffer.from(F.regular, 'base64'), { subset: true }), bold = await pdf.embedFont(Buffer.from(F.semibold, 'base64'), { subset: true })
  const ital = await pdf.embedFont(Buffer.from(F.italic, 'base64'), { subset: true }), sans = reg
  // A company's own logo (Settings) takes the letterhead in place of the Aidi or Finvry mark.
  const own = opts.ownLogo ? await (opts.ownLogo.ext === 'png' ? pdf.embedPng(opts.ownLogo.data) : pdf.embedJpg(opts.ownLogo.data)).catch(() => null) : null
  const lg = own ? { w: own.width, h: own.height } : opts.logo ? LOGO_PNG[opts.logo] : null, logo = own ?? (lg && opts.logo ? await pdf.embedPng(Buffer.from(LOGO_PNG[opts.logo]!.b64, 'base64')) : null)
  const W = 612, H = 792, M = 64, maxW = W - M * 2, ink = rgb(0.08, 0.09, 0.12), brand = /^#[0-9a-f]{6}$/i.test(opts.accent ?? '') ? opts.accent! : null
  const navy = brand ? rgb(parseInt(brand.slice(1, 3), 16) / 255, parseInt(brand.slice(3, 5), 16) / 255, parseInt(brand.slice(5, 7), 16) / 255) : rgb(12 / 255, 26 / 255, 46 / 255), blue = brand ? navy : rgb(28 / 255, 84 / 255, 125 / 255), rule = rgb(0.86, 0.88, 0.91)
  let page!: PDFPage, y = 0
  const newPage = () => { page = pdf.addPage([W, H]); y = H - M }
  const need = (h: number) => { if (y - h < M) newPage() }
  // words with fonts; wraps across fonts; optional justification
  const para = (runs: { t: string; f: PDFFont }[], size = 11, indent = 0, lead = 15, justify = true) => {
    // words are lists of segments so punctuation right after a bold run stays attached ("2026," not "2026 ,")
    type Seg = { w: string; f: PDFFont }; const words: Seg[][] = []; let sp = true
    for (const r of runs) { const txt = clean(r.t); if (/^\s/.test(txt)) sp = true
      for (const p of txt.split(/(\s+)/)) { if (!p) continue; if (/^\s+$/.test(p)) { sp = true; continue } if (!sp && words.length) words[words.length - 1]!.push({ w: p, f: r.f }); else words.push([{ w: p, f: r.f }]); sp = false } }
    const wOf = (k: Seg[]) => k.reduce((a, s) => a + s.f.widthOfTextAtSize(s.w, size), 0)
    let line: Seg[][] = [], width = 0
    const space = reg.widthOfTextAtSize(' ', size)
    const draw = (ws: Seg[][], last: boolean) => {
      need(lead); let x = M + indent
      const textW = ws.reduce((a, k) => a + wOf(k), 0), gaps = ws.length - 1
      const gap = justify && !last && gaps > 0 ? Math.min((maxW - indent - textW) / gaps, space * 3) : space
      for (const k of ws) { for (const s of k) { page.drawText(s.w, { x, y, size, font: s.f, color: ink }); x += s.f.widthOfTextAtSize(s.w, size) } x += gap }
      y -= lead
    }
    for (const k of words) { const ww = wOf(k); if (line.length && width + space + ww > maxW - indent) { draw(line, false); line = []; width = 0 } width += (line.length ? space : 0) + ww; line.push(k) }
    if (line.length) draw(line, true)
  }
  const runs = (s: string, base: PDFFont = reg) => s.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((p) => (p.startsWith('**') ? { t: p.slice(2, -2), f: bold } : { t: p.replace(/\*/g, ''), f: base }))
  // Pictures in the text (![alt](url)): charts placed from the figures are drawn as shapes (sharp at any size); uploaded
  // PNG and JPG images are embedded. Anything else is left out.
  const pics = new Map<string, { chart?: Drawing; img?: Awaited<ReturnType<typeof pdf.embedPng>> }>()
  for (const doc of docs) for (const m of doc.md.matchAll(/!\[[^\]]*\]\((\S+?)\)/g)) {
    const url = m[1]!; if (pics.has(url)) continue
    // Charts drawn by the caller and placed with ![alt](drawing:key).
    if (url.startsWith('drawing:')) { const d = opts.drawings?.[url.slice(8)]; if (d) pics.set(url, { chart: d }); continue }
    try {
      const ch = /\/api\/public\/charts\/([0-9a-f-]{36})\.svg/.exec(url), md = /\/api\/public\/media\/([0-9a-f-]{36})/.exec(url)
      if (ch) { const c = await chartById(ch[1]!); if (c?.drawing) pics.set(url, { chart: c.drawing }) }
      else if (md) {
        const d = (await asPlatform(() => db().query<{ storage_key: string; mime_type: string }>('SELECT storage_key, mime_type FROM core.documents WHERE id = $1 AND public_media', [md[1]]))).rows[0]
        if (d && /image\/(png|jpeg)/.test(d.mime_type)) { const b = await getObject(d.storage_key); pics.set(url, { img: d.mime_type === 'image/png' ? await pdf.embedPng(b) : await pdf.embedJpg(b) }) }
      }
    } catch { /* left out */ }
  }
  const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255)
  const picture = (url: string) => {
    const p = pics.get(url); if (!p) return
    if (p.img) { const sc = Math.min(1, maxW / p.img.width, 360 / p.img.height), w = p.img.width * sc, h = p.img.height * sc; need(h + 12); page.drawImage(p.img, { x: M, y: y - h, width: w, height: h }); y -= h + 14; return }
    const d = p.chart!, sc = maxW / d.w, h = d.h * sc; need(h + 16)
    const top = y, X = (x: number) => M + x * sc, Y = (yy: number) => top - yy * sc
    for (const s of d.shapes) {
      if (s.t === 'rect') page.drawRectangle({ x: X(s.x), y: Y(s.y + s.h), width: s.w * sc, height: s.h * sc, color: hex(s.fill) })
      else if (s.t === 'line') page.drawLine({ start: { x: X(s.x1), y: Y(s.y1) }, end: { x: X(s.x2), y: Y(s.y2) }, thickness: s.width * sc, color: hex(s.stroke) })
      else if (s.t === 'poly') for (let i = 1; i < s.pts.length; i++) page.drawLine({ start: { x: X(s.pts[i - 1]![0]), y: Y(s.pts[i - 1]![1]) }, end: { x: X(s.pts[i]![0]), y: Y(s.pts[i]![1]) }, thickness: s.width * sc, color: hex(s.stroke) })
      else if (s.t === 'dot') page.drawCircle({ x: X(s.x), y: Y(s.y), size: s.r * sc, color: hex(s.fill) })
      else if (s.t === 'path') page.drawSvgPath(s.d, { x: M, y: top, scale: sc, color: hex(s.fill), opacity: s.opacity ?? 1, borderWidth: 0 })
      else { const f = s.bold ? bold : reg, t = clean(s.s), size = s.size * sc, tw = f.widthOfTextAtSize(t, size); page.drawText(t, { x: X(s.x) - (s.anchor === 'middle' ? tw / 2 : s.anchor === 'end' ? tw : 0), y: Y(s.y), size, font: f, color: hex(s.fill) }) }
    }
    y -= h + 16
  }
  for (const doc of docs) {
    newPage()
    if (logo && lg) {
      // Letterhead: logo left, company right (vertically centred on the logo), a rule, then room before the title.
      const lh = own ? Math.min(34, 140 * lg.h / lg.w) : 26, lw = lh * lg.w / lg.h, top = H - 54
      page.drawImage(logo, { x: M, y: top - lh, width: lw, height: lh })
      const c = clean(company), cw = sans.widthOfTextAtSize(c, 9); page.drawText(c, { x: W - M - cw, y: top - lh / 2 - 3, size: 9, font: sans, color: rgb(0.45, 0.45, 0.45) })
      const ry = top - lh - 18; page.drawLine({ start: { x: M, y: ry }, end: { x: W - M, y: ry }, thickness: 0.6, color: rule }); y = ry - 40
    }
    if (opts.style === 'memo' && !doc.header) {
      page.drawText('INVESTMENT MEMO', { x: M, y, size: 8.5, font: bold, color: blue }); y -= 30
      const ts = 26, tl: string[] = []; let cur = ''
      for (const w of clean(doc.title).split(/\s+/)) { const t = cur ? cur + ' ' + w : w; if (bold.widthOfTextAtSize(t, ts) > maxW && cur) { tl.push(cur); cur = w } else cur = t } if (cur) tl.push(cur)
      for (const t of tl) { page.drawText(t, { x: M, y, size: ts, font: bold, color: navy }); y -= ts + 6 }
      const sub = clean(company) + '  ·  ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) + '  ·  Confidential'
      y -= 4; page.drawText(sub, { x: M, y, size: 10, font: reg, color: rgb(0.36, 0.39, 0.44) }); y -= 18
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.2, color: navy }); y -= 30
    }
    if (doc.header) {
      // Title block: small eyebrow, large left-aligned title (wraps), a status badge, then a tinted panel of details.
      const h = doc.header
      if (h.eyebrow) { page.drawText(clean(h.eyebrow).toUpperCase(), { x: M, y, size: 8.5, font: bold, color: blue }); y -= 22 }
      const ts = 21, words = clean(doc.title).split(/\s+/), tl: string[] = []; let cur = ''
      const badgeW = h.badge ? bold.widthOfTextAtSize(h.badge.toUpperCase(), 8) + 16 : 0
      for (const w of words) { const t = cur ? cur + ' ' + w : w; if (bold.widthOfTextAtSize(t, ts) > maxW - badgeW - 10 && cur) { tl.push(cur); cur = w } else cur = t } if (cur) tl.push(cur)
      tl.forEach((t, i) => { page.drawText(t, { x: M, y, size: ts, font: bold, color: navy }); if (i === 0 && h.badge) { const bx = W - M - badgeW; page.drawRectangle({ x: bx, y: y - 3, width: badgeW, height: 16, color: rgb(1, 0.965, 0.9) }); page.drawText(h.badge.toUpperCase(), { x: bx + 8, y: y + 2, size: 8, font: bold, color: rgb(0.65, 0.4, 0.04) }) } y -= ts + 5 })
      y -= 12
      if (h.fields.length) {
        const pad = 14, colW = (maxW - pad * 2 - 16) / 2, ls = 7.5, vs = 10, vl = 13.5
        const wrapV = (t: string, w: number) => { const out: string[] = []; let c2 = ''; for (const x of clean(t).split(/\s+/).filter(Boolean)) { const t2 = c2 ? c2 + ' ' + x : x; if (reg.widthOfTextAtSize(t2, vs) > w && c2) { out.push(c2); c2 = x } else c2 = t2 } if (c2) out.push(c2); return out.length ? out : ['-'] }
        type Cell = { label: string; lines: string[]; wide: boolean }
        const rows: Cell[][] = []; let row: Cell[] = []
        for (const fl of h.fields) { const wide = !!fl.wide; const cell = { label: fl.label, lines: wrapV(fl.value, wide ? maxW - pad * 2 : colW), wide }; if (wide) { if (row.length) rows.push(row); rows.push([cell]); row = [] } else { row.push(cell); if (row.length === 2) { rows.push(row); row = [] } } }
        if (row.length) rows.push(row)
        const rh = (r: Cell[]) => 16 + Math.max(...r.map((c) => c.lines.length)) * vl
        const total = rows.reduce((a, r) => a + rh(r), 0) + pad * 2 - 2
        need(total + 10)
        page.drawRectangle({ x: M, y: y - total, width: maxW, height: total, color: rgb(238 / 255, 244 / 255, 249 / 255) })
        page.drawRectangle({ x: M, y: y - total, width: 3, height: total, color: blue })
        let yy = y - pad - 4
        for (const r of rows) { r.forEach((c, i) => { const x = M + pad + 4 + (c.wide ? 0 : i * (colW + 16)); page.drawText(c.label.toUpperCase(), { x, y: yy, size: ls, font: bold, color: rgb(0.42, 0.45, 0.5) }); c.lines.forEach((ln, k) => page.drawText(ln, { x, y: yy - 13 - k * vl, size: vs, font: reg, color: ink })) }); yy -= rh(r) }
        y -= total + 22
      }
      if (h.stats?.length) {
        const n = h.stats.length, gap = 10, tw = (maxW - gap * (n - 1)) / n, th = 56
        need(th + 10)
        h.stats.forEach((st, i) => {
          const x = M + i * (tw + gap)
          page.drawRectangle({ x, y: y - th, width: tw, height: th, borderColor: rule, borderWidth: 0.8 })
          let v = clean(st.value), vs2 = 17; while (vs2 > 10 && bold.widthOfTextAtSize(v, vs2) > tw - 20) vs2 -= 1
          page.drawText(v, { x: x + 10, y: y - 24, size: vs2, font: bold, color: navy })
          page.drawText(clean(st.label).toUpperCase(), { x: x + 10, y: y - th + 12, size: 7, font: bold, color: rgb(0.42, 0.45, 0.5) })
        })
        y -= th + 26
      }
    }
    const lines = doc.md.split(/\r?\n/)
    let tbl: string[][] = []
    const flushTable = () => {
      if (!tbl.length) return
      const cols = Math.max(...tbl.map((r) => r.length)), size = cols > 6 ? 8 : 9, pad = cols > 6 ? 5 : 6
      // Number columns are as wide as their widest figure, so figures never run into each other (only their headings
      // wrap); text columns share what is left, by how much they hold, and wrap. Numbers are right-aligned.
      const txt = (r: string[], c: number) => clean(r[c] ?? '').replace(/\*\*/g, '')
      const isNum = (s: string) => /^[-–(]?[$€£₦]?[\d.,]+[)%xMkK]?(\s?\(\d+\))?$|^[-–]$/.test(s.replace(/\s/g, ''))
      const right = Array.from({ length: cols }, (_, c) => { const b = tbl.slice(1).map((r) => txt(r, c)).filter(Boolean); return c > 0 && b.length > 0 && b.filter(isNum).length > b.length / 2 })
      const wordMax = (c: number, ri0 = 0) => Math.max(0, ...tbl.slice(ri0).flatMap((r, ri) => txt(r, c).split(/\s+/).map((w) => (ri + ri0 === 0 ? bold : reg).widthOfTextAtSize(w, size))))
      const bodyMax = (c: number) => Math.max(0, ...tbl.slice(1).map((r) => reg.widthOfTextAtSize(txt(r, c), size)))
      const gap = 8
      const fixed = Array.from({ length: cols }, (_, c) => (right[c] ? Math.max(bodyMax(c), wordMax(c)) + pad * 2 + gap : 0))
      const want = Array.from({ length: cols }, (_, c) => (right[c] ? 0 : Math.min(maxW * 0.6, Math.max(24, ...tbl.map((r, ri) => (ri === 0 ? bold : reg).widthOfTextAtSize(txt(r, c), size) + pad * 2)))))
      const fixedTot = fixed.reduce((a, b) => a + b, 0), wantTot = want.reduce((a, b) => a + b, 0), left = maxW - fixedTot
      let cws: number[]
      if (left >= wantTot) cws = Array.from({ length: cols }, (_, c) => (right[c] ? fixed[c]! : want[c]! + (c === right.indexOf(false) ? left - wantTot : 0)))
      else if (left > 0 && wantTot > 0) { const minT = Array.from({ length: cols }, (_, c) => (right[c] ? 0 : wordMax(c) + pad * 2)); const room = Math.max(0, left - minT.reduce((a, b) => a + b, 0)), extra = want.map((w, c) => Math.max(0, w - minT[c]!)), et = extra.reduce((a, b) => a + b, 0) || 1
        cws = Array.from({ length: cols }, (_, c) => (right[c] ? fixed[c]! : minT[c]! + extra[c]! * Math.min(1, room / et))) }
      else { const all = Array.from({ length: cols }, (_, c) => (right[c] ? fixed[c]! : want[c]!)), at = all.reduce((a, b) => a + b, 0); cws = all.map((w) => w * maxW / at) }
      const cx = (c: number) => cws.slice(0, c).reduce((a, b) => a + b, 0)
      tbl.forEach((row, ri) => {
        const font = ri === 0 ? bold : reg
        const cells = Array.from({ length: cols }, (_, c) => clean(row[c] ?? '').replace(/\*\*/g, ''))
        const wrapped = cells.map((cell, c) => { const out: string[] = []; let line = ''; for (const w of cell.split(/\s+/).filter(Boolean)) { const t2 = line ? line + ' ' + w : w; if (font.widthOfTextAtSize(t2, size) > cws[c]! - pad * 2 && line) { out.push(line); line = w } else line = t2 } if (line) out.push(line); return out.length ? out : [''] })
        const h = Math.max(...wrapped.map((w) => w.length)) * (size + 3) + pad * 2
        need(h)
        const memo = opts.style === 'memo'
        if (ri === 0) page.drawRectangle({ x: M, y: y - h + size + 2, width: maxW, height: h, color: memo ? navy : rgb(0.93, 0.95, 0.98) })
        else if (memo && ri % 2 === 0) page.drawRectangle({ x: M, y: y - h + size + 2, width: maxW, height: h, color: rgb(0.965, 0.961, 0.945) })
        wrapped.forEach((ls, c) => ls.forEach((s, k) => page.drawText(s, { x: right[c] ? M + cx(c) + cws[c]! - pad - font.widthOfTextAtSize(s, size) : M + cx(c) + pad, y: y - pad - k * (size + 3), size, font, color: memo && ri === 0 ? rgb(1, 1, 1) : ink })))
        page.drawLine({ start: { x: M, y: y - h + size + 2 }, end: { x: M + maxW, y: y - h + size + 2 }, thickness: 0.4, color: rgb(0.8, 0.8, 0.8) })
        y -= h
      })
      y -= 8; tbl = []
    }
    for (const raw of lines) {
      const l = raw.trim()
      if (/^\|.*\|$/.test(l)) { if (!/^\|[\s:|-]+\|$/.test(l)) tbl.push(l.slice(1, -1).split('|').map((c) => c.trim())); continue }
      flushTable()
      if (!l) { y -= 5; continue }
      const im = /^!\[[^\]]*\]\((\S+?)\)$/.exec(l); if (im) { picture(im[1]!); continue }
      // Headings: bold markers inside them are dropped. A memo sets its sections (# or ##) large, with a rule.
      if (/^#{1,4} /.test(l)) { const lv = /^(#+) /.exec(l)![1]!.length, t = clean(l.replace(/^#+ /, '').replace(/\*\*/g, '').trim())
        if (opts.style === 'memo' && lv <= 2) { y -= 10; need(44); page.drawText(t, { x: M, y, size: 15, font: bold, color: navy }); page.drawLine({ start: { x: M, y: y - 7 }, end: { x: W - M, y: y - 7 }, thickness: 0.5, color: rule }); y -= 26; continue }
        if (lv === 1) { need(40); const s2 = 18, tw = bold.widthOfTextAtSize(t, s2); page.drawText(t, { x: (W - tw) / 2, y, size: s2, font: bold, color: navy }); y -= 28; continue }
        // A section heading is never left alone at the foot of a page: it needs room for a few lines under it.
        if (lv === 2) { y -= 8; need(110); page.drawText(t, { x: M, y, size: 13, font: bold, color: navy }); page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.5, color: rule }); y -= 22; continue }
        y -= 4; need(30); page.drawText(t, { x: M, y, size: 11, font: bold, color: blue }); y -= 16; continue }
      if (l.startsWith('> ')) { const startY = y; const top = y + 11; para([{ t: l.slice(2), f: ital }], 9, 10, 12, false); page.drawRectangle({ x: M, y: y + 6, width: 2, height: top - y - 6, color: rgb(0.11, 0.31, 0.61) }); void startY; y -= 4; continue }
      if (/^\*\*[^*]+\*\*$/.test(l) && !/^\*\*\(/.test(l)) { const t = clean(l.slice(2, -2)); need(18); if (/^(Company|Investor|Agreed|Accepted)/.test(t)) { y -= 8; need(110) } const tw = bold.widthOfTextAtSize(t, 11); page.drawText(t, { x: /SAFE|Valuation|Discount|MFN/.test(t) && !/^(Company|Investor)/.test(t) ? (W - tw) / 2 : M, y, size: 11, font: bold, color: ink }); y -= 16; continue }
      if (/^(By|Name|Title|Date|Email):/.test(l)) { para(runs(l), 11, 0, 17, false); continue }
      if (/^[A-Z0-9 ,.()'"-]{40,}$/.test(l)) { para([{ t: l, f: bold }], 8.5, 0, 11, true); continue }
      const li = l.match(/^(?:[-*]|\d+[.)])\s+(.*)$/)
      if (li) { const num = l.match(/^(\d+)[.)]/)?.[1]; need(15); if (num) page.drawText(num + '.', { x: M + 4, y, size: 10.5, font: reg, color: ink }); else page.drawCircle({ x: M + 7, y: y + 3.5, size: 1.8, color: ink }); para(runs(li[1]!), 10.5, 18, 15, false); continue }
      para(runs(l), 10.5, 0, 15, false)
    }
    flushTable()
  }
  const pages = pdf.getPages()
  pages.forEach((p, i) => { const t = clean(company) + '  ·  page ' + (i + 1) + ' of ' + pages.length; p.drawText(t, { x: (W - sans.widthOfTextAtSize(t, 8)) / 2, y: 36, size: 8, font: sans, color: rgb(0.45, 0.45, 0.45) }) })
  return pdf.save()
}
