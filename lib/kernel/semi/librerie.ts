import fs from 'node:fs'
import path from 'node:path'

/** Una libreria esterna ammessa: URL esatto con versione fissata e hash SRI. */
export type Libreria = {
  nome: string
  uso: string
  url: string
  tipo: 'script' | 'module' | 'style'
  sri: string
}

/** Unici percorsi relativi che un seme può usare in `src`/`href` (risorse servite dal kernel). */
export const RISORSE_KERNEL: readonly string[] = ['/kernel/font.css']

export const FILE_LIBRERIE_PREDEFINITO = path.join('engine', 'librerie-ammesse.json')

const TIPI = new Set(['script', 'module', 'style'])
// https, nessun carattere che possa spezzare un header CSP o un attributo, nessun jolly,
// query o frammento; versione esatta x.y.z (niente @latest, niente @4).
const URL_LIBRERIA = /^https:\/\/[a-z0-9.-]+\/[^\s;,'"`*?#<>\\]*@\d+\.\d+\.\d+[^\s;,'"`*?#<>\\/]*\/[^\s;,'"`*?#<>\\]+$/
const SRI = /^sha(256|384|512)-[A-Za-z0-9+/]+={0,2}$/

function nonVuota(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== ''
}

/** Legge e verifica la lista delle librerie ammesse (default `engine/librerie-ammesse.json`, relativo alla cartella corrente). */
export function caricaLibrerie(file: string = path.resolve(process.cwd(), FILE_LIBRERIE_PREDEFINITO)): Libreria[] {
  const sbaglia = (motivo: string): never => {
    throw new Error(`Lista delle librerie ammesse non valida (${file}): ${motivo}`)
  }
  let dati: unknown
  try {
    dati = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    return sbaglia(`impossibile leggerla come JSON (${(e as Error).message}).`)
  }
  if (!Array.isArray(dati)) return sbaglia('deve essere un array di librerie.')
  const visti = new Set<string>()
  return dati.map((voce: unknown, i: number): Libreria => {
    if (typeof voce !== 'object' || voce === null) return sbaglia(`la voce ${i} non è un oggetto.`)
    const { nome, uso, url, tipo, sri } = voce as Record<string, unknown>
    if (!nonVuota(nome)) return sbaglia(`la voce ${i} non ha "nome".`)
    if (!nonVuota(uso)) return sbaglia(`la voce ${i} (${nome}) non ha "uso".`)
    if (typeof url !== 'string' || !URL_LIBRERIA.test(url)) {
      return sbaglia(`la voce ${i} (${nome}) ha un "url" non ammesso: serve un URL https esatto con versione x.y.z fissata, senza query né caratteri speciali.`)
    }
    if (visti.has(url)) return sbaglia(`l'URL ${url} compare due volte.`)
    visti.add(url)
    if (typeof tipo !== 'string' || !TIPI.has(tipo)) return sbaglia(`la voce ${i} (${nome}) ha "tipo" diverso da script, module, style.`)
    if (typeof sri !== 'string' || !SRI.test(sri)) return sbaglia(`la voce ${i} (${nome}) ha "sri" malformato (atteso sha384-<base64>).`)
    return { nome, uso, url, tipo: tipo as Libreria['tipo'], sri }
  })
}
