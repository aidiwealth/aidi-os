// Signed-in users: a document from the page, or an invoice rebuilt from one they may open.
export default defineEventHandler(async (event) => { await requireUser(event); return renderPdfRequest(event) })
