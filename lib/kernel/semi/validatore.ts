import { RISORSE_KERNEL, type Libreria } from './librerie'

/**
 * Validatore statico del contratto del seme (spec §5, regole 1–6).
 *
 * Scansione con espressioni regolari sul testo, non un parser: è una barriera prudente, che
 * preferisce un falso allarme a un indirizzo esterno lasciato passare. La CSP (csp.ts) è la
 * stessa regola applicata a runtime dal browser. I messaggi sono frasi italiane autosufficienti,
 * scritte per l'AI che costruisce o muta il seme: dicono cosa non va e cosa fare.
 */

export type Dichiarazione = {
  nome: string
  descrizione: string
  leve: { nome: string; valore: unknown; significato: string }[]
  librerie: string[]
}

export type EsitoValidazione = { errori: string[]; avvisi: string[]; dichiarazione: Dichiarazione | null }

export const LIMITE_BYTE = 200_000
export const SOGLIA_AVVISO_BYTE = 100_000
/** Indirizzi assoluti ammessi pur non essendo librerie: identificatori di namespace, mai scaricati. */
export const NAMESPACE_AMMESSI: readonly string[] = [
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
  'http://www.w3.org/1999/xhtml',
  'http://www.w3.org/1998/Math/MathML',
]

const LISTA = 'engine/librerie-ammesse.json'
// Oltre questa dimensione non vale la pena scansionare: basta l'errore sulla dimensione.
const LIMITE_SCANSIONE = 5 * LIMITE_BYTE

// ---------------------------------------------------------------------------------------------
// Utilità di testo

function creaRighe(testo: string): (indice: number) => number {
  const inizi = [0]
  for (let i = 0; i < testo.length; i++) if (testo.charCodeAt(i) === 10) inizi.push(i + 1)
  return (indice) => {
    let lo = 0
    let hi = inizi.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (inizi[mid] <= indice) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
}

function daCodice(n: number): string {
  return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�'
}

const ENTITA: Record<string, string> = {
  amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"', apos: "'",
  colon: ':', sol: '/', bsol: '\\', period: '.', comma: ',', semi: ';', Tab: '\t', NewLine: '\n',
  nbsp: ' ', lpar: '(', rpar: ')', num: '#', equals: '=', quest: '?', commat: '@', excl: '!',
  percnt: '%', plus: '+', dollar: '$', grave: '`', lsqb: '[', rsqb: ']', lbrack: '[', rbrack: ']',
  lowbar: '_', hyphen: '-', dash: '-', ast: '*', midast: '*', vert: '|', lcub: '{', rcub: '}',
}
const LEGACY_SENZA_PUNTO_E_VIRGOLA = new Set(['amp', 'AMP', 'lt', 'LT', 'gt', 'GT', 'quot', 'QUOT', 'nbsp'])

/** Decodifica le entità HTML come fa il browser negli attributi (anche numeriche senza `;`). */
function decodificaEntita(t: string): string {
  return t.replace(/&(?:#[xX]([0-9a-fA-F]{1,8});?|#([0-9]{1,10});?|([A-Za-z][A-Za-z0-9]{1,31})(;?))/g, (tutto, esa, dec, nome, pv) => {
    if (esa !== undefined) return daCodice(parseInt(esa, 16))
    if (dec !== undefined) return daCodice(parseInt(dec, 10))
    const c = ENTITA[nome]
    if (c === undefined) return tutto
    if (pv === ';' || LEGACY_SENZA_PUNTO_E_VIRGOLA.has(nome)) return c
    return tutto
  })
}

/** Decodifica gli escape JavaScript che possono nascondere un indirizzo (`\/`, `\x2f`, `/`, `\u{2f}`). */
function decodificaEscapeJs(t: string): string {
  return t.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|u\{([0-9a-fA-F]{1,6})\}|(\/))/g, (_t, x, u, ub, slash) => {
    if (slash) return '/'
    return daCodice(parseInt(x ?? u ?? ub, 16))
  })
}

/** Decodifica gli escape CSS (`\3a `, `\2f`, `\:`). */
function decodificaEscapeCss(t: string): string {
  return t.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n\r\f]?|([:/\\.]))/g, (_t, esa, car) => (car !== undefined ? car : daCodice(parseInt(esa, 16))))
}

/** Testo con entità ed escape risolti, ripetuto finché cambia (al massimo tre giri). */
function normalizza(t: string): string {
  let corrente = t
  for (let giro = 0; giro < 3; giro++) {
    const nuovo = decodificaEscapeCss(decodificaEscapeJs(decodificaEntita(corrente)))
    if (nuovo === corrente) break
    corrente = nuovo
  }
  return corrente
}

function conta(testo: string, ago: string): number {
  if (!ago) return 0
  let n = 0
  for (let i = testo.indexOf(ago); i !== -1; i = testo.indexOf(ago, i + ago.length)) n++
  return n
}

function abbrevia(s: string, max = 80): string {
  const una = s.replace(/\s+/g, ' ')
  return una.length > max ? una.slice(0, max) + '…' : una
}

// ---------------------------------------------------------------------------------------------
// Tag e attributi

type Tag = { nome: string; attributi: Map<string, string>; inizio: number; fine: number }

// Nomi e valori senza virgolette non contengono '<' e i valori senza virgolette non iniziano con una
// virgoletta: così ogni attributo ha un solo modo di essere letto e la scansione da un '<' si ferma
// al '<' successivo (niente backtracking esponenziale né quadratico su tag non chiusi).
const RE_TAG = /<([a-zA-Z][a-zA-Z0-9:-]*)((?:[\s/]+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>][^\s<>]*))?)*)[\s/]*>/g
const RE_ATTRIBUTO = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>][^\s<>]*)))?/g

function estraiTag(html: string): Tag[] {
  const tag: Tag[] = []
  for (const m of html.matchAll(RE_TAG)) {
    const attributi = new Map<string, string>()
    for (const a of (m[2] ?? '').matchAll(RE_ATTRIBUTO)) {
      const nome = a[1].toLowerCase()
      if (attributi.has(nome)) continue // come il browser: vince il primo
      attributi.set(nome, decodificaEntita(a[2] ?? a[3] ?? a[4] ?? ''))
    }
    tag.push({ nome: m[1].toLowerCase(), attributi, inizio: m.index!, fine: m.index! + m[0].length })
  }
  return tag
}

const ATTRIBUTI_URL = [
  'src', 'href', 'xlink:href', 'srcset', 'imagesrcset', 'action', 'formaction', 'poster', 'data',
  'background', 'cite', 'longdesc', 'manifest', 'ping', 'lowsrc', 'dynsrc', 'codebase', 'archive',
  'icon', 'profile', 'usemap',
]

/** Candidati di un srcset: l'URL arriva fino al primo spazio, i descrittori fino alla virgola. */
function candidatiSrcset(valore: string): string[] {
  const out: string[] = []
  let i = 0
  while (i < valore.length) {
    while (i < valore.length && /[\s,]/.test(valore[i])) i++
    if (i >= valore.length) break
    let j = i
    while (j < valore.length && !/\s/.test(valore[j])) j++
    let url = valore.slice(i, j)
    const finisceConVirgola = /,+$/.test(url)
    url = url.replace(/,+$/, '')
    if (url) out.push(url)
    i = j
    if (!finisceConVirgola) {
      while (i < valore.length && valore[i] !== ',') i++
    }
  }
  return out
}

type Classe = 'ok' | 'assoluto' | 'senza-schema' | 'schema' | 'relativo'

function classifica(valore: string): Classe {
  // il browser ignora tab e a capo dentro un URL e gli spazi di contorno
  const v = valore.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+|[\u0000- ]+$/g, '')
  if (v.startsWith('#')) return 'ok'
  if (/^(?:data|blob):/i.test(v)) return 'ok'
  if (RISORSE_KERNEL.includes(v)) return 'ok'
  if (/^[/\\]{2}/.test(v)) return 'senza-schema'
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return 'assoluto'
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return 'schema'
  return 'relativo'
}

function pulisci(v: string): string {
  return v.replace(/[\t\n\r]/g, '').trim()
}

// ---------------------------------------------------------------------------------------------
// Raccolta delle violazioni: una voce per chiave, con le righe in cui compare. Una violazione trovata
// solo nel testo decodificato (entità HTML, escape) non ha riga.

type Voce = { righe: Set<number>; testo: string }

class Raccolta {
  private voci = new Map<string, Voce>()
  aggiungi(chiave: string, riga: number | undefined, testo: string) {
    let v = this.voci.get(chiave)
    if (!v) {
      v = { righe: new Set(), testo }
      this.voci.set(chiave, v)
    }
    if (riga !== undefined) v.righe.add(riga)
  }
  ha(chiave: string) {
    return this.voci.has(chiave)
  }
  messaggi(): string[] {
    return [...this.voci.values()].map((v) => {
      const righe = [...v.righe].sort((a, b) => a - b)
      if (righe.length === 0) return `In forma codificata (entità HTML o escape): ${v.testo}`
      const altre = righe.slice(1, 6)
      const anche = altre.length ? ` (anche ${altre.length === 1 ? 'alla riga' : 'alle righe'} ${altre.join(', ')}${righe.length > 6 ? ' e altre' : ''})` : ''
      return `Riga ${righe[0]}${anche}: ${v.testo}`
    })
  }
}

// ---------------------------------------------------------------------------------------------
// Regole su API vietate

const STATO = 'lo stato individuale si salva solo con ramo.locale.get/set/remove e quello condiviso con ramo.crea/aggiorna/incrementa; sostituisci questo uso con l\'API ramo.'
const RETE = 'il seme non parla con la rete e l\'unico canale verso il server è l\'oggetto ramo (ramo.elenca, ramo.leggi, ramo.crea, ramo.aggiorna, ramo.incrementa); togli questa chiamata e usa ramo.'

const VIETATI: { chiave: string; re: RegExp; testo: string }[] = [
  { chiave: 'localStorage', re: /\blocalStorage\b/g, testo: `il seme usa localStorage, che non è ammesso: ${STATO}` },
  { chiave: 'sessionStorage', re: /\bsessionStorage\b/g, testo: `il seme usa sessionStorage, che non è ammesso: ${STATO}` },
  { chiave: 'indexedDB', re: /\bindexedDB\b/g, testo: `il seme usa indexedDB, che non è ammesso: ${STATO}` },
  { chiave: 'cookie', re: /\bdocument\s*(?:\.\s*cookie\b|\[\s*["'`]cookie)|\bcookieStore\b/g, testo: `il seme legge o scrive i cookie (document.cookie), che non è ammesso: ${STATO}` },
  { chiave: 'storage', re: /\bcaches\s*\.\s*(?:open|match|keys|has|delete)\b|\bnavigator\s*\.\s*storage\b/g, testo: `il seme usa la Cache API o navigator.storage, che non sono ammessi: ${STATO}` },
  { chiave: 'fetch', re: /\bfetch\b/g, testo: `il seme usa fetch, che non è ammesso: ${RETE}` },
  { chiave: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/g, testo: `il seme usa XMLHttpRequest, che non è ammesso: ${RETE}` },
  { chiave: 'WebSocket', re: /\bWebSocket\b/g, testo: `il seme usa WebSocket, che non è ammesso: ${RETE}` },
  { chiave: 'EventSource', re: /\bEventSource\b/g, testo: `il seme usa EventSource, che non è ammesso: ${RETE}` },
  { chiave: 'sendBeacon', re: /\bsendBeacon\b/g, testo: `il seme usa navigator.sendBeacon, che non è ammesso: ${RETE} La telemetria la fa già il kernel.` },
  { chiave: 'WebRTC', re: /\b(?:webkit)?RTCPeerConnection\b|\bWebTransport\b/g, testo: `il seme usa WebRTC o WebTransport, che non è ammesso: ${RETE}` },
  { chiave: 'import(', re: /\bimport\s*\(/g, testo: 'il seme usa import() dinamico, che non è ammesso: carica le librerie solo con il loro tag <script> (con integrity e crossorigin) e importa i moduli ES con import statico dall\'URL esatto della lista.' },
  { chiave: '/api/', re: /\/api\//g, testo: 'il file contiene la stringa "/api/": il seme non chiama mai le API del kernel direttamente, usa solo l\'oggetto ramo. Togli ogni percorso /api/.' },
  { chiave: '/b/', re: /\/b\//g, testo: 'il file contiene la stringa "/b/": il seme non conosce il proprio percorso, id o colore (l\'oggetto ramo li ricava da solo). Togli ogni riferimento a /b/.' },
  { chiave: 'eval', re: /\beval\s*\(|\bFunction\s*\(/g, testo: 'il seme usa eval o new Function: la Content-Security-Policy del ramo li blocca, quindi quel codice non girerebbe. Scrivi il codice direttamente.' },
]

// ---------------------------------------------------------------------------------------------
// Validatore

const RE_ASSOLUTO = /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>()\\]*/gi
// Schemi speciali scritti in forme che il browser normalizza comunque in un indirizzo esterno:
// un solo slash, backslash, tre slash, nessuno slash seguito da un dominio.
const RE_SPECIALE_MALFORMATO = /(?<![a-z0-9+.-])(?:https?|wss?|ftp):(?!(?:\\?\/){2}[^/\\])(?=[/\\]|[a-z0-9-]+\.[a-z])[^\s"'`<>()]{0,80}/gi
const RE_SENZA_SCHEMA = /(?:["'`(]\s*|=\s*)([/\\]{2}[a-z0-9[%][^\s"'`<>()]{0,80})/gi
const RE_URL_CSS = /(?<![\w$.])(?<!new\s{1,20})url\(\s*(?:"([^"]*)"|'([^']*)'|([^()'"\s]*))\s*\)/gi
const RE_IMPORT_CSS = /@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^\s;)'"]+))/gi
const RE_IMPORT_STATICO = /(?<![\w$."'])(?:import|export)\b(?:\s*[^'"();]{0,500}?\bfrom)?\s*(["'])([^"'\n]{0,2000})\1/g
const RE_USO_RAMO = /\bramo\s*\.\s*(?:elenca|leggi|crea|aggiorna|incrementa)\b/

export function validaSeme(html: string, librerie: Libreria[]): EsitoValidazione {
  const errori = new Raccolta()
  const erroriLiberi: string[] = []
  const avvisi: string[] = []

  // --- Regola 1: dimensione
  const byte = new TextEncoder().encode(html).length
  if (byte > LIMITE_BYTE) {
    erroriLiberi.push(`Il file pesa ${byte} byte, oltre il limite di ${LIMITE_BYTE} byte (200000): riducilo togliendo codice morto, dati incorporati o immagini in base64, e preferisci disegni SVG o canvas generati dal codice.`)
    if (byte > LIMITE_SCANSIONE) return { errori: erroriLiberi, avvisi, dichiarazione: null }
  } else if (byte > SOGLIA_AVVISO_BYTE) {
    avvisi.push(`Il file pesa ${byte} byte, oltre ${SOGLIA_AVVISO_BYTE} (100000): il limite è ${LIMITE_BYTE}; tienilo snello, perché ogni notte l'agente lo rilegge e lo modifica.`)
  }

  const riga = creaRighe(html)
  const tag = estraiTag(html)
  const normalizzato = normalizza(html)
  const libPerUrl = new Map(librerie.map((l) => [l.url, l]))

  // --- Regola 2: blocco di dichiarazione
  const { dichiarazione, intervallo } = leggiDichiarazione(html, tag, riga, erroriLiberi, avvisi)
  const dichiarate = new Set(dichiarazione?.librerie ?? [])
  const urlSegnalati = new Set<string>()

  if (dichiarazione) {
    for (const u of dichiarazione.librerie) {
      if (!libPerUrl.has(u)) {
        urlSegnalati.add(u)
        erroriLiberi.push(`Il blocco di dichiarazione elenca la libreria «${abbrevia(u, 200)}», che non è in ${LISTA}: usa solo gli URL esatti di quella lista (copiali identici, versione compresa) oppure togli la libreria e scrivi il codice nel file.`)
      }
    }
  }

  // --- Regola 3a: tag che caricano librerie
  const caricataDa = new Map<string, number>() // url → indice del primo tag valido
  const tagConLibreria: Tag[] = []
  for (const t of tag) {
    for (const nomeAttr of ATTRIBUTI_URL) {
      const grezzo = t.attributi.get(nomeAttr)
      if (grezzo === undefined) continue
      const v = pulisci(grezzo)
      const l = libPerUrl.get(v)
      if (!l) continue
      tagConLibreria.push(t)
      const r = riga(t.inizio)
      const chiave = `lib-tag:${t.inizio}`
      const tagGiusto = l.tipo === 'style'
        ? `<link rel="stylesheet" href="${l.url}" integrity="${l.sri}" crossorigin="anonymous">`
        : `<script${l.tipo === 'module' ? ' type="module"' : ''} src="${l.url}" integrity="${l.sri}" crossorigin="anonymous"></script>`
      const rel = (t.attributi.get('rel') ?? '').toLowerCase().split(/\s+/)
      const posto = l.tipo === 'style'
        ? t.nome === 'link' && nomeAttr === 'href' && rel.includes('stylesheet')
        : t.nome === 'script' && nomeAttr === 'src'
      if (!posto) {
        errori.aggiungi(chiave + ':posto', r, `la libreria ${l.nome} (${l.url}) compare in <${t.nome} ${nomeAttr}=…>, ma si carica solo con il suo tag, esattamente così: ${tagGiusto}.`)
        continue
      }
      let valido = true
      if (l.tipo !== 'style') {
        const tipo = (t.attributi.get('type') ?? '').trim().toLowerCase()
        const ok = l.tipo === 'module' ? tipo === 'module' : ['', 'text/javascript', 'application/javascript'].includes(tipo)
        if (!ok) {
          valido = false
          errori.aggiungi(chiave + ':type', r, l.tipo === 'module'
            ? `la libreria ${l.nome} è un modulo ES e va caricata con type="module": usa esattamente ${tagGiusto}.`
            : `la libreria ${l.nome} è uno script classico e va caricata senza type="module": usa esattamente ${tagGiusto}.`)
        }
      }
      const integrity = t.attributi.get('integrity')
      if (integrity === undefined || integrity.trim() !== l.sri) {
        valido = false
        errori.aggiungi(chiave + ':integrity', r, `il tag che carica ${l.nome} ${integrity === undefined ? 'non ha l\'attributo integrity' : `ha integrity="${abbrevia(integrity, 100)}", diverso da quello della lista`}: serve integrity="${l.sri}" crossorigin="anonymous", cioè esattamente ${tagGiusto}.`)
      }
      const co = t.attributi.get('crossorigin')
      if (co === undefined || !['', 'anonymous'].includes(co.trim().toLowerCase())) {
        valido = false
        errori.aggiungi(chiave + ':crossorigin', r, `il tag che carica ${l.nome} non ha crossorigin="anonymous", senza il quale il browser non può verificare l'integrity e blocca la libreria: usa esattamente ${tagGiusto}.`)
      }
      if (dichiarazione && !dichiarate.has(l.url)) {
        valido = false
        errori.aggiungi(chiave + ':dichiarata', r, `il seme carica ${l.nome} (${l.url}) ma non la elenca in "librerie" nel blocco di dichiarazione: aggiungi l'URL esatto a quell'elenco.`)
      }
      if (valido && !caricataDa.has(l.url)) caricataDa.set(l.url, t.inizio)
    }
  }

  // --- Regola 3b: altre occorrenze degli URL di libreria (import di moduli, caricamenti da JS)
  const dentro = (i: number, a: number, b: number) => i >= a && i < b
  for (const l of librerie) {
    for (let i = html.indexOf(l.url); i !== -1; i = html.indexOf(l.url, i + l.url.length)) {
      if (intervallo && dentro(i, intervallo[0], intervallo[1])) continue
      if (tagConLibreria.some((t) => dentro(i, t.inizio, t.fine))) continue
      const caricata = caricataDa.get(l.url)
      if (l.tipo === 'module') {
        if (caricata !== undefined && caricata < i) continue
        errori.aggiungi(`lib-uso:${l.url}`, riga(i), `il modulo ${l.nome} è importato senza essere stato prima caricato con il suo tag con integrity: metti prima, nel documento, <script type="module" src="${l.url}" integrity="${l.sri}" crossorigin="anonymous"></script> e poi importa dallo stesso URL esatto.`)
      } else {
        errori.aggiungi(`lib-uso:${l.url}`, riga(i), `l'URL della libreria ${l.nome} compare fuori dal suo tag (per esempio in JavaScript o in CSS): una libreria si carica una volta sola, con il tag che porta integrity e crossorigin, e poi si usa la sua globale. Togli questo riferimento.`)
      }
    }
    if (conta(normalizzato, l.url) > conta(html, l.url)) {
      errori.aggiungi(`lib-codificata:${l.url}`, undefined, `l'URL della libreria ${l.nome} è scritto con entità HTML o escape: scrivi gli URL delle librerie solo in chiaro, nel loro tag.`)
    }
  }
  if (dichiarazione) {
    for (const u of dichiarazione.librerie) {
      const l = libPerUrl.get(u)
      if (l && !caricataDa.has(u) && !tagConLibreria.some((t) => [...t.attributi.values()].some((v) => pulisci(v) === u))) {
        avvisi.push(`La libreria ${l.nome} è dichiarata nel blocco #seme ma nessun tag la carica: se serve, caricala con <${l.tipo === 'style' ? 'link rel="stylesheet" href' : 'script src'}="${u}" integrity="${l.sri}" crossorigin="anonymous">; altrimenti toglila da "librerie".`)
      }
    }
  }

  // --- Regola 3c: qualunque indirizzo assoluto che non sia una libreria o un namespace
  const assolutoAmmesso = (u: string) => NAMESPACE_AMMESSI.includes(u) || libPerUrl.has(u)
  const testoAssoluto = (u: string) => `l'indirizzo assoluto «${abbrevia(u)}» non è ammesso. Un seme può nominare solo gli URL esatti delle librerie di ${LISTA} (dichiarati nel blocco #seme e caricati con integrity) e i namespace XML di SVG/XLink/XHTML/MathML; tutto il resto va incluso nel file (immagini come SVG inline o data: URI, testi e dati scritti nel codice). Togli l'indirizzo.`
  for (const m of html.matchAll(RE_ASSOLUTO)) {
    const u = m[0]
    if (assolutoAmmesso(u) || urlSegnalati.has(u)) continue
    errori.aggiungi(`assoluto:${u}`, riga(m.index!), testoAssoluto(u))
  }
  for (const m of normalizzato.matchAll(RE_ASSOLUTO)) {
    const u = m[0]
    if (assolutoAmmesso(u) || urlSegnalati.has(u)) continue
    errori.aggiungi(`assoluto:${u}`, undefined, testoAssoluto(u))
  }
  const testoMalformato = (u: string) => `«${abbrevia(u)}» è un indirizzo esterno scritto in forma irregolare (slash mancanti, in più o rovesciati), che il browser accetta comunque: non è ammesso. Togli l'indirizzo e includi il contenuto nel file.`
  for (const m of html.matchAll(RE_SPECIALE_MALFORMATO)) errori.aggiungi(`malformato:${m[0]}`, riga(m.index!), testoMalformato(m[0]))
  for (const m of normalizzato.matchAll(RE_SPECIALE_MALFORMATO)) errori.aggiungi(`malformato:${m[0]}`, undefined, testoMalformato(m[0]))
  const testoSenzaSchema = (u: string) => `«${abbrevia(u)}» è un indirizzo senza schema (inizia con //), cioè un host esterno: non è ammesso. Includi il contenuto nel file; per collegamenti interni alla pagina usa #ancora.`
  for (const m of html.matchAll(RE_SENZA_SCHEMA)) errori.aggiungi(`senza-schema:${m[1]}`, riga(m.index!), testoSenzaSchema(m[1]))
  for (const m of normalizzato.matchAll(RE_SENZA_SCHEMA)) errori.aggiungi(`senza-schema:${m[1]}`, undefined, testoSenzaSchema(m[1]))

  // --- Regola 3d: src/href relativi, schemi non ammessi, tag che incorporano o reindirizzano
  const ammessiRelativi = `i soli riferimenti ammessi in src/href sono ${RISORSE_KERNEL.join(', ')} (i font del kernel), #ancora, data: e blob:, oltre agli URL esatti delle librerie`
  for (const t of tag) {
    const r = riga(t.inizio)
    if (['iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'portal'].includes(t.nome)) {
      errori.aggiungi(`tag:${t.nome}`, r, `il tag <${t.nome}> non è ammesso: il seme è una sola pagina e non incorpora altri documenti. Costruisci il contenuto direttamente nel DOM.`)
    }
    if (t.nome === 'base') errori.aggiungi('tag:base', r, 'il tag <base> non è ammesso (cambierebbe la risoluzione di ogni indirizzo): toglilo.')
    if (t.nome === 'meta' && (t.attributi.get('http-equiv') ?? '').trim().toLowerCase() === 'refresh') {
      errori.aggiungi('tag:refresh', r, 'il tag <meta http-equiv="refresh"> non è ammesso: il seme non ricarica né reindirizza la pagina. Toglilo e aggiorna il contenuto con JavaScript.')
    }
    if (t.nome === 'script' && (t.attributi.get('type') ?? '').trim().toLowerCase() === 'importmap') {
      errori.aggiungi('tag:importmap', r, 'il <script type="importmap"> non è ammesso: carica ogni modulo ES con il suo tag <script type="module" src integrity crossorigin> e importalo dall\'URL esatto della lista.')
    }
    for (const nomeAttr of ATTRIBUTI_URL) {
      const grezzo = t.attributi.get(nomeAttr)
      if (grezzo === undefined) continue
      const valori = nomeAttr === 'srcset' || nomeAttr === 'imagesrcset' ? candidatiSrcset(grezzo) : [grezzo]
      if (valori.length === 0) valori.push('')
      for (const v of valori) {
        if (v.includes('${')) continue // valore costruito a runtime in un template: lo giudicano CSP e le altre regole
        const c = classifica(v)
        if (c === 'ok' || c === 'assoluto') continue // gli assoluti li giudicano le regole sulle librerie e 3c
        const mostra = abbrevia(v) || '(vuoto)'
        if (c === 'senza-schema') errori.aggiungi(`senza-schema:${pulisci(v)}`, r, testoSenzaSchema(pulisci(v)))
        else if (c === 'schema') errori.aggiungi(`schema:${t.nome}:${nomeAttr}:${v}`, r, `<${t.nome} ${nomeAttr}="${mostra}"> usa uno schema non ammesso: ${ammessiRelativi}. Per le azioni usa addEventListener invece di javascript:.`)
        else errori.aggiungi(`relativo:${t.nome}:${nomeAttr}:${v}`, r, `<${t.nome} ${nomeAttr}="${mostra}"> punta a un file o percorso del server, che il seme non ha: ${ammessiRelativi}. Includi il contenuto nel file.`)
      }
    }
  }

  // --- Regola 3e: CSS url() e @import
  const controllaUrlCss = (testo: string, conRiga: boolean) => {
    for (const m of testo.matchAll(RE_URL_CSS)) {
      const v = decodificaEscapeCss(m[1] ?? m[2] ?? m[3] ?? '')
      if (v.includes('${') || v.startsWith('var(')) continue
      const c = classifica(v)
      if (c === 'ok' || c === 'assoluto') continue
      const r = conRiga ? riga(m.index!) : undefined
      if (c === 'senza-schema') errori.aggiungi(`senza-schema:${pulisci(v)}`, r, testoSenzaSchema(pulisci(v)))
      else errori.aggiungi(`css-url:${v}`, r, `il CSS usa url(${abbrevia(v) || '(vuoto)'}), che non è ammesso: in url() vanno solo #id (riferimenti SVG), data: e blob:. Includi l'immagine come data: URI o disegnala con CSS/SVG.`)
    }
    for (const m of testo.matchAll(RE_IMPORT_CSS)) {
      const v = pulisci(decodificaEscapeCss(m[1] ?? m[2] ?? m[3] ?? ''))
      if (RISORSE_KERNEL.includes(v)) continue
      errori.aggiungi(`css-import:${v}`, conRiga ? riga(m.index!) : undefined, `il CSS usa @import "${abbrevia(v)}", che non è ammesso: l'unico @import possibile è ${RISORSE_KERNEL.join(', ')}; le librerie di stile si caricano con <link rel="stylesheet" integrity crossorigin> e il resto del CSS sta inline.`)
    }
  }
  controllaUrlCss(html, true)
  controllaUrlCss(normalizzato, false)

  // --- Regola 3f: import statici (solo moduli ES della lista)
  for (const m of html.matchAll(RE_IMPORT_STATICO)) {
    const spec = m[2]
    if (libPerUrl.get(spec)?.tipo === 'module') continue
    errori.aggiungi(`import:${spec}`, riga(m.index!), `l'import da «${abbrevia(spec)}» non è ammesso: un seme importa solo l'URL esatto di una libreria di tipo module di ${LISTA}, dopo averla caricata con il suo tag con integrity. Il resto del codice va scritto nel file.`)
  }

  // --- Regole 4, 5, 6: stato, rete, percorso proprio
  for (const v of VIETATI) {
    for (const m of html.matchAll(v.re)) errori.aggiungi(`vietato:${v.chiave}`, riga(m.index!), v.testo)
    if (!errori.ha(`vietato:${v.chiave}`) && normalizzato.search(v.re) !== -1) errori.aggiungi(`vietato:${v.chiave}`, undefined, v.testo)
  }

  // --- Avvisi euristici
  if (!RE_USO_RAMO.test(html)) {
    avvisi.push('Il seme non usa mai lo stato condiviso (ramo.elenca, ramo.crea, ramo.aggiorna, ramo.incrementa): chi entra non vede traccia degli altri. Aggiungi almeno un elemento che accumula contenuto condiviso dalla prima sessione.')
  }

  return { errori: [...erroriLiberi, ...errori.messaggi()], avvisi, dichiarazione }
}

// ---------------------------------------------------------------------------------------------
// Blocco di dichiarazione

const ESEMPIO = '<script type="application/json" id="seme">{"nome": "…", "descrizione": "…", "leve": [{"nome": "…", "valore": 1, "significato": "…"}], "librerie": []}</script>'

function leggiDichiarazione(
  html: string,
  tag: Tag[],
  riga: (i: number) => number,
  errori: string[],
  avvisi: string[],
): { dichiarazione: Dichiarazione | null; intervallo: [number, number] | null } {
  const blocchi = tag.filter((t) => t.nome === 'script' && (t.attributi.get('id') ?? '').trim() === 'seme')
  if (blocchi.length === 0) {
    errori.push(`Manca il blocco di dichiarazione <script type="application/json" id="seme"> in testa al file: aggiungilo con nome, descrizione, leve e librerie, per esempio ${ESEMPIO}.`)
    return { dichiarazione: null, intervallo: null }
  }
  if (blocchi.length > 1) {
    errori.push(`Ci sono ${blocchi.length} blocchi con id="seme" (righe ${blocchi.map((b) => riga(b.inizio)).join(', ')}): ne serve uno solo, in testa al file. Unisci le informazioni in un unico blocco.`)
    return { dichiarazione: null, intervallo: null }
  }
  const b = blocchi[0]
  const chiusura = html.slice(b.fine).search(/<\/script\s*>/i)
  const fine = chiusura === -1 ? html.length : b.fine + chiusura
  const intervallo: [number, number] = [b.inizio, fine]
  const tipo = (b.attributi.get('type') ?? '').trim().toLowerCase()
  if (tipo !== 'application/json') {
    errori.push(`Riga ${riga(b.inizio)}: il blocco id="seme" deve avere type="application/json" (ora ha ${tipo ? `type="${tipo}"` : 'nessun type'}), altrimenti il browser lo esegue come codice: scrivi <script type="application/json" id="seme">.`)
    return { dichiarazione: null, intervallo }
  }
  const primoScript = tag.find((t) => t.nome === 'script')
  if (primoScript && primoScript !== b) {
    avvisi.push(`Il blocco di dichiarazione id="seme" non è il primo <script> del file (riga ${riga(b.inizio)}): spostalo in testa, così l'agente notturno lo trova subito.`)
  }
  let dati: unknown
  try {
    dati = JSON.parse(html.slice(b.fine, fine))
  } catch (e) {
    errori.push(`Riga ${riga(b.inizio)}: il blocco id="seme" non contiene JSON valido (${(e as Error).message}): correggi la sintassi (virgolette doppie sulle chiavi, niente virgole finali né commenti).`)
    return { dichiarazione: null, intervallo }
  }
  if (typeof dati !== 'object' || dati === null || Array.isArray(dati)) {
    errori.push(`Il blocco id="seme" deve contenere un oggetto JSON con "nome", "descrizione", "leve" e "librerie", per esempio ${ESEMPIO}.`)
    return { dichiarazione: null, intervallo }
  }
  const d = dati as Record<string, unknown>
  const prima = errori.length
  const stringa = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
  if (!stringa(d.nome)) errori.push('Il blocco id="seme" non ha il campo "nome" (una stringa non vuota): aggiungi il nome del seme.')
  if (!stringa(d.descrizione)) errori.push('Il blocco id="seme" non ha il campo "descrizione" (una riga che dice cosa fa il seme): aggiungila.')
  if (!Array.isArray(d.leve)) {
    errori.push('Il blocco id="seme" non ha il campo "leve" (un array, anche vuoto, di oggetti {"nome", "valore", "significato"} con le costanti che l\'agente può muovere): aggiungilo.')
  } else {
    d.leve.forEach((leva: unknown, i: number) => {
      const l = (typeof leva === 'object' && leva !== null ? leva : {}) as Record<string, unknown>
      const mancanti = [
        !stringa(l.nome) && '"nome"',
        !('valore' in l) && '"valore"',
        !stringa(l.significato) && '"significato"',
      ].filter(Boolean)
      if (mancanti.length) errori.push(`La leva numero ${i + 1} del campo "leve" non ha ${mancanti.join(', ')}: ogni leva è un oggetto {"nome": stringa, "valore": valore iniziale, "significato": stringa}.`)
    })
  }
  if (!Array.isArray(d.librerie) || !d.librerie.every((u) => typeof u === 'string')) {
    errori.push(`Il blocco id="seme" non ha il campo "librerie" (un array, anche vuoto, di URL esatti presi da ${LISTA}): aggiungilo.`)
  }
  if (errori.length > prima) return { dichiarazione: null, intervallo }
  return {
    dichiarazione: {
      nome: d.nome as string,
      descrizione: d.descrizione as string,
      leve: (d.leve as Record<string, unknown>[]).map((l) => ({ nome: l.nome as string, valore: l.valore, significato: l.significato as string })),
      librerie: d.librerie as string[],
    },
    intervallo,
  }
}
