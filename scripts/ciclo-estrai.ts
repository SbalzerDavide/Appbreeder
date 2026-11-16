import fs from 'node:fs'
import path from 'node:path'
import { getDb } from '../lib/kernel/db'
import { estraiFinestra } from '../lib/ciclo/estrai'
import { ultimaFinestra, chiudiFinestra } from '../lib/ciclo/finestra'

// Uso: npm run ciclo:estrai -- --out <dir> [--da <ms>|auto] [--a <ms>] [--chiudi <esecutore>]

function arg(nome: string): string | undefined {
  const i = process.argv.indexOf(`--${nome}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main(): Promise<number> {
  const out = arg('out')
  if (!out) {
    console.error('Uso: npm run ciclo:estrai -- --out <cartella> [--da <ms>|auto] [--a <ms>] [--chiudi <esecutore>]')
    return 1
  }
  const db = getDb()
  const daArg = arg('da') ?? 'auto'
  const da = daArg === 'auto' ? await ultimaFinestra(db) : Number(daArg)
  const a = arg('a') !== undefined ? Number(arg('a')) : Date.now()
  if (!Number.isFinite(da) || !Number.isFinite(a) || a < da) {
    console.error(`Finestra non valida: da=${daArg}, a=${arg('a') ?? 'ora'}.`)
    return 1
  }
  const estratto = await estraiFinestra(db, { da, a })
  fs.mkdirSync(out, { recursive: true })
  const riepilogo = {
    da, a,
    rami: estratto.rami.map((r) => ({ id: r.id, sessioni: r.sessioni, utenti: r.utenti, sopraSoglia: r.sopraSoglia })),
    lobby: estratto.lobby,
  }
  fs.writeFileSync(path.join(out, 'riepilogo.json'), JSON.stringify(riepilogo, null, 2))
  for (const r of estratto.rami) {
    fs.writeFileSync(path.join(out, `estratto-${r.id}.json`), JSON.stringify(r, null, 2))
  }
  const esecutore = arg('chiudi')
  if (esecutore) await chiudiFinestra(db, { da, a, esecutore })
  console.log(JSON.stringify(riepilogo, null, 2))
  return 0
}

main().then((c) => { process.exitCode = c }, (e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 })
