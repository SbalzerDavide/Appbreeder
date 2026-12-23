import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { chromium } from '@playwright/test'
import { ambienteBrowser } from './ambiente'
import { dirRami, idValido } from '../kernel/semi/percorsi'
import { ID_SONDA } from './sonda'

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

/** Chi guarda quando non è nessuno in particolare: una persona nuova, senza documenti suoi. */
export const NUOVA = 'anteprima'

/** La persona con più documenti creati o aggiornati nel ramo (sonda esclusa), o null se non ce n'è. */
export async function personaConPiuStoria(db: Client, ramo: string): Promise<string | null> {
  const r = (await db.execute({
    sql: `SELECT u, COUNT(*) AS n FROM (
            SELECT collezione, id, autore_utente AS u FROM documenti WHERE ramo = ?
            UNION SELECT collezione, id, modificato_da_utente AS u FROM documenti WHERE ramo = ? AND modificato_da_utente IS NOT NULL)
          WHERE u NOT IN ${ID_SONDA} GROUP BY u ORDER BY n DESC, u LIMIT 1`,
    args: [ramo, ramo],
  })).rows[0]
  return r ? String(r.u) : null
}

/**
 * Tutti i documenti di un ramo, per collezione, dal più vecchio (sonda compresa: è sullo schermo).
 * `chi`: la persona che guarda; i documenti che ha creato hanno `mio: true`, come nel kernel.
 */
export async function documentiAnteprima(db: Client, ramo: string, chi: string = NUOVA): Promise<Documenti> {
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
      mio: String(r.autore_utente) === chi,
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
export function scriptRamoFinto(documenti: Documenti, chi: string = NUOVA): string {
  // `<` come escape: i dati scritti dalle persone non possono chiudere lo <script>.
  const dati = JSON.stringify(documenti).replace(/</g, '\\u003c')
  return `(function (w) {
  var colls = ${dati};
  var io = ${JSON.stringify(chi).replace(/</g, '\\u003c')};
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
export function conRamoFinto(html: string, documenti: Documenti, chi: string = NUOVA): string {
  const tag = `<script>${scriptRamoFinto(documenti, chi)}</script>`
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
 * ammesse arrivano dai loro CDN. `chi` è la persona che guarda. Restituisce le immagini con l'altezza
 * vera della pagina, anche quando la fotografia è tagliata a ALTEZZA_MASSIMA.
 */
export type Foto = { file: string; altezza: number; schermate: number }
export async function guardaPagina(opz: { html: string; documenti: Documenti; uscita: string; pubblica?: string; chi?: string }): Promise<Foto[]> {
  const pubblica = path.resolve(opz.pubblica ?? 'public')
  const pagina = conRamoFinto(opz.html, opz.documenti, opz.chi)
  fs.mkdirSync(path.dirname(path.resolve(opz.uscita)), { recursive: true })
  // Il seme gira in questo browser: niente segreti nel suo ambiente (vedi ambiente.ts).
  const browser = await chromium.launch({ env: ambienteBrowser(process.env) })
  try {
    const immagini: Foto[] = []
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
        immagini.push({ file, altezza, schermate: Math.round((altezza / s.height) * 10) / 10 })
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
 * `schermo-attuale-*.png` o `schermo-<nome del file>-*.png`, come lo vede una persona nuova, e
 * `schermo-…-storia-*.png`, come lo vede chi ha più documenti nel ramo: ciò che la pagina mostra solo
 * a chi ha già lasciato qualcosa non si vede altrimenti. Con `come` (id interno di una persona) solo
 * `schermo-…-persona-*.png`, con i suoi occhi. Lo stato `ramo.locale` è sempre vuoto.
 */
export async function guardaRamo(opz: { db: Client; cwd: string; ramo: string; cartella: string; file?: string; come?: string; env?: Record<string, string | undefined> }): Promise<Foto[]> {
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
  const sguardi: { chi: string; suffisso: string }[] = []
  if (opz.come !== undefined) {
    const c = await opz.db.execute({ sql: `SELECT 1 FROM users WHERE id = ? AND id NOT IN ${ID_SONDA}`, args: [opz.come] })
    if (c.rows.length === 0) throw new Error(`Persona sconosciuta: ${opz.come}.`)
    sguardi.push({ chi: opz.come, suffisso: '-persona' })
  } else {
    sguardi.push({ chi: NUOVA, suffisso: '' })
    const storica = await personaConPiuStoria(opz.db, opz.ramo)
    if (storica) sguardi.push({ chi: storica, suffisso: '-storia' })
  }
  const immagini: Foto[] = []
  for (const { chi, suffisso } of sguardi) {
    immagini.push(...await guardaPagina({
      html,
      documenti: await documentiAnteprima(opz.db, opz.ramo, chi),
      uscita: path.join(path.resolve(opz.cwd, opz.cartella), `schermo-${nome}${suffisso}`),
      pubblica: path.join(opz.cwd, 'public'),
      chi,
    }))
  }
  return immagini
}

/** Una riga per l'agente: il file e quanto è lunga la pagina. */
export function rigaFoto(f: Foto, cwd?: string): string {
  const tagliata = f.altezza > ALTEZZA_MASSIMA ? `, fotografia tagliata a ${ALTEZZA_MASSIMA} px` : ''
  return `${cwd ? path.relative(cwd, f.file) : f.file} (pagina alta ${f.altezza} px, ${f.schermate} schermate${tagliata})`
}
