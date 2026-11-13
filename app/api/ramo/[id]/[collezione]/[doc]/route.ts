import { rispondiRamo } from '@/lib/kernel/api-ramo-http'

export const runtime = 'nodejs'
type Ctx = { params: Promise<{ id: string; collezione: string; doc: string }> }

async function vai(req: Request, ctx: Ctx, metodo: string) {
  const { id, collezione, doc } = await ctx.params
  return rispondiRamo(req, { metodo, ramo: id, collezione, doc })
}
export const GET = (req: Request, ctx: Ctx) => vai(req, ctx, 'GET')
export const PATCH = (req: Request, ctx: Ctx) => vai(req, ctx, 'PATCH')
export const DELETE = (req: Request, ctx: Ctx) => vai(req, ctx, 'DELETE')
