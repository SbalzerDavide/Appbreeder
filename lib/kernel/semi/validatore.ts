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

const ESCAPE_JS_SEMPLICI: Record<string, string> = { '/': '/', '\\': '\\', t: '\t', n: '\n', r: '\r' }

/**
 * Decodifica gli escape JavaScript che possono nascondere un indirizzo: `\/`, `\x2f`, `/`,
 * `\u{2f}`, `\t`, `\n`, `\r`. Una coppia `\\` diventa un solo backslash, come nella stringa.
 */
function decodificaEscapeJs(t: string): string {
  return t.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|u\{([0-9a-fA-F]{1,6})\}|([/\\tnr]))/g, (_t, x, u, ub, car) => {
    if (car !== undefined) return ESCAPE_JS_SEMPLICI[car]
    return daCodice(parseInt(x ?? u ?? ub, 16))
  })
}

/** Decodifica gli escape CSS (`\3a `, `\2f`, `\:`). Non tocca `\\`, già risolto come escape JavaScript. */
function decodificaEscapeCss(t: string): string {
  return t.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n\r\f]?|([:/.]))/g, (_t, esa, car) => (car !== undefined ? car : daCodice(parseInt(esa, 16))))
}

/**
 * Testo con entità ed escape risolti, un passaggio per tipo: entità, escape JavaScript, di nuovo
 * entità (per `\x26#58;` scritto in JavaScript e poi passato a innerHTML), escape CSS. Niente giri
 * ripetuti: decodificare due volte lo stesso testo inventerebbe caratteri (`\\e` → `\e` → U+000E).
 */
function normalizza(t: string): { senzaJs: string; normalizzato: string } {
  const senzaJs = decodificaEntita(decodificaEscapeJs(decodificaEntita(t)))
  return { senzaJs, normalizzato: decodificaEscapeCss(senzaJs) }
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
// Solo gli spazi dell'HTML (tab, a capo, form feed, ritorno, spazio): `\s` di JavaScript include
// anche U+00A0 e simili, che per il browser fanno parte del nome del tag o dell'attributo.
const SP = '\\t\\n\\f\\r '
const ATTRIBUTI_RE = `(?:[${SP}/]+[^${SP}"'<>/=]+(?:[${SP}]*=[${SP}]*(?:"[^"]*"|'[^']*'|[^${SP}"'<>][^${SP}<>]*))?)*`
const RE_TAG = new RegExp(`<([a-zA-Z][a-zA-Z0-9:-]*)(${ATTRIBUTI_RE})[${SP}/]*>`, 'g')
const RE_TAG_QUI = new RegExp(RE_TAG.source, 'y')
const RE_FINE_TAG_QUI = new RegExp(`</[a-zA-Z][a-zA-Z0-9:-]*${ATTRIBUTI_RE}[${SP}/]*>`, 'y')
const RE_ATTRIBUTO = new RegExp(`([^${SP}"'<>/=]+)(?:[${SP}]*=[${SP}]*(?:"([^"]*)"|'([^']*)'|([^${SP}"'<>][^${SP}<>]*)))?`, 'g')

/** Minuscole solo ASCII, come il tokenizer HTML. */
function minuscolo(s: string): string {
  return s.replace(/[A-Z]+/g, (m) => m.toLowerCase())
}

function creaTag(m: RegExpExecArray | RegExpMatchArray): Tag {
  const attributi = new Map<string, string>()
  for (const a of (m[2] ?? '').matchAll(RE_ATTRIBUTO)) {
    const nome = minuscolo(a[1])
    if (attributi.has(nome)) continue // come il browser: vince il primo
    attributi.set(nome, decodificaEntita(a[2] ?? a[3] ?? a[4] ?? ''))
  }
  return { nome: minuscolo(m[1]), attributi, inizio: m.index!, fine: m.index! + m[0].length }
}

/**
 * Tutto ciò che ha la forma di un tag, ovunque: anche nei commenti, negli script e nelle stringhe
 * (un template passato a innerHTML diventa DOM). Serve alle regole che cercano violazioni.
 */
function estraiTag(html: string): Tag[] {
  return [...html.matchAll(RE_TAG)].map(creaTag)
}

type TagDom = Tag & { fidato: boolean; fineContenuto: number }

const RE_FINE_COMMENTO = /--!?>/g

// Elementi il cui contenuto è testo e non markup (con lo scripting attivo).
const TESTO_GREZZO = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript'])
// Dopo uno di questi il browser legge il resto (contenuto inerte o straniero) in modi che questo
// tokenizer non riproduce: da lì in poi nessun tag conta come caricamento certo.
const ZONA_AMBIGUA = new Set(['svg', 'math', 'template', 'plaintext'])

/**
 * I tag che il browser crea davvero come elementi. Tokenizer minimo: salta commenti (`<!-- … -->`,
 * `--!>`), commenti fittizi (`<!…>`, `<?…>`), tag di chiusura (anche con attributi tra virgolette)
 * e il contenuto degli elementi a testo grezzo, che finisce a `</nome` seguito da spazio, `/` o `>`.
 *
 * `fidato` è falso per i tag che seguono qualcosa che il tokenizer non sa leggere con certezza
 * (svg, math, template, script che contiene `<!--`, tag malformati). Serve alla regola sui moduli ES,
 * che ammette un import solo dopo un tag con integrity che il browser esegue di certo.
 */
function estraiTagDom(html: string): TagDom[] {
  const out: TagDom[] = []
  let fidato = true
  let i = 0
  while (i < html.length) {
    const lt = html.indexOf('<', i)
    if (lt === -1) break
    const dopo = html[lt + 1] ?? ''
    if (html.startsWith('<!--', lt)) {
      if (html.startsWith('<!-->', lt)) { i = lt + 5; continue }
      if (html.startsWith('<!--->', lt)) { i = lt + 6; continue }
      RE_FINE_COMMENTO.lastIndex = lt + 4
      const fine = RE_FINE_COMMENTO.exec(html) // la prima fra `-->` e `--!>`, in una sola scansione
      if (!fine) break // il resto del file è un commento
      i = fine.index + fine[0].length
      continue
    }
    if (dopo === '/' && /[a-zA-Z]/.test(html[lt + 2] ?? '')) {
      RE_FINE_TAG_QUI.lastIndex = lt
      const m = RE_FINE_TAG_QUI.exec(html)
      if (m) { i = lt + m[0].length; continue }
      fidato = false
      i = lt + 2
      continue
    }
    if (dopo === '!' || dopo === '?' || dopo === '/') {
      const gt = html.indexOf('>', lt + 1)
      if (gt === -1) break
      i = gt + 1
      continue
    }
    RE_TAG_QUI.lastIndex = lt
    const m = RE_TAG_QUI.exec(html)
    if (!m) {
      if (/[a-zA-Z]/.test(dopo)) fidato = false
      i = lt + 1
      continue
    }
    const t: TagDom = { ...creaTag(m), fidato, fineContenuto: lt + m[0].length }
    out.push(t)
    i = t.fine
    if (ZONA_AMBIGUA.has(t.nome)) {
      fidato = false
      if (t.nome === 'plaintext') break
    }
    if (TESTO_GREZZO.has(t.nome)) {
      const chiusura = new RegExp(`</${t.nome}[${SP}/>]`, 'gi')
      chiusura.lastIndex = i
      const c = chiusura.exec(html)
      t.fineContenuto = c ? c.index : html.length
      if (t.nome === 'script' && html.slice(i, t.fineContenuto).includes('<!--')) fidato = false
      if (!c) break
      i = c.index
    }
  }
  return out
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

/** Come il browser legge un URL: senza tab e a capo, senza spazi e caratteri di controllo di contorno. */
function pulisciUrl(valore: string): string {
  return valore.replace(/[\t\n\r]/g, '').replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '')
}

function classifica(valore: string): Classe {
  const v = pulisciUrl(valore)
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
      if (righe.length === 0) return `In forma codificata o spezzata (entità HTML, escape, tab o a capo): ${v.testo}`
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

const KERNEL = 'il seme non deve toccare gli interni del kernel, che possono cambiare senza preavviso e che il kernel gestisce da solo; togli questo riferimento e usa solo l\'oggetto ramo (ramo.elenca, ramo.leggi, ramo.crea, ramo.aggiorna, ramo.incrementa, ramo.io, ramo.locale).'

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
  { chiave: '__ESPERIMENTO', re: /__ESPERIMENTO/g, testo: `il seme legge o scrive __ESPERIMENTO, la configurazione che il kernel inietta prima del seme: ${KERNEL}` },
  // Solo usi da codice (accesso a membro, dal global, assegnazione): la parola «Esperimento» nel testo visibile resta libera.
  { chiave: 'Esperimento', re: /\b(?:window|globalThis|self|top|parent)\s*(?:\?\.|\.)\s*Esperimento\b|\b(?:window|globalThis|self|top|parent)\s*\[\s*["'`]Esperimento["'`]|\bEsperimento\??\.[A-Za-z_$]|\bEsperimento\s*\[|[=(]\s*Esperimento\s*[;,)\n]/g, testo: `il seme usa Esperimento, l'oggetto interno del cliente del kernel (telemetria e avvio): ${KERNEL}` },
  { chiave: 'eval', re: /\beval\s*\(|\bFunction\s*\(/g, testo: 'il seme usa eval o new Function: la Content-Security-Policy del ramo li blocca, quindi quel codice non girerebbe. Scrivi il codice direttamente.' },
]

// ---------------------------------------------------------------------------------------------
// Validatore

const RE_ASSOLUTO = /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>()\\]*/gi
// Schemi speciali scritti in forme che il browser normalizza comunque in un indirizzo esterno:
// un solo slash, backslash, tre slash, nessuno slash seguito da un dominio.
const RE_SPECIALE_MALFORMATO = /(?<![a-z0-9+.-])(?:https?|wss?|ftp):(?!(?:\\?\/){2}[^/\\])(?=[/\\]|[a-z0-9-]+\.[a-z0-9])[^\s"'`<>()]{0,80}/gi
// Sul testo senza tab e a capo, che il browser toglie da un URL (`https:<tab>//host` è
// `https://host`): gli schemi speciali per esteso con l'host subito dopo `//` (così `http:` a fine
// riga seguito da una riga `// commento` non è un indirizzo) e la forma irregolare solo con slash
// (la forma `https:dominio.tld` scambierebbe per indirizzi chiavi d'oggetto seguite da a capo).
const RE_ASSOLUTO_SPECIALE_UNITO = /(?<![a-z0-9+.-])(?:https?|wss?|ftp):\/\/[^\s"'`<>()\\/][^\s"'`<>()\\]*/gi
const RE_SPECIALE_MALFORMATO_SLASH = /(?<![a-z0-9+.-])(?:https?|wss?|ftp):(?!(?:\\?\/){2}[^/\\])(?=[/\\])[^\s"'`<>()]{0,80}/gi
// `//host` dopo virgolette, parentesi o `=` (attributi senza virgolette, CSS url()): sul testo grezzo
// e su `senzaJs` (entità ed escape JavaScript risolti: `'\/\/host'`, `'\x2f\x2fhost'`).
const RE_SENZA_SCHEMA = /(?:["'`(]\s*|=\s*)(\/\/[a-z0-9[%][^\s"'`<>()]{0,80})/gi
// Varianti con backslash (`/\host`, `\\host`): solo dopo virgolette, solo su `senzaJs` (dove `\\` è
// già un backslash solo) e solo se segue un nome con un punto, un IPv6 o un %: così /\s+/, '\\n',
// '/\\d+/' o '/\\w+' non sono scambiati per indirizzi.
const RE_SENZA_SCHEMA_BACKSLASH = /["'`]\s*([/\\]{2}(?:\[|%|[a-z0-9-]+\.[a-z0-9])[^\s"'`<>()]{0,80})/gi
// Valore di un attributo qualunque (già senza entità, tab e a capo) che inizia con un host.
const ATTRIBUTO_SENZA_SCHEMA = /^[/\\]{2}[a-z0-9[%]/i
const RE_URL_CSS = /(?<![\w$.])(?<!new\s{1,20})(?<!function\s{1,20})url\(\s*(?:"([^"]*)"|'([^']*)'|([^()'"\s]*))\s*\)/gi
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
  const tagDom = estraiTagDom(html)
  const tagDomFidati = new Set(tagDom.filter((t) => t.fidato).map((t) => t.inizio))
  // senzaJs: entità ed escape JavaScript risolti (le stringhe come le vede il codice);
  // normalizzato: in più gli escape CSS, che però storpiano i backslash rimasti (`\e` → U+000E).
  const { senzaJs, normalizzato } = normalizza(html)
  const senzaTabEACapo = normalizzato.replace(/[\t\n\r]/g, '')
  const libPerUrl = new Map(librerie.map((l) => [l.url, l]))

  // --- Regola 2: blocco di dichiarazione
  const { dichiarazione, intervallo } = leggiDichiarazione(html, tagDom, riga, erroriLiberi, avvisi)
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
  // url → indice del primo tag valido che il browser esegue di certo (fuori da commenti, testo
  // grezzo, template, svg/math): solo questo rende sicuro un import successivo dello stesso URL.
  const caricataDa = new Map<string, number>()
  const caricataComunque = new Set<string>() // tag valido ovunque: basta per non avvisare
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
      if (valido) caricataComunque.add(l.url)
      if (valido && tagDomFidati.has(t.inizio) && !caricataDa.has(l.url)) caricataDa.set(l.url, t.inizio)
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
        errori.aggiungi(`lib-uso:${l.url}`, riga(i), `il modulo ${l.nome} è importato senza essere stato prima caricato con il suo tag con integrity: metti nel <head>, prima di qualunque commento, svg o template, <script type="module" src="${l.url}" integrity="${l.sri}" crossorigin="anonymous"></script> e poi importa dallo stesso URL esatto.`)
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
      if (l && !caricataComunque.has(u) &&!tagConLibreria.some((t) => [...t.attributi.values()].some((v) => pulisci(v) === u))) {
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
  const assolutiDecodificati = [...normalizzato.matchAll(RE_ASSOLUTO), ...senzaTabEACapo.matchAll(RE_ASSOLUTO_SPECIALE_UNITO)]
  for (const m of assolutiDecodificati) {
    const u = m[0]
    if (assolutoAmmesso(u) || urlSegnalati.has(u)) continue
    errori.aggiungi(`assoluto:${u}`, undefined, testoAssoluto(u))
  }
  const testoMalformato = (u: string) => `«${abbrevia(u)}» è un indirizzo esterno scritto in forma irregolare (slash mancanti, in più o rovesciati), che il browser accetta comunque: non è ammesso. Togli l'indirizzo e includi il contenuto nel file.`
  for (const m of html.matchAll(RE_SPECIALE_MALFORMATO)) errori.aggiungi(`malformato:${m[0]}`, riga(m.index!), testoMalformato(m[0]))
  for (const m of normalizzato.matchAll(RE_SPECIALE_MALFORMATO)) errori.aggiungi(`malformato:${m[0]}`, undefined, testoMalformato(m[0]))
  for (const m of senzaTabEACapo.matchAll(RE_SPECIALE_MALFORMATO_SLASH)) errori.aggiungi(`malformato:${m[0]}`, undefined, testoMalformato(m[0]))
  const testoSenzaSchema = (u: string) => `«${abbrevia(u)}» è un indirizzo senza schema (inizia con //), cioè un host esterno: non è ammesso. Includi il contenuto nel file; per collegamenti interni alla pagina usa #ancora.`
  for (const m of html.matchAll(RE_SENZA_SCHEMA)) errori.aggiungi(`senza-schema:${m[1]}`, riga(m.index!), testoSenzaSchema(m[1]))
  for (const m of senzaJs.matchAll(RE_SENZA_SCHEMA)) errori.aggiungi(`senza-schema:${m[1]}`, undefined, testoSenzaSchema(m[1]))
  for (const m of senzaJs.matchAll(RE_SENZA_SCHEMA_BACKSLASH)) errori.aggiungi(`senza-schema:${m[1]}`, undefined, testoSenzaSchema(m[1]))
  // Ogni attributo di ogni tag, non solo quelli noti come URL (per esempio <set to> in SVG o
  // attributionsrc), nel file e nei frammenti HTML scritti in stringhe JavaScript con escape.
  // Gli attributi HTML non hanno escape con backslash: `\\host` in un attributo è proprio `\\host`.
  const controllaAttributi = (daControllare: Tag[], conRiga: boolean) => {
    for (const t of daControllare) {
      for (const valore of t.attributi.values()) {
        const v = pulisciUrl(valore)
        if (ATTRIBUTO_SENZA_SCHEMA.test(v)) errori.aggiungi(`senza-schema:${v}`, conRiga ? riga(t.inizio) : undefined, testoSenzaSchema(v))
      }
    }
  }
  controllaAttributi(tag, true)
  if (senzaJs !== html) controllaAttributi(estraiTag(senzaJs), false)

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
        if (c === 'ok') continue
        if (c === 'assoluto') {
          // le librerie le giudica la regola 3a; ogni altro assoluto, anche con tab o a capo, è vietato
          const u = pulisciUrl(v)
          if (!assolutoAmmesso(u) && !urlSegnalati.has(u)) errori.aggiungi(`assoluto:${u}`, r, testoAssoluto(u))
          continue
        }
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
  tag: TagDom[],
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
  if (!b.fidato) {
    // Dentro svg/math lo <script> non è testo grezzo e un <p> riporta all'HTML: il "contenuto" del
    // blocco potrebbe essere codice eseguito. Nessuna sua parte va esclusa dagli altri controlli.
    errori.push(`Riga ${riga(b.inizio)}: il blocco id="seme" deve essere uno <script type="application/json"> di primo livello, in testa al file: non dentro <svg>, <math> o <template>, e non dopo uno script che contiene "<!--" o markup malformato. Spostalo all'inizio del <head>.`)
    return { dichiarazione: null, intervallo: null }
  }
  const fine = b.fineContenuto // dove lo chiude il browser: `</script` seguito da spazio, `/` o `>`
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
