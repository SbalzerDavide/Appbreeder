import fs from 'node:fs'
import path from 'node:path'
import { caricaLibrerie } from '../lib/kernel/semi/librerie'
import { validaSeme } from '../lib/kernel/semi/validatore'

// Uso: npm run valida-seme -- <cartella-del-seme | file.html>
// Esce con codice 1 se il seme viola il contratto (o se non si può leggere).

function main(): number {
  const arg = process.argv[2]
  if (!arg) {
    console.error('Uso: npm run valida-seme -- <cartella-del-seme | percorso/index.html>')
    return 1
  }
  let file = path.resolve(arg)
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
  if (!fs.existsSync(file)) {
    console.error(`File non trovato: ${file}. Un seme è una cartella che contiene un solo index.html.`)
    return 1
  }
  const html = fs.readFileSync(file, 'utf8')
  const { errori, avvisi, dichiarazione } = validaSeme(html, caricaLibrerie())

  const mostrato = path.relative(process.cwd(), file)
  console.log(`Seme: ${mostrato && !mostrato.startsWith('..') ? mostrato : file}${dichiarazione ? ` — «${dichiarazione.nome}»` : ''}`)
  for (const e of errori) console.log(`ERRORE: ${e}`)
  for (const a of avvisi) console.log(`AVVISO: ${a}`)
  if (errori.length) {
    console.log(`\n${errori.length} errori, ${avvisi.length} avvisi: il seme non rispetta il contratto (engine/CONTRATTO-SEME.md). Correggi gli errori e rilancia.`)
    return 1
  }
  console.log(`\nNessun errore${avvisi.length ? `, ${avvisi.length} avvisi` : ''}: il seme rispetta il contratto.`)
  return 0
}

process.exitCode = main()
