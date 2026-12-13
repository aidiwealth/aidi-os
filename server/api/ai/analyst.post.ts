// The AI analyst chat (Aidi OS and Finvry). Short history, read tools under the person's access, a calculator, and
// proposed actions they confirm (/api/ai/act). Each conversation is saved for
// the person who had it, so they can start a new one and come back to this one later.
import { z } from 'zod'
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  // Wealth clients: Aidi AI answers only from their own account (server/utils/wm-ai.ts), never the analyst's tools.
  const wcOnly = user.roles.length > 0 && user.roles.every((r) => r === 'wealth_client')
  const wcId = wcOnly ? await wmClientOfUser(user.userId) : null
  if (wcOnly) {
    if (!wcId) throw apiError('not_found', 'Your wealth account is not set up yet.', 404)
    const cl = (await db().query<{ country: 'US' | 'NG' }>('SELECT country FROM wm.clients WHERE id = $1', [wcId])).rows[0]
    if ((await wmSettings())[cl?.country ?? 'US']?.client_ai === false) throw apiError('forbidden', 'Aidi AI is not switched on for your account yet.', 403)
  }
  await rateLimit('analyst', user.userId, 60, 60 * 60 * 1000)
  const Act = z.object({ type: z.string().max(20), path: z.string().max(200).optional(), label: z.string().max(60), kind: z.string().max(40).optional(), args: z.record(z.string(), z.unknown()).optional(), summary: z.string().max(300).optional(), done: z.boolean().optional() })
  const b = z.object({ messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000), actions: z.array(Act).max(6).optional() })).min(1).max(60), path: z.string().max(200).default('/'), chat_id: z.string().uuid().nullable().optional() }).safeParse(await readBody(event))
  if (!b.success) throw apiError('invalid', 'Invalid request.')
  // A thorough answer can take several look-ups, longer than a web request may stay open: it runs in the background
  // and the panel follows it (/api/ai-jobs/:id).
  const job = await startAiJob(event, 'analyst', user.userId, async (set) => {
    await set('thinking')
    const hist = b.data.messages.map((m) => ({ role: m.role, content: m.content }))
    const r = wcId ? await clientAiReply(event, wcId, hist) : await analystReply(event, hist, b.data.path)
    const all = [...b.data.messages, { role: 'assistant' as const, content: r.text, actions: r.actions as z.infer<typeof Act>[] }].slice(-60)
    let chatId = b.data.chat_id ?? null
    if (chatId && !(await db().query('UPDATE core.ai_chats SET messages = $3, updated_at = now() WHERE id = $1 AND user_id = $2', [chatId, user.userId, JSON.stringify(all)])).rowCount) chatId = null
    if (!chatId) {
      const first = b.data.messages.find((m) => m.role === 'user')?.content ?? 'Conversation'
      chatId = (await one<{ id: string }>('INSERT INTO core.ai_chats (user_id, title, messages) VALUES ($1,$2,$3) RETURNING id', [user.userId, first.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Conversation', JSON.stringify(all)])).id
    }
    return { ...r, chat_id: chatId }
  }, (e) => aiJobError(e, []))
  return { job }
})
