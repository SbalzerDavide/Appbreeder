import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { chromium } from '@playwright/test'
import { ambienteBrowser } from './ambiente'
import { dirRami, idValido } from '../kernel/semi/percorsi'

/**
 * Lo schermo per l'agente notturno: una fotografia di una pagina (il ramo vivo o una proposta) con
 * i documenti condivisi attuali del ramo, su desktop e su telefono. La telemetria non vede il
 * disordine (elementi sovrapposti, testo coperto, pagina troppo fitta): l'agente lo vede qui.
 *
 * La pagina gira con un `ramo` finto, in memoria: legge una copia dei documenti, e ciò che scrive
 * non arriva mai al DB. Niente server, niente login, niente telemetria, nessun file del ramo toccato.
 */

export type DocAnteprima = {
  id: string
  dati: unknown
  autore: string
  mio: boolean
  creato_a: number
  modificato_da: string | null
  modificato_a: number | null
}

export type Documenti = Record<string, DocAnteprima[]>

/** Tutti i documenti di un ramo, per collezione, dal più vecchio (sonda compresa: è sullo schermo). */
export async function documentiAnteprima(db: Client, ramo: string): Promise<Documenti> {
  const righe = (await db.execute({
    sql: `SELECT collezione, id, dati, autore_utente, creato_a, modificato_da_utente, modificato_a
          FROM documenti WHERE ramo = ? ORDER BY collezione, creato_a, id`,
    args: [ramo],
  })).rows
  const out: Documenti = {}
  for (const r of righe) {
    let dati: unknown = {}
    try { dati = JSON.parse(String(r.dati)) } catch { /* dati illeggibili: oggetto vuoto */ }
    ;(out[String(r.collezione)] ??= []).push({
      id: String(r.id),
      dati,
      autore: String(r.autore_utente),
      mio: false,
      creato_a: Number(r.creato_a),
      modificato_da: r.modificato_da_utente === null ? null : String(r.modificato_da_utente),
      modificato_a: r.modificato_a === null ? null : Number(r.modificato_a),
    })
  }
  return out
}

/**
 * Il sorgente di uno script che definisce `window.ramo` con l'API del contratto, servita da una
 * copia in memoria dei documenti. Stessa semantica del kernel per ordine, limite, `dopo` ed errori.
 */
export function scriptRamoFinto(documenti: Documenti): string {
  // `<` come escape: i dati scritti dalle persone non possono chiudere lo <script>.
  const dati = JSON.stringify(documenti).replace(/</g, '\\u003c')
  return `(function (w) {
  var colls = ${dati};
  var io = 'anteprima';
  var orologio = Date.now();
  function errore(codice) { var e = new Error(codice); e.codice = codice; return Promise.reject(e) }
  function copia(x) { return JSON.parse(JSON.stringify(x)) }
  function coll(c) { return colls[c] || (colls[c] = []) }
  function trova(c, id) { return coll(c).filter(function (d) { return d.id === id })[0] || null }
  var locale = {};
  w.ramo = {
    elenca: function (c, o) {
      o = o || {};
      var giu = o.ordine === '-creato_a';
      var lista = coll(c).slice().sort(function (a, b) { return giu ? b.creato_a - a.creato_a : a.creato_a - b.creato_a });
      if (o.dopo !== undefined && o.dopo !== null) lista = lista.filter(function (d) { return giu ? d.creato_a < o.dopo : d.creato_a > o.dopo });
      var limite = Math.min(Number(o.limite) || 100, 500);
      return Promise.resolve(copia(lista.slice(0, limite)));
    },
    leggi: function (c, id) { var d = trova(c, id); return Promise.resolve(d ? copia(d) : null) },
    crea: function (c, dati, id) {
      if (id !== undefined && trova(c, id)) return errore('esiste');
      var d = { id: id === undefined ? 'nuovo' + (++orologio) : id, dati: copia(dati), autore: io, mio: true,
        creato_a: ++orologio, modificato_da: null, modificato_a: null };
      coll(c).push(d);
      return Promise.resolve(copia(d));
    },
    aggiorna: function (c, id, campi) {
      var d = trova(c, id); if (!d) return errore('non_trovato');
      for (var k in campi) d.dati[k] = copia(campi[k]);
      d.modificato_da = io; d.modificato_a = ++orologio;
      return Promise.resolve(copia(d));
    },
    incrementa: function (c, id, campo, delta) {
      var d = trova(c, id);
      if (!d) { d = { id: id, dati: {}, autore: io, mio: true, creato_a: ++orologio, modificato_da: null, modificato_a: null }; coll(c).push(d) }
      var v = d.dati[campo];
      if (v !== undefined && v !== null && typeof v !== 'number') return errore('non_valido');
      d.dati[campo] = (v || 0) + (delta === undefined ? 1 : delta);
      return Promise.resolve(copia(d));
    },
    io: function () { return io },
    locale: {
      get: function (k) { return k in locale ? copia(locale[k]) : null },
      set: function (k, v) { locale[k] = copia(v) },
      remove: function (k) { delete locale[k] }
    }
  };
})(window);`
}

/** La pagina con il ramo finto inserito subito dopo `<head>`, prima di ogni script del seme. */
export function conRamoFinto(html: string, documenti: Documenti): string {
  const tag = `<script>${scriptRamoFinto(documenti)}</script>`
  const m = /<head(\s[^>]*)?>/i.exec(html)
  if (!m) return tag + html
  const fine = m.index + m[0].length
  return html.slice(0, fine) + tag + html.slice(fine)
}

export const SCHERMI = [
  { nome: 'desktop', width: 1280, height: 800 },
  { nome: 'mobile', width: 390, height: 844 },
] as const
/** Oltre questa altezza la fotografia si taglia: una pagina lunghissima diventerebbe illeggibile. */
export const ALTEZZA_MASSIMA = 2400
const ORIGINE = 'http://anteprima.localhost'

const TIPI: Record<string, string> = {
  '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png',
}

/**
 * Fotografa `html` con i `documenti` e scrive `<uscita>-desktop.png` e `<uscita>-mobile.png`.
 * Non serve il server dell'app: `/kernel/*` (font) arriva dai file di `pubblica` (la cartella
 * `public/` dell'engine), ogni altra richiesta alla stessa origine riceve 404 e le librerie
 * ammesse arrivano dai loro CDN. Restituisce i percorsi delle immagini.
 */
export async function guardaPagina(opz: { html: string; documenti: Documenti; uscita: string; pubblica?: string }): Promise<string[]> {
  const pubblica = path.resolve(opz.pubblica ?? 'public')
  const pagina = conRamoFinto(opz.html, opz.documenti)
  fs.mkdirSync(path.dirname(path.resolve(opz.uscita)), { recursive: true })
  // Il seme gira in questo browser: niente segreti nel suo ambiente (vedi ambiente.ts).
  const browser = await chromium.launch({ env: ambienteBrowser(process.env) })
  try {
    const immagini: string[] = []
    for (const s of SCHERMI) {
      const mobile = s.nome === 'mobile'
      const contesto = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: mobile, hasTouch: mobile })
      try {
        const page = await contesto.newPage()
        await page.route(`${ORIGINE}/**`, async (r) => {
          const { pathname } = new URL(r.request().url())
          if (pathname === '/') return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pagina })
          const file = path.join(pubblica, decodeURIComponent(pathname))
          if (pathname.startsWith('/kernel/') && file.startsWith(pubblica + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
            return r.fulfill({ status: 200, contentType: TIPI[path.extname(file)] ?? 'application/octet-stream', body: fs.readFileSync(file) })
          }
          return r.fulfill({ status: 404, body: '' })
        })
        await page.goto(`${ORIGINE}/`, { waitUntil: 'load', timeout: 30_000 })
        await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {})
        await page.evaluate(() => document.fonts.ready.then(() => undefined)).catch(() => {})
        await page.waitForTimeout(500)
        const altezza = await page.evaluate(() => document.documentElement.scrollHeight)
        const file = `${opz.uscita}-${s.nome}.png`
        await page.screenshot({ path: file, fullPage: true, clip: { x: 0, y: 0, width: s.width, height: Math.min(Math.max(altezza, s.height), ALTEZZA_MASSIMA) } })
        immagini.push(file)
      } finally {
        await contesto.close()
      }
    }
    return immagini
  } finally {
    await browser.close()
  }
}

/** Un percorso dentro `<cwd>/.ciclo/` (non la cartella stessa). */
function inCiclo(cwd: string, p: string): boolean {
  const rel = path.relative(path.join(cwd, '.ciclo'), path.resolve(cwd, p))
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/**
 * Lo schermo di un ramo per l'agente: la pagina viva (`file` assente) o una proposta (`file`, un
 * HTML dentro `.ciclo/`), con i documenti attuali del ramo. Scrive in `cartella` (dentro `.ciclo/`)
 * `schermo-attuale-*.png` o `schermo-<nome del file>-*.png`, e ne restituisce i percorsi.
 */
export async function guardaRamo(opz: { db: Client; cwd: string; ramo: string; cartella: string; file?: string; env?: Record<string, string | undefined> }): Promise<string[]> {
  if (!idValido(opz.ramo)) throw new Error(`Id di ramo non valido: ${opz.ramo}.`)
  if (!inCiclo(opz.cwd, opz.cartella)) throw new Error(`La cartella delle fotografie deve stare dentro .ciclo/: ${opz.cartella}.`)
  let html: string
  let nome = 'attuale'
  if (opz.file !== undefined) {
    const file = path.resolve(opz.cwd, opz.file)
    if (!inCiclo(opz.cwd, file) || !file.endsWith('.html')) throw new Error(`Si guardano solo file .html dentro .ciclo/: ${opz.file}.`)
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`File non trovato: ${opz.file}.`)
    html = fs.readFileSync(file, 'utf8')
    nome = path.basename(file, '.html')
  } else {
    const file = path.join(dirRami(opz.env ?? process.env), opz.ramo, 'index.html')
    if (!fs.existsSync(file)) throw new Error(`Il ramo ${opz.ramo} non ha un file vivo (${file}).`)
    html = fs.readFileSync(file, 'utf8')
  }
  return guardaPagina({
    html,
    documenti: await documentiAnteprima(opz.db, opz.ramo),
    uscita: path.join(path.resolve(opz.cwd, opz.cartella), `schermo-${nome}`),
    pubblica: path.join(opz.cwd, 'public'),
  })
}
