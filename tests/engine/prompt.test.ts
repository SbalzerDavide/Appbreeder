import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// I prompt dell'engine valgono per qualunque seme: non nominano mai un seme, un colore,
// un gene o un id di ramo concreto (spec §7.1).

const radice = path.resolve(__dirname, '..', '..')
const file = {
  costituzione: path.join(radice, 'engine', 'COSTITUZIONE.md'),
  digest: path.join(radice, 'engine', 'prompt', 'digest.md'),
  esegui: path.join(radice, 'engine', 'prompt', 'esegui.md'),
}
const vietate = ['muro', 'tela', 'fune', 'mattonell', 'rosso', 'viola', 'seed-', 'NON e disponibile']

function leggi(p: string): string {
  return fs.readFileSync(p, 'utf8')
}

describe('prompt dell\'engine', () => {
  it.each(Object.entries(file))('%s esiste e non è vuoto', (_nome, p) => {
    expect(fs.existsSync(p)).toBe(true)
    expect(leggi(p).trim().length).toBeGreaterThan(0)
  })

  it('digest.md descrive le sezioni dell\'uso; la costituzione le conta tra i segnali', () => {
    const testo = leggi(file.digest)
    for (const k of ['visite', 'visiteTotali', 'dispositivi', 'percorsi', 'campi', 'trascinamenti', 'esitazioni', 'esitazioniTotali'])
      expect(testo).toContain('`' + k + '`')
    const costituzione = leggi(file.costituzione)
    for (const k of ['visite', 'dispositivo', 'percorsi', 'abbandonat', 'trascinament', 'esitazion']) expect(costituzione).toContain(k)
  })

  it('digest.md dà all\'agente la storia del ramo, lo storico e la pagina vista da chi ha una storia', () => {
    const testo = leggi(file.digest)
    for (const k of ['storia-<id>.json', 'STORICO.md', 'schermo-attuale-storia-mobile.png', '--come <utente>',
      '`notti`', '`elementi`', '`persone`', '`gruppi`']) expect(testo).toContain(k)
    expect(leggi(file.costituzione)).toContain('per chi nel ramo ha già una storia')
  })

  it('digest.md dichiara le variabili attese', () => {
    const testo = leggi(file.digest)
    expect(testo).toContain('Variabili:')
    for (const v of ['PROGETTO', 'ESTRATTO_DIR', 'LAVORO_DIR', 'GIORNO']) expect(testo).toContain(v)
  })

  it('digest.md descrive risposta, file da scrivere e validazione', () => {
    const testo = leggi(file.digest)
    for (const chiave of ['"sopraSoglia"', '"proposta"', '"forkRichiesto"', '"motivazioneFork"', '"segmento"', '"riepilogo"'])
      expect(testo).toContain(chiave)
    for (const nome of ['proposta.html', 'changelog.md', 'digest.md', 'figlio.html', 'figlio-changelog.md', 'motivazione.txt'])
      expect(testo).toContain(nome)
    expect(testo).toContain('npm run valida-seme')
    expect(testo).toContain('engine/CONTRATTO-SEME.md')
    expect(testo).toContain('engine/COSTITUZIONE.md')
  })

  it('digest.md legge la memoria delle notti non registrate (scartate, notti, fork annullati)', () => {
    const testo = leggi(file.digest)
    for (const p of ['lineage/<id>/', 'scartate/<quando>-gen-<N>.md', 'notti/<quando>.md', 'fork-annullati/<quando>.md', 'ORIGINE.md'])
      expect(testo).toContain(p)
    expect(testo).not.toContain('-scartata.md')
    expect(testo).toContain('quando: <ISO>')
  })

  it('digest.md spiega che una sessione è un cookie che copre più visite', () => {
    const testo = leggi(file.digest)
    expect(testo).toContain('Una **sessione** è un cookie di accesso, non una visita')
    for (const campo of ['`durate`', '`sessioniBrevi`', '`bozze`']) expect(testo).toContain(campo)
  })

  it('digest.md mette lobby nella forma di riepilogo.json', () => {
    expect(leggi(file.digest)).toContain('lobby: { <id>: <numero di scelte in lobby> }, segmentiFork: [...] }')
    expect(leggi(file.digest)).not.toContain('`lobby`, se presente')
  })

  it('digest.md descrive i campi per persona e le regole del fork sui segmenti', () => {
    const testo = leggi(file.digest)
    for (const campo of ['`utenteSessione`', '`perUtente`', '`segmentiFork`', '{ id, creato_a, autore, modificato_da, modificato_a, dati }'])
      expect(testo).toContain(campo)
    expect(testo).toContain('**vuoto = fork spento**')
    expect(testo).toContain('`<campo>: <valori>`')
    expect(testo).toContain('**almeno 2 persone distinte in ciascuno dei gruppi confrontati**')
  })

  it('COSTITUZIONE.md lega il fork alle caratteristiche ammesse e ad almeno 2 persone per gruppo', () => {
    const testo = leggi(file.costituzione)
    expect(testo).toContain('`segmentiFork`')
    expect(testo).toContain('**almeno 2 persone distinte**')
  })

  it('COSTITUZIONE.md fissa geni premiati da 2 notti e un gene per notte', () => {
    const testo = leggi(file.costituzione)
    expect(testo).toContain('almeno 2 notti')
    expect(testo).toContain('un gene amplificato per notte')
    expect(testo).toContain('mai un redesign')
    expect(testo).toContain('engine/CONTRATTO-SEME.md')
    expect(testo).toContain('engine/librerie-ammesse.json')
  })

  it.each(Object.entries(file))('%s non nomina semi o rami concreti', (_nome, p) => {
    const testo = leggi(p).toLowerCase()
    for (const parola of vietate) expect(testo, `contiene «${parola}»`).not.toContain(parola.toLowerCase())
  })
})
