// Money → Statements: each month's opening, money in, money out and closing for the chosen year.
export default defineEventHandler(async (event) => {
  const { c } = await moneyCtx(event)
  const year = Number(getQuery(event).year) || new Date().getUTCFullYear()
  return inAidi(async () => ({ year, ...(await statementMonths(c.id, await moneyBalance(c.id), year)) }))
})
