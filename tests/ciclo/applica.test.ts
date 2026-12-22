import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { getBranch } from '@/lib/kernel/branches'
import { getUserByNickname } from '@/lib/kernel/users'
import { verifyPin } from '@/lib/kernel/auth'
import { semina } from '@/lib/kernel/semi/semina'
import { applicaProposta, eseguiNpmTest } from '@/lib/ciclo/applica'
import { assicuraSonda, pinSonda } from '@/lib/ciclo/sonda'
import { nicknameRiservato } from '@/lib/kernel/users'
import type { controllaSalute } from '@/lib/ciclo/salute'

function seme(titolo: string, extra = ''): string {
  const dich = { nome: 'prova', descrizione: 'Un seme di prova.', leve: [], librerie: [] }
  return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<script type="application/json" id="seme">${JSON.stringify(dich)}</script>
<title>${titolo}</title>
</head>
<body>
<button id="b">vai</button>
<script>
  document.getElementById('b').addEventListener('click', async () => { await ramo.crea('x', { a: 1 }) })
  ${extra}
</script>
</body>
</html>
`
}

let db: Client
let cleanup: () => void
let tmp: string
let id: string
const vecchi = { r: process.env.RAMI_DIR, l: process.env.LINEAGE_DIR }
const ORIGINALE = seme('Originale')

const saluteOk: typeof controllaSalute = async ({ screenshot }) => {
  fs.mkdirSync(path.dirname(screenshot), { recursive: true })
  fs.writeFileSync(screenshot, Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]))
  return { ok: true }
}
const testOk = async () => true

function viva(): string {
  return path.join(tmp, 'rami', id, 'index.html')
}
function lineage(...p: string[]): string {
  return path.join(tmp, 'lineage', id, ...p)
}
/** File in lineage/<id>/<sotto>/, in ordine di nome (cioè di tempo). */
function note(sotto: 'scartate' | 'notti'): string[] {
  const dir = lineage(sotto)
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort().map((f) => path.join(dir, f)) : []
}
function unaScartata(): string {
  const f = note('scartate')
  expect(f).toHaveLength(1)
  expect(path.basename(f[0])).toMatch(/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-gen-1\.md$/)
  return fs.readFileSync(f[0], 'utf8')
}
function unaNotte(): string {
  const f = note('notti')
  expect(f).toHaveLength(1)
  return fs.readFileSync(f[0], 'utf8')
}
async function generazioni(): Promise<number> {
  const r = await db.execute({ sql: 'SELECT COUNT(*) AS n FROM generations WHERE branch_id = ?', args: [id] })
  return Number(r.rows[0].n)
}
function opz(extra: Partial<Parameters<typeof applicaProposta>[1]> = {}): Parameters<typeof applicaProposta>[1] {
  return {
    id,
    propostaHtml: seme('Proposta'),
    changelog: 'Titolo nuovo.',
    digest: '# Digest',
    modello: 'claude-test',
    base: 'http://localhost:9',
    invito: 'invito',
    pin: '9999',
    eseguiTest: testOk,
    salute: saluteOk,
    ...extra,
  }
}

beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'applica-'))
  process.env.RAMI_DIR = path.join(tmp, 'rami')
  process.env.LINEAGE_DIR = path.join(tmp, 'lineage')
  const dir = path.join(tmp, 'semi', 'x')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'index.html'), ORIGINALE)
  ;({ id } = await semina(db, { percorso: dir }))
})
afterEach(() => {
  cleanup()
  fs.rmSync(tmp, { recursive: true, force: true })
  if (vecchi.r === undefined) delete process.env.RAMI_DIR; else process.env.RAMI_DIR = vecchi.r
  if (vecchi.l === undefined) delete process.env.LINEAGE_DIR; else process.env.LINEAGE_DIR = vecchi.l
})

/** Nessuna traccia di una generazione 1: niente riga, niente bump, niente cartella. */
async function nessunaGenerazione() {
  expect(await generazioni()).toBe(1)
  expect((await getBranch(db, id))?.current_generation).toBe(0)
  expect(fs.existsSync(lineage('gen-1'))).toBe(false)
}

describe('applicaProposta', () => {
  it('proposta valida, test e salute ok → generazione 1 installata e registrata', async () => {
    const esito = await applicaProposta(db, opz())
    expect(esito).toEqual({ applicata: true, generazione: 1 })
    expect(fs.readFileSync(viva(), 'utf8')).toBe(seme('Proposta'))
    expect((await getBranch(db, id))?.current_generation).toBe(1)
    expect(fs.readFileSync(lineage('gen-1', 'index.html'), 'utf8')).toBe(seme('Proposta'))
    expect(fs.statSync(lineage('gen-1', 'screenshot.png')).size).toBeGreaterThan(0)
    expect(note('scartate')).toEqual([])
    expect(note('notti')).toEqual([])
    expect(esito).not.toHaveProperty('ripristinatoDaLineage')
  })

  it('changelog.md e digest.md registrati aprono con quando e giorno', async () => {
    await applicaProposta(db, opz({ giorno: 7 }))
    for (const f of ['changelog.md', 'digest.md']) {
      const testo = fs.readFileSync(lineage('gen-1', f), 'utf8')
      expect(testo).toMatch(/^quando: \d{4}-\d\d-\d\dT[\d:.]+Z\ngiorno: 7\n\n/)
    }
    expect(fs.readFileSync(lineage('gen-1', 'changelog.md'), 'utf8')).toContain('Titolo nuovo.')
    expect(fs.readFileSync(lineage('gen-1', 'digest.md'), 'utf8')).toContain('# Digest')
  })

  it('proposta con localStorage → scartata dal validatore, file invariato, nessuna generazione', async () => {
    let chiamati = 0
    const esito = await applicaProposta(db, opz({
      propostaHtml: seme('Proposta', "localStorage.setItem('a', '1')"),
      eseguiTest: async () => { chiamati++; return true },
    }))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toContain('localStorage')
    expect(esito.causa).toBe('proposta')
    expect(chiamati).toBe(0)
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    await nessunaGenerazione()
    expect(unaScartata()).toContain('localStorage')
  })

  it('test falliti una volta e poi passati (test instabile): si ripetono e la proposta va avanti', async () => {
    let chiamate = 0
    const esito = await applicaProposta(db, opz({ eseguiTest: async () => ++chiamate > 1 }))
    expect(chiamate).toBe(2)
    expect(esito.applicata).toBe(true)
  })

  it('test falliti due volte: la proposta è scartata dopo il secondo tentativo', async () => {
    let chiamate = 0
    const esito = await applicaProposta(db, opz({ eseguiTest: async () => { chiamate++; return false } }))
    expect(chiamate).toBe(2)
    expect(esito.applicata).toBe(false)
  })

  it('test falliti → ripristino byte per byte e scartate/<quando>-gen-1.md con motivo, changelog e digest', async () => {
    // Byte non UTF-8 validi: il ripristino deve copiare i byte, non ricodificare testo.
    const originaleGrezzo = Buffer.concat([Buffer.from(ORIGINALE), Buffer.from([0xff, 0xfe, 0x00])])
    fs.writeFileSync(viva(), originaleGrezzo)
    fs.writeFileSync(lineage('gen-0', 'index.html'), originaleGrezzo) // la lineage concorda: niente ripristino
    let installata = ''
    const esito = await applicaProposta(db, opz({
      giorno: 3,
      eseguiTest: async () => { installata = fs.readFileSync(viva(), 'utf8'); return false },
    }))
    expect(installata).toBe(seme('Proposta'))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toMatch(/test/i)
    expect(esito.causa).toBe('proposta')
    expect(fs.readFileSync(viva()).equals(originaleGrezzo)).toBe(true)
    await nessunaGenerazione()
    const scartata = unaScartata()
    expect(scartata).toContain(esito.motivo)
    expect(scartata).toContain('Titolo nuovo.')
    expect(scartata).toContain('## Digest')
    expect(scartata).toContain('# Digest')
    expect(scartata).toMatch(/- quando: \d{4}-/)
    expect(scartata).toContain('- giorno: 3')
    expect(note('notti')).toEqual([])
  })

  it('due rifiuti della stessa generazione lasciano due file, mai sovrascritti', async () => {
    await applicaProposta(db, opz({ eseguiTest: async () => false, changelog: 'Primo tentativo.' }))
    await applicaProposta(db, opz({ eseguiTest: async () => false, changelog: 'Secondo tentativo.' }))
    const f = note('scartate')
    expect(f).toHaveLength(2)
    const testi = f.map((x) => fs.readFileSync(x, 'utf8')).join('\n')
    expect(testi).toContain('Primo tentativo.')
    expect(testi).toContain('Secondo tentativo.')
  })

  it('salute negativa → ripristino, il motivo riporta il pageerror', async () => {
    const esito = await applicaProposta(db, opz({ salute: async () => ({ ok: false, motivo: 'pageerror: x' }) }))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toContain('pageerror')
    expect(esito.causa).toBe('proposta')
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    await nessunaGenerazione()
    expect(unaScartata()).toContain('pageerror')
  })

  it('salute che lancia (server giù) → infrastruttura: ripristino, nessun file di scarto', async () => {
    const esito = await applicaProposta(db, opz({
      salute: async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:9') },
    }))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toContain('ECONNREFUSED')
    expect(esito.causa).toBe('infrastruttura')
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    await nessunaGenerazione()
    expect(note('scartate')).toEqual([])
    // La notte non è persa: nota neutra con il motivo e il digest.
    const notte = unaNotte()
    expect(notte).toContain('non valutata: ')
    expect(notte).toContain('ECONNREFUSED')
    expect(notte).toContain('# Digest')
  })

  it('salute che segnala un guasto d\'infrastruttura → infrastruttura, nessun file di scarto', async () => {
    const esito = await applicaProposta(db, opz({
      salute: async () => ({ ok: false, motivo: 'login della sonda fallito', infrastruttura: true }),
    }))
    expect(esito).toMatchObject({ applicata: false, causa: 'infrastruttura' })
    if (esito.applicata) return
    expect(esito.motivo).toContain('login della sonda')
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    await nessunaGenerazione()
    expect(note('scartate')).toEqual([])
    expect(unaNotte()).toContain('login della sonda')
  })

  it('telemetria non accettata → proposta scartata', async () => {
    const esito = await applicaProposta(db, opz({ salute: async () => ({ ok: false, motivo: 'telemetria non accettata: 400' }) }))
    expect(esito).toMatchObject({ applicata: false, causa: 'proposta' })
    expect(unaScartata()).toContain('telemetria non accettata: 400')
  })

  it('test non eseguibili (spawn, timeout) → infrastruttura, ripristino, nessun file di scarto', async () => {
    for (const errore of ['spawn npm ENOENT', 'npm test oltre 300 s: interrotto.']) {
      const esito = await applicaProposta(db, opz({ eseguiTest: async () => { throw new Error(errore) } }))
      expect(esito).toMatchObject({ applicata: false, causa: 'infrastruttura' })
      if (esito.applicata) return
      expect(esito.motivo).toContain(errore)
      expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
      await nessunaGenerazione()
      expect(note('scartate')).toEqual([])
    }
    expect(note('notti')).toHaveLength(2)
  })

  it('proposta identica al file attuale: test o salute falliti → infrastruttura, non scartata', async () => {
    const casi: Partial<Parameters<typeof applicaProposta>[1]>[] = [
      { eseguiTest: async () => false },
      { salute: async () => ({ ok: false, motivo: 'pageerror: x' }) },
    ]
    for (const caso of casi) {
      const esito = await applicaProposta(db, opz({ propostaHtml: ORIGINALE, ...caso }))
      expect(esito).toMatchObject({ applicata: false, causa: 'infrastruttura' })
      if (esito.applicata) return
      expect(esito.motivo).toContain('identica')
      expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
      await nessunaGenerazione()
    }
    expect(note('scartate')).toEqual([])
    expect(note('notti')).toHaveLength(2)
  })

  it('file vivo diverso dalla lineage (installazione interrotta) → ripristinato prima del gate', async () => {
    fs.writeFileSync(viva(), seme('Rimasta installata da un processo ucciso'))
    let primaDelTest = ''
    const esito = await applicaProposta(db, opz({
      eseguiTest: async () => false,
      salute: saluteOk,
    }))
    expect(esito).toMatchObject({ applicata: false, causa: 'proposta', ripristinatoDaLineage: true })
    // Dopo il rifiuto il file vivo è la generazione registrata, non quella rimasta installata.
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    const ok = await applicaProposta(db, opz({
      eseguiTest: async () => { primaDelTest = 'chiamato'; return true },
    }))
    expect(primaDelTest).toBe('chiamato')
    expect(ok).toEqual({ applicata: true, generazione: 1 })
  })

  it('file vivo mancante → ricreato dalla lineage e la proposta prosegue', async () => {
    fs.rmSync(viva())
    const esito = await applicaProposta(db, opz())
    expect(esito).toEqual({ applicata: true, generazione: 1, ripristinatoDaLineage: true })
    expect(fs.readFileSync(viva(), 'utf8')).toBe(seme('Proposta'))
  })

  it('senza la cartella della generazione corrente (figlio appena nato) non confronta nulla', async () => {
    fs.rmSync(lineage('gen-0'), { recursive: true })
    const diverso = seme('Copia del padre')
    fs.writeFileSync(viva(), diverso)
    let installata = ''
    const esito = await applicaProposta(db, opz({ eseguiTest: async () => { installata = fs.readFileSync(viva(), 'utf8'); return false } }))
    expect(installata).toBe(seme('Proposta'))
    expect(esito).not.toHaveProperty('ripristinatoDaLineage')
    expect(fs.readFileSync(viva(), 'utf8')).toBe(diverso)
  })

  it('senza gestisciSegnali non registra gestori di segnale', async () => {
    const prima = process.listeners('SIGTERM').length
    let durante = -1
    await applicaProposta(db, opz({ eseguiTest: async () => { durante = process.listeners('SIGTERM').length; return true } }))
    expect(durante).toBe(prima)
  })

  it('segnale mentre la proposta è installata → ripristino sincrono e uscita col codice del segnale', async () => {
    const segnali = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
    const prima = Object.fromEntries(segnali.map((s) => [s, process.listeners(s)]))
    const uscita = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    try {
      let installata = ''
      let dopoSegnale = ''
      const esito = await applicaProposta(db, opz({
        gestisciSegnali: true,
        eseguiTest: async () => {
          // process.exit è finto: il gate prova i test una seconda volta, ma conta il primo giro.
          if (installata) return false
          installata = fs.readFileSync(viva(), 'utf8')
          // Il gestore registrato dal gate, chiamato come farebbe Node alla ricezione di SIGTERM
          // (emettere il segnale vero raggiungerebbe anche i gestori del worker di vitest).
          const gestori = process.listeners('SIGTERM').filter((l) => !prima.SIGTERM.includes(l))
          expect(gestori).toHaveLength(1)
          ;(gestori[0] as (s: string) => void)('SIGTERM')
          dopoSegnale = fs.readFileSync(viva(), 'utf8')
          return false
        },
      }))
      expect(installata).toBe(seme('Proposta'))
      expect(dopoSegnale).toBe(ORIGINALE)
      expect(uscita).toHaveBeenCalledWith(143)
      expect(esito.applicata).toBe(false)
    } finally {
      uscita.mockRestore()
    }
    // A gate finito i gestori sono stati tolti.
    for (const s of segnali) expect(process.listeners(s)).toEqual(prima[s])
  })

  it('ramo archiviato → applicata: false senza scrivere nulla', async () => {
    await db.execute({ sql: `UPDATE branches SET status = 'archived' WHERE id = ?`, args: [id] })
    const prima = fs.readdirSync(lineage())
    const esito = await applicaProposta(db, opz())
    expect(esito).toMatchObject({ applicata: false, causa: 'infrastruttura' })
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    expect(fs.readdirSync(lineage())).toEqual(prima)
    await nessunaGenerazione()
  })

  it('ramo inesistente → applicata: false senza scrivere nulla', async () => {
    const esito = await applicaProposta(db, opz({ id: 'zz-nessuno' }))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toContain('zz-nessuno')
    expect(fs.existsSync(path.join(tmp, 'rami', 'zz-nessuno'))).toBe(false)
    expect(fs.existsSync(path.join(tmp, 'lineage', 'zz-nessuno'))).toBe(false)
  })
})

describe('assicuraSonda', () => {
  it('crea hc_probe con il PIN della sonda, una volta sola', async () => {
    await assicuraSonda(db, '4321')
    await assicuraSonda(db, '4321')
    const u = await getUserByNickname(db, 'hc_probe')
    expect(u).not.toBeNull()
    expect(verifyPin('4321', u!.pin_hash, u!.pin_salt)).toBe(true)
    const n = await db.execute(`SELECT COUNT(*) AS n FROM users WHERE nickname = 'hc_probe'`)
    expect(Number(n.rows[0].n)).toBe(1)
  })
})

describe('pinSonda', () => {
  it('in locale (file: o URL assente) usa SONDA_PIN o il default 9999', () => {
    expect(pinSonda({})).toBe('9999')
    expect(pinSonda({ TURSO_KERNEL_URL: 'file:./local.db' })).toBe('9999')
    expect(pinSonda({ TURSO_KERNEL_URL: 'file:./local.db', SONDA_PIN: '4321' })).toBe('4321')
  })

  it('con un DB remoto pretende un SONDA_PIN vero', () => {
    const remoto = 'libsql://esperimento.turso.io'
    expect(() => pinSonda({ TURSO_KERNEL_URL: remoto })).toThrow(/SONDA_PIN/)
    expect(() => pinSonda({ TURSO_KERNEL_URL: remoto, SONDA_PIN: '9999' })).toThrow(/SONDA_PIN/)
    expect(pinSonda({ TURSO_KERNEL_URL: remoto, SONDA_PIN: '83127' })).toBe('83127')
  })
})

describe('nickname della sonda', () => {
  it('è riservato alla registrazione pubblica (anche con maiuscole o spazi), assicuraSonda lo crea lo stesso', async () => {
    expect(nicknameRiservato('hc_probe')).toBe(true)
    expect(nicknameRiservato(' HC_Probe ')).toBe(true)
    expect(nicknameRiservato('marta_b')).toBe(false)
    await assicuraSonda(db, '1111')
    expect(await getUserByNickname(db, 'hc_probe')).not.toBeNull()
  })
})

describe('eseguiNpmTest', () => {
  function vivo(pid: number): boolean {
    try { process.kill(pid, 0); return true } catch { return false }
  }

  it('esito del comando: true con exit 0, false altrimenti', async () => {
    expect(await eseguiNpmTest({ comando: [process.execPath, ['-e', 'process.exit(0)']] })).toBe(true)
    expect(await eseguiNpmTest({ comando: [process.execPath, ['-e', 'process.exit(1)']] })).toBe(false)
  })

  it('oltre il timeout uccide tutto il gruppo di processi e rifiuta', async () => {
    const pidFile = path.join(os.tmpdir(), `nipote-${process.pid}-${Date.now()}`)
    // Il figlio lancia un nipote (come npm lancia vitest) e restano entrambi appesi.
    const script = `
      const { spawn } = require('node:child_process')
      const n = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
      require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(n.pid))
      setInterval(() => {}, 1000)
    `
    const inizio = Date.now()
    await expect(
      eseguiNpmTest({ timeoutMs: 800, comando: [process.execPath, ['-e', script]] })
    ).rejects.toThrow(/oltre .* interrotto/)
    expect(Date.now() - inizio).toBeLessThan(5000)
    const nipote = Number(fs.readFileSync(pidFile, 'utf8'))
    fs.rmSync(pidFile, { force: true })
    for (let i = 0; i < 20 && vivo(nipote); i++) await new Promise((r) => setTimeout(r, 50))
    expect(vivo(nipote)).toBe(false)
  })

  it('comando inesistente → rifiuta', async () => {
    await expect(eseguiNpmTest({ comando: ['comando-che-non-esiste-xyz', []] })).rejects.toThrow()
  })

  it('per default il comando gira senza i segreti dell\'esecutore', async () => {
    const nomi = ['TURSO_KERNEL_URL', 'TURSO_KERNEL_TOKEN', 'ANTHROPIC_API_KEY', 'SONDA_PIN', 'INVITE_CODE', 'SESSION_SECRET', 'GITHUB_TOKEN']
    const prima = Object.fromEntries(nomi.map((n) => [n, process.env[n]]))
    for (const n of nomi) process.env[n] = `valore-di-${n}`
    process.env.CICLO_PROVA_AMBIENTE = 'resta'
    try {
      // Esce con 0 solo se nessun segreto è visibile e il resto dell'ambiente sì.
      const script = `const e = process.env; const nomi = ${JSON.stringify(nomi)};
        process.exit(nomi.some((n) => n in e) || e.CICLO_PROVA_AMBIENTE !== 'resta' || !e.PATH ? 1 : 0)`
      expect(await eseguiNpmTest({ comando: [process.execPath, ['-e', script]] })).toBe(true)
    } finally {
      for (const n of nomi) if (prima[n] === undefined) delete process.env[n]; else process.env[n] = prima[n]
      delete process.env.CICLO_PROVA_AMBIENTE
    }
  })
})
