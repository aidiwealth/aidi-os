// Some spreadsheet writers (openpyxl, a few exporters) store a sheet's cell notes in places exceljs does not read
// (e.g. xl/comments/comment1.xml, linked by an absolute path), and exceljs then fails with "Cannot read properties of
// undefined (reading 'comments')", so uploading the file broke with a server error. Notes are never needed to read
// figures, so their links are dropped (and other absolute part paths made relative) before reading. A file with nothing
// to fix is returned as it is.
export async function fixXlsx(buf: Buffer): Promise<Buffer> {
  try {
    const { default: JSZip } = await import('jszip')
    const zip = await JSZip.loadAsync(buf)
    let changed = false
    for (const name of Object.keys(zip.files)) {
      const m = name.match(/^xl\/(?:([^/]+)\/)?_rels\/([^/]+)\.rels$/)
      if (!m) continue
      const xml = await zip.file(name)!.async('string')
      let out = xml
      if (m[1] === 'worksheets') out = out.replace(/<Relationship\b[^>]*relationships\/(?:comments|vmlDrawing)"[^>]*\/>/g, '')
      // From xl/<folder>/_rels the parts sit one level up (../); from xl/_rels they sit beside it.
      out = out.replace(/Target="\/xl\/([^"]+)"/g, (_, p: string) => 'Target="' + (m[1] ? '../' : '') + p + '"')
      if (out === xml) continue
      zip.file(name, out); changed = true
      if (m[1] === 'worksheets') {
        const sheet = 'xl/worksheets/' + m[2]
        const sx = await zip.file(sheet)?.async('string')
        if (sx) zip.file(sheet, sx.replace(/<legacyDrawing\b[^>]*\/>/g, ''))
      }
    }
    return changed ? await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) : buf
  } catch { return buf }
}
