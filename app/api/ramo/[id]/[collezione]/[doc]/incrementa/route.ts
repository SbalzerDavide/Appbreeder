import { rispondiRamo } from '@/lib/kernel/api-ramo-http'

export const runtime = 'nodejs'
type Ctx = { params: Promise<{ id: string; collezione: string; doc: string }> }

async function vai(req: Request, ctx: Ctx, metodo: string) {
  const { id, collezione, doc } = await ctx.params
  return rispondiRamo(req, { metodo, ramo: id, collezione, doc, azione: 'incrementa' })
}
export const POST = (req: Request, ctx: Ctx) => vai(req, ctx, 'POST')
export const DELETE = (req: Request, ctx: Ctx) => vai(req, ctx, 'DELETE')
