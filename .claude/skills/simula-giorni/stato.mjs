// Stato dei giorni virtuali della skill simula-giorni (`.sim-utenti/state.json`):
// `{ day, branchLastActive }`. La finestra della notte non sta qui: la tiene il kernel nella
// tabella `cicli` (`ciclo:estrai --da auto`). Comando deterministico per l'agente esecutore:
// stampa sempre un JSON su stdout.
//
// Uso (dalla radice del progetto):
//   node .claude/skills/simula-giorni/stato.mjs leggi <simDir>
//     → { day, branchLastActive }   (sola lettura; senza state.json: day 0)
//   node .claude/skills/simula-giorni/stato.mjs chiudi <simDir> <riepilogo.json> <giorno> [--soglia <giorni>]
//     → { day, archiviare, branchLastActive }
//     Registra la notte <giorno>: day = <giorno>; branchLastActive[id] = <giorno> per ogni ramo
//     del riepilogo con sessioni > 0, e per i rami visti per la prima volta; `archiviare` elenca
//     i rami del riepilogo fermi da almeno <soglia> giorni virtuali (default 7), mai tutti: se lo
//     sarebbero tutti, resta fuori quello attivo più di recente (l'ultimo ramo vivo non si
//     archivia; ciclo:archivia lo rifiuterebbe comunque).
import fs from 'node:fs'
import path from 'node:path'

function fallisci(messaggio) {
  console.error(messaggio)
  process.exit(1)
}

function leggiStato(simDir) {
  const file = path.join(simDir, 'state.json')
  if (!fs.existsSync(file)) return { day: 0, branchLastActive: {} }
  const s = JSON.parse(fs.readFileSync(file, 'utf8'))
  return {
    day: Number.isInteger(s.day) ? s.day : 0,
    branchLastActive: s.branchLastActive && typeof s.branchLastActive === 'object' ? s.branchLastActive : {},
  }
}

const [comando, simDir, ...resto] = process.argv.slice(2)
if (!simDir) fallisci('Uso: stato.mjs leggi <simDir> | chiudi <simDir> <riepilogo.json> <giorno> [--soglia <giorni>]')

if (comando === 'leggi') {
  console.log(JSON.stringify(leggiStato(simDir)))
} else if (comando === 'chiudi') {
  const [riepilogoPath, giornoArg, flag, sogliaArg] = resto
  const giorno = Number(giornoArg)
  const soglia = flag === '--soglia' ? Number(sogliaArg) : 7
  if (!riepilogoPath || !Number.isInteger(giorno) || giorno < 1 || !Number.isInteger(soglia) || soglia < 1) {
    fallisci('Uso: stato.mjs chiudi <simDir> <riepilogo.json> <giorno> [--soglia <giorni>]')
  }
  const stato = leggiStato(simDir)
  if (giorno < stato.day) fallisci(`Giorno ${giorno} già passato: state.json è al giorno ${stato.day}.`)
  const riepilogo = JSON.parse(fs.readFileSync(riepilogoPath, 'utf8'))
  const ultimo = { ...stato.branchLastActive }
  const archiviare = []
  for (const r of riepilogo.rami ?? []) {
    if (r.sessioni > 0 || ultimo[r.id] === undefined) ultimo[r.id] = giorno
    if (giorno - ultimo[r.id] >= soglia) archiviare.push(r.id)
  }
  const rami = riepilogo.rami ?? []
  if (archiviare.length > 0 && archiviare.length === rami.length) {
    // A parità di ultimo giorno attivo resta l'ultimo del riepilogo.
    let resta = archiviare[0]
    for (const id of archiviare) if (ultimo[id] >= ultimo[resta]) resta = id
    archiviare.splice(archiviare.indexOf(resta), 1)
  }
  const nuovo = { day: giorno, branchLastActive: ultimo }
  fs.mkdirSync(simDir, { recursive: true })
  const tmp = path.join(simDir, 'state.json.tmp')
  fs.writeFileSync(tmp, JSON.stringify(nuovo, null, 2))
  fs.renameSync(tmp, path.join(simDir, 'state.json'))
  console.log(JSON.stringify({ day: giorno, archiviare, branchLastActive: ultimo }))
} else {
  fallisci(`Comando sconosciuto: ${comando ?? '(nessuno)'}. Usa leggi o chiudi.`)
}
