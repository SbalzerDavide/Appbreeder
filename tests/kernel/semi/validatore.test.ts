import { describe, it, expect } from 'vitest'
import { validaSeme } from '@/lib/kernel/semi/validatore'
import type { Libreria } from '@/lib/kernel/semi/librerie'

const SRI_A = 'sha384-' + 'A'.repeat(64)
const SRI_M = 'sha384-' + 'M'.repeat(64)
const SRI_S = 'sha384-' + 'S'.repeat(64)
const URL_A = 'https://cdn.jsdelivr.net/npm/aaa@1.2.3/dist/aaa.min.js'
const URL_M = 'https://cdn.jsdelivr.net/npm/mmm@0.170.0/build/mmm.module.min.js'
const URL_S = 'https://cdn.jsdelivr.net/npm/sss@2.0.0/dist/sss.min.css'

const LIBRERIE: Libreria[] = [
  { nome: 'A', uso: 'script classico', url: URL_A, tipo: 'script', sri: SRI_A },
  { nome: 'M', uso: 'modulo ES', url: URL_M, tipo: 'module', sri: SRI_M },
  { nome: 'S', uso: 'foglio di stile', url: URL_S, tipo: 'style', sri: SRI_S },
]

const DICHIARAZIONE = {
  nome: 'prova',
  descrizione: 'Un seme di prova.',
  leve: [{ nome: 'VELOCITA', valore: 3, significato: 'quanto corre la palla' }],
  librerie: [] as string[],
}

const CORPO = `<main>
  <button id="b">spingi</button>
  <ul id="lista"></ul>
</main>
<script>
  document.getElementById('b').addEventListener('click', async () => {
    await ramo.crea('spinte', { quando: Date.now() })
    const tutte = await ramo.elenca('spinte')
    document.getElementById('lista').textContent = String(tutte.length)
  })
</script>`

function seme(opz: { corpo?: string; testa?: string; dichiarazione?: unknown | null; grezza?: string } = {}): string {
  const { corpo = CORPO, testa = '', dichiarazione = DICHIARAZIONE, grezza } = opz
  const blocco = grezza !== undefined
    ? grezza
    : dichiarazione === null
      ? ''
      : `<script type="application/json" id="seme">\n${JSON.stringify(dichiarazione, null, 2)}\n</script>\n`
  return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
${blocco}<title>Prova</title>
${testa}
</head>
<body>
${corpo}
</body>
</html>
`
}

function conLibrerie(...url: string[]) {
  return { ...DICHIARAZIONE, librerie: url }
}

function errori(html: string) {
  return validaSeme(html, LIBRERIE).errori
}

describe('validaSeme — seme minimo', () => {
  it('un seme minimo valido non ha errori né avvisi e restituisce la dichiarazione', () => {
    const r = validaSeme(seme(), LIBRERIE)
    expect(r.errori).toEqual([])
    expect(r.avvisi).toEqual([])
    expect(r.dichiarazione?.nome).toBe('prova')
    expect(r.dichiarazione?.leve[0]).toEqual({ nome: 'VELOCITA', valore: 3, significato: 'quanto corre la palla' })
  })

  it('i messaggi sono frasi italiane complete', () => {
    const r = validaSeme(seme({ corpo: '<img src="foto.png"><script>localStorage.x = 1</script>', dichiarazione: null }), LIBRERIE)
    expect(r.errori.length).toBeGreaterThan(0)
    for (const e of r.errori) {
      expect(e.length).toBeGreaterThan(40)
      expect(e).toMatch(/[.)]$/)
    }
  })
})

describe('validaSeme — dimensione', () => {
  it('oltre 200 000 byte è un errore', () => {
    const html = seme({ corpo: CORPO + `<p>${'a'.repeat(200_000)}</p>` })
    expect(errori(html).some((e) => e.includes('200000'))).toBe(true)
  })

  it('conta i byte UTF-8, non i caratteri', () => {
    const html = seme({ corpo: CORPO + `<p>${'è'.repeat(100_000)}</p>` })
    expect(html.length).toBeLessThan(200_000)
    expect(errori(html).some((e) => e.includes('200000'))).toBe(true)
  })

  it('oltre 100 000 byte è solo un avviso', () => {
    const r = validaSeme(seme({ corpo: CORPO + `<p>${'a'.repeat(100_000)}</p>` }), LIBRERIE)
    expect(r.errori).toEqual([])
    expect(r.avvisi.some((a) => a.includes('100000'))).toBe(true)
  })
})

describe('validaSeme — blocco di dichiarazione', () => {
  it('assente → errore', () => {
    const r = validaSeme(seme({ dichiarazione: null }), LIBRERIE)
    expect(r.errori.some((e) => e.includes('id="seme"'))).toBe(true)
    expect(r.dichiarazione).toBeNull()
  })

  it('JSON invalido → errore', () => {
    const r = validaSeme(seme({ grezza: '<script type="application/json" id="seme">{ nome: prova }</script>\n' }), LIBRERIE)
    expect(r.errori.some((e) => /JSON/.test(e))).toBe(true)
    expect(r.dichiarazione).toBeNull()
  })

  it('con id="seme" ma type diverso da application/json → errore', () => {
    const r = validaSeme(seme({ grezza: `<script id="seme">${JSON.stringify(DICHIARAZIONE)}</script>\n` }), LIBRERIE)
    expect(r.errori.some((e) => e.includes('application/json'))).toBe(true)
  })

  it('due blocchi id="seme" → errore', () => {
    const blocco = `<script type="application/json" id="seme">${JSON.stringify(DICHIARAZIONE)}</script>\n`
    expect(errori(seme({ grezza: blocco + blocco })).length).toBeGreaterThan(0)
  })

  it.each(['nome', 'descrizione', 'leve', 'librerie'])('senza %s → errore che lo nomina', (campo) => {
    const d: Record<string, unknown> = { ...DICHIARAZIONE }
    delete d[campo]
    const r = validaSeme(seme({ dichiarazione: d }), LIBRERIE)
    expect(r.errori.some((e) => e.includes(`"${campo}"`))).toBe(true)
    expect(r.dichiarazione).toBeNull()
  })

  it('una leva senza significato o senza valore → errore', () => {
    expect(errori(seme({ dichiarazione: { ...DICHIARAZIONE, leve: [{ nome: 'X', valore: 1 }] } })).length).toBeGreaterThan(0)
    expect(errori(seme({ dichiarazione: { ...DICHIARAZIONE, leve: [{ nome: 'X', significato: 'boh' }] } })).length).toBeGreaterThan(0)
  })

  it('attributi in ordine diverso e virgolette singole vanno bene', () => {
    const r = validaSeme(seme({ grezza: `<script id='seme' type='application/json'>${JSON.stringify(DICHIARAZIONE)}</script>\n` }), LIBRERIE)
    expect(r.errori).toEqual([])
    expect(r.dichiarazione?.nome).toBe('prova')
  })
})

describe('validaSeme — librerie', () => {
  const tagA = (attr: string) => `<script src="${URL_A}"${attr}></script>`

  it('una libreria dichiarata fuori dalla lista → errore', () => {
    const fuori = 'https://cdn.jsdelivr.net/npm/evil@1.0.0/evil.js'
    const r = validaSeme(seme({ dichiarazione: conLibrerie(fuori) }), LIBRERIE)
    expect(r.errori.some((e) => e.includes(fuori) && e.includes('librerie-ammesse.json'))).toBe(true)
  })

  it('in lista ma senza integrity → errore', () => {
    const r = validaSeme(seme({ dichiarazione: conLibrerie(URL_A), testa: tagA(' crossorigin="anonymous"') }), LIBRERIE)
    expect(r.errori.some((e) => e.includes('integrity') && e.includes(SRI_A))).toBe(true)
  })

  it('in lista ma con integrity diverso → errore', () => {
    const r = validaSeme(seme({ dichiarazione: conLibrerie(URL_A), testa: tagA(` integrity="sha384-${'B'.repeat(64)}" crossorigin="anonymous"`) }), LIBRERIE)
    expect(r.errori.some((e) => e.includes('integrity') && e.includes(SRI_A))).toBe(true)
  })

  it('con integrity giusto ma senza crossorigin → errore', () => {
    const r = validaSeme(seme({ dichiarazione: conLibrerie(URL_A), testa: tagA(` integrity="${SRI_A}"`) }), LIBRERIE)
    expect(r.errori.some((e) => e.includes('crossorigin'))).toBe(true)
  })

  it('con integrity giusto e crossorigin="anonymous" → ok', () => {
    const r = validaSeme(seme({ dichiarazione: conLibrerie(URL_A), testa: tagA(` integrity="${SRI_A}" crossorigin="anonymous"`) }), LIBRERIE)
    expect(r.errori).toEqual([])
  })

  it('caricata ma non dichiarata nel blocco → errore', () => {
    expect(errori(seme({ testa: tagA(` integrity="${SRI_A}" crossorigin="anonymous"`) })).some((e) => e.includes(URL_A))).toBe(true)
  })

  it('dichiarata ma mai caricata → avviso', () => {
    const r = validaSeme(seme({ dichiarazione: conLibrerie(URL_A) }), LIBRERIE)
    expect(r.errori).toEqual([])
    expect(r.avvisi.some((a) => a.includes(URL_A))).toBe(true)
  })

  it('caricata di nuovo da JavaScript senza tag → errore', () => {
    const html = seme({
      dichiarazione: conLibrerie(URL_A),
      testa: tagA(` integrity="${SRI_A}" crossorigin="anonymous"`),
      corpo: CORPO + `<script>const s = document.createElement('script'); s.src = '${URL_A}'</script>`,
    })
    expect(errori(html).length).toBeGreaterThan(0)
  })

  it('in un tag sbagliato (link preload) → errore', () => {
    const html = seme({ dichiarazione: conLibrerie(URL_A), testa: `<link rel="preload" as="script" href="${URL_A}">` })
    expect(errori(html).length).toBeGreaterThan(0)
  })

  it('modulo ES: tag type=module con integrity e poi import dallo stesso URL → ok', () => {
    const html = seme({
      dichiarazione: conLibrerie(URL_M),
      testa: `<script type="module" src="${URL_M}" integrity="${SRI_M}" crossorigin="anonymous"></script>`,
      corpo: CORPO + `<script type="module">import * as M from '${URL_M}'; console.log(M)</script>`,
    })
    expect(errori(html)).toEqual([])
  })

  it('modulo ES importato senza il tag con integrity → errore', () => {
    const html = seme({
      dichiarazione: conLibrerie(URL_M),
      corpo: CORPO + `<script type="module">import * as M from '${URL_M}'; console.log(M)</script>`,
    })
    expect(errori(html).some((e) => e.includes('integrity'))).toBe(true)
  })

  it('modulo ES caricato senza type=module → errore', () => {
    const html = seme({ dichiarazione: conLibrerie(URL_M), testa: `<script src="${URL_M}" integrity="${SRI_M}" crossorigin="anonymous"></script>` })
    expect(errori(html).some((e) => e.includes('module'))).toBe(true)
  })

  it('import statico da un indirizzo che non è una libreria → errore', () => {
    expect(errori(seme({ corpo: CORPO + `<script type="module">import x from './x.js'; x()</script>` })).length).toBeGreaterThan(0)
  })

  it('foglio di stile: link rel=stylesheet con integrity → ok', () => {
    const html = seme({ dichiarazione: conLibrerie(URL_S), testa: `<link rel="stylesheet" href="${URL_S}" integrity="${SRI_S}" crossorigin="anonymous">` })
    expect(errori(html)).toEqual([])
  })

  it('import map → errore', () => {
    const html = seme({ corpo: CORPO + `<script type="importmap">{"imports":{"m":"${URL_M}"}}</script>`, dichiarazione: conLibrerie(URL_M) })
    expect(errori(html).some((e) => e.includes('importmap'))).toBe(true)
  })
})

describe('validaSeme — indirizzi assoluti', () => {
  it.each([
    ['img src', '<img src="https://evil.example/x.png">'],
    ['schema maiuscolo', `<img src='HTTPS://EVIL.EXAMPLE/x.png'>`],
    ['senza virgolette', '<img src=https://evil.example/x.png>'],
    ['srcset', '<img srcset="data:image/png;base64,AAAA 1x, https://evil.example/b.png 2x">'],
    ['CSS url() in style', '<div style="background:url(https://evil.example/x.png)"></div>'],
    ['CSS url() con virgolette', '<style>body { background: url( "https://evil.example/x.png" ) }</style>'],
    ['link preload', '<link rel=preload href=https://evil.example/x.js as=script>'],
    ['wss in JavaScript', `<script>const u = 'wss://evil.example/s'</script>`],
    ['testo visibile', '<p>vai su http://evil.example</p>'],
    ['commento HTML', '<!-- https://evil.example -->'],
    ['entità &colon;', '<a href="https&colon;//evil.example/">x</a>'],
    ['entità numeriche', '<a href="https&#58;&#47;&#47;evil.example/">x</a>'],
    ['entità esadecimali senza ;', '<a href="https&#x3a&#x2f&#x2fevil.example/">x</a>'],
    ['escape \\/ in JS', `<script>location.href = "https:\\/\\/evil.example/"</script>`],
    ['escape \\x2f in JS', `<script>location.href = "https:\\x2f\\x2fevil.example/"</script>`],
    ['escape \\u002f in JS', `<script>location.href = "https:\\u002f\\u002fevil.example/"</script>`],
    ['escape CSS', '<style>body { background: url(https\\3a //evil.example/x.png) }</style>'],
    ['meta refresh', '<meta http-equiv="refresh" content="0;url=https://evil.example">'],
    ['un solo slash', `<script>location.href = 'https:/evil.example/'</script>`],
    ['backslash', `<script>location.href = 'https:\\\\evil.example/'</script>`],
    ['tre slash', `<script>location.href = 'https:///evil.example/'</script>`],
    ['libreria con query', `<p>${URL_A}?x=1</p>`],
    ['altro file dello stesso pacchetto', '<p>https://cdn.jsdelivr.net/npm/aaa@1.2.3/dist/aaa.js</p>'],
    ['namespace SVG allungato', '<svg xmlns="http://www.w3.org/2000/svg/../../evil"></svg>'],
    ['schema spezzato da concatenazione (1)', `<script>const u = 'ht' + 'tps://evil.example/'</script>`],
    ['schema spezzato da concatenazione (2)', `<script>const u = 'https:/' + '/evil.example/'</script>`],
    ['schema spezzato da concatenazione (3)', `<script>const u = 'https:' + '//evil.example/'</script>`],
  ])('%s → errore', (_nome, frammento) => {
    expect(errori(seme({ corpo: CORPO + frammento })).length).toBeGreaterThan(0)
  })

  it('i namespace SVG, XLink e XHTML sono ammessi', () => {
    const corpo = CORPO + `
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">
  <defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs>
  <circle id="c" r="4" fill="url(#g)"/><use xlink:href="#c" href="#c"/>
</svg>
<script>
  const ns = 'http://www.w3.org/2000/svg'
  const x = document.createElementNS('http://www.w3.org/1999/xhtml', 'div')
  document.body.append(document.createElementNS(ns, 'g'), x)
</script>`
    expect(errori(seme({ corpo }))).toEqual([])
  })

  it('l\'errore indica la riga, e le altre righe in cui si ripete', () => {
    const html = seme({ corpo: '<p>x</p>\n<img src="https://evil.example/a">\n<p>https://evil.example/a</p>' })
    const riga = html.split('\n').findIndex((r) => r.includes('<img')) + 1
    const e = errori(html).filter((m) => m.includes('https://evil.example/a'))
    expect(e).toHaveLength(1)
    expect(e[0]).toMatch(new RegExp(`^Riga ${riga} \\(anche alla riga ${riga + 1}\\): `))
  })

  it('un indirizzo ripetuto produce un solo errore', () => {
    const corpo = CORPO + '<p>https://evil.example/a</p><p>https://evil.example/a</p>'
    expect(errori(seme({ corpo })).filter((e) => e.includes('https://evil.example/a'))).toHaveLength(1)
  })
})

describe('validaSeme — src e href relativi', () => {
  it.each([
    ['immagine relativa', '<img src="foto.png">'],
    ['percorso assoluto sul sito', '<a href="/admin">admin</a>'],
    ['altro css del kernel', '<link rel="stylesheet" href="/kernel/altro.css">'],
    ['script del kernel', '<script src="/kernel/cliente.js"></script>'],
    ['senza schema', '<img src="//evil.example/x.png">'],
    ['senza schema né virgolette', '<img src=//evil.example/x.png>'],
    ['tag e attributo maiuscoli con spazi', '<IMG SRC = "foto.png">'],
    ['attributo separato da slash', '<img/src="//evil.example/x.png">'],
    ['href SVG relativo', '<svg xmlns="http://www.w3.org/2000/svg"><image href="foto.png"/></svg>'],
    ['senza schema con backslash', '<img src="/\\evil.example/x.png">'],
    ['senza schema in JavaScript', `<script>location.href = '//evil.example/?q=1'</script>`],
    ['senza schema in CSS', '<div style="background:url(//evil.example/x.png)"></div>'],
    ['url() relativo', '<div style="background:url(sfondo.png)"></div>'],
    ['@import relativo', '<style>@import "altro.css";</style>'],
    ['javascript:', '<a href="javascript:void(0)">x</a>'],
    ['java\\tscript:', '<a href="java&#9;script:void(0)">x</a>'],
    ['mailto:', '<a href="mailto:a@b.it">x</a>'],
    ['href vuoto', '<a href="">x</a>'],
    ['form action', '<form action="/salva"></form>'],
    ['poster video', '<video poster="p.png"></video>'],
    ['srcset relativo', '<img srcset="a.png 1x, b.png 2x">'],
    ['base', '<base href="/">'],
    ['iframe', '<iframe srcdoc="<p>x</p>"></iframe>'],
  ])('%s → errore', (_nome, frammento) => {
    expect(errori(seme({ corpo: CORPO + frammento })).length).toBeGreaterThan(0)
  })

  it.each([
    ['font del kernel', '<link rel="stylesheet" href="/kernel/font.css">'],
    ['font del kernel con @import', `<style>@import url('/kernel/font.css');</style>`],
    ['ancora', '<a href="#sopra">su</a>'],
    ['data:', '<img src="data:image/png;base64,AAAA" alt="">'],
    ['blob:', '<img src="blob:abc" alt="">'],
    ['srcset di data:', '<img srcset="data:image/png;base64,AAAA 1x, data:image/png;base64,BBBB 2x" alt="">'],
    ['url(#id) in SVG', '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(#g)"/></svg>'],
    ['new URL in JavaScript', `<script>const u = new URL(location.href); URL.createObjectURL(new Blob(['x']))</script>`],
    ['data-src non è un URL', '<div data-src="qualcosa"></div>'],
    ['commento JavaScript', `<script>// commento qualunque\nconst a = 1 // altro\n</script>`],
    ['valore costruito con un template', '<script>lista.innerHTML = `<img src="${dato}" alt="">`</script>'],
  ])('%s → ok', (_nome, frammento) => {
    expect(errori(seme({ corpo: CORPO + frammento }))).toEqual([])
  })
})

describe('validaSeme — stato e rete', () => {
  it.each([
    ['localStorage', `<script>localStorage.setItem('a', '1')</script>`],
    ['sessionStorage', `<script>sessionStorage.setItem('a', '1')</script>`],
    ['indexedDB', `<script>indexedDB.open('db')</script>`],
    ['document.cookie', `<script>document.cookie = 'a=1'</script>`],
    ['document["cookie"]', `<script>document['cookie'] = 'a=1'</script>`],
    ['localStorage con escape unicode', `<script>window.local\\u0053torage.a = 1</script>`],
    ['fetch(', `<script>fetch('/x')</script>`],
    ['XMLHttpRequest', `<script>new XMLHttpRequest()</script>`],
    ['WebSocket', `<script>new WebSocket(u)</script>`],
    ['EventSource', `<script>new EventSource(u)</script>`],
    ['import(', `<script>import(u)</script>`],
    ['navigator.sendBeacon', `<script>navigator.sendBeacon(u, d)</script>`],
    ['/api/', `<script>const p = '/api/ramo'</script>`],
    ['RTCPeerConnection', `<script>new RTCPeerConnection()</script>`],
    ['eval', `<script>eval('1')</script>`],
    ['new Function', `<script>new Function('return 1')</script>`],
  ])('%s → errore', (_nome, frammento) => {
    expect(errori(seme({ corpo: CORPO + frammento })).length).toBeGreaterThan(0)
  })

  it('/b/ nel file → errore (il seme non conosce il proprio percorso)', () => {
    const r = validaSeme(seme({ corpo: CORPO + `<script>const qui = location.pathname.startsWith('/b/')</script>` }), LIBRERIE)
    expect(r.errori.some((e) => e.includes('/b/'))).toBe(true)
  })

  it('ogni violazione dello stesso tipo è segnalata una volta sola', () => {
    const corpo = CORPO + `<script>localStorage.a = 1; localStorage.b = 2</script>`
    expect(errori(seme({ corpo })).filter((e) => e.includes('localStorage'))).toHaveLength(1)
  })
})

describe('validaSeme — avvisi', () => {
  it('nessun uso di ramo → avviso (nessuno stato condiviso)', () => {
    const r = validaSeme(seme({ corpo: '<p>ciao</p>' }), LIBRERIE)
    expect(r.errori).toEqual([])
    expect(r.avvisi.some((a) => a.includes('ramo.'))).toBe(true)
  })
})

describe('validaSeme — robustezza', () => {
  it('input patologici vicini al limite non bloccano il validatore', () => {
    const casi = [
      '<a ' + 'b '.repeat(95_000),
      '<a b="c" '.repeat(20_000),
      '<a b="'.repeat(30_000),
      '<a b=c '.repeat(25_000),
      'import '.repeat(28_000),
      'url('.repeat(49_000),
      '<img srcset="' + 'a,'.repeat(90_000) + '">',
      '<a b="' + 'x'.repeat(190_000),
      'url(' + '('.repeat(190_000),
      'https://' + 'a'.repeat(190_000),
      '&#'.repeat(95_000),
      '\\u'.repeat(95_000),
    ]
    for (const c of casi) {
      const t0 = Date.now()
      validaSeme(seme({ corpo: c }), LIBRERIE)
      expect(Date.now() - t0).toBeLessThan(1500)
    }
  })
})
