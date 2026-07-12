import { createKernelClient, initSchema } from '../lib/kernel/db'

async function main() {
  const client = createKernelClient()
  await initSchema(client)
  const branches = await client.execute("SELECT id FROM branches WHERE status='alive'")
  console.log('Schema inizializzato. Rami vivi:', branches.rows.map((r) => r.id).join(', '))
  client.close()
}

main().catch((e) => { console.error(e); process.exit(1) })
