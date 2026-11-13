import { describe, it, expect } from 'vitest'
import { costruisciCsp } from '@/lib/kernel/semi/csp'
import { caricaLibrerie, type Libreria } from '@/lib/kernel/semi/librerie'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function lib(url: string, tipo: Libreria['tipo']): Libreria {
  return { nome: url, uso: 'test', url, tipo, sri: 'sha384-xxx' }
}

describe('costruisciCsp', () => {
  it('ammette solo inline, self e gli URL esatti delle librerie', () => {
    const csp = costruisciCsp([
      lib('https://cdn.jsdelivr.net/npm/a@1.0.0/a.js', 'script'),
      lib('https://cdn.jsdelivr.net/npm/b@2.0.0/b.css', 'style'),
    ])
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/a@1.0.0/a.js")
    expect(csp).toContain("style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/b@2.0.0/b.css")
    expect(csp).toContain("connect-src 'self'")
    expect(csp).toContain("img-src 'self' data: blob:")
    expect(csp).toContain("font-src 'self' data:")
    expect(csp).toContain("frame-src 'none'")
    expect(csp).toContain("base-uri 'none'")
    expect(csp).toContain("media-src 'self' data: blob:")
    expect(csp).toContain("worker-src 'self' blob:")
    expect(csp).toContain("form-action 'self'")
  })

  it('mette i moduli ES in script-src e non mescola script e stili', () => {
    const csp = costruisciCsp([
      lib('https://cdn.jsdelivr.net/npm/m@1.0.0/m.module.js', 'module'),
      lib('https://cdn.jsdelivr.net/npm/b@2.0.0/b.css', 'style'),
    ])
    const direttive = Object.fromEntries(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
      const [nome, ...valori] = d.split(/\s+/)
      return [nome, valori]
    }))
    expect(direttive['script-src']).toContain('https://cdn.jsdelivr.net/npm/m@1.0.0/m.module.js')
    expect(direttive['script-src']).not.toContain('https://cdn.jsdelivr.net/npm/b@2.0.0/b.css')
    expect(direttive['style-src']).not.toContain('https://cdn.jsdelivr.net/npm/m@1.0.0/m.module.js')
    // connect-src resta 'self': un modulo importato dallo stesso URL è governato da script-src
    expect(direttive['connect-src']).toEqual(["'self'"])
  })

  it('non contiene mai domini interi né jolly', () => {
    const csp = costruisciCsp(caricaLibrerie())
    for (const valore of csp.split(/[;\s]+/)) {
      expect(valore).not.toMatch(/\*/)
      if (valore.startsWith('https:')) expect(valore).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/npm\/[^/]+@\d[^/]*\/.+\.(js|css)$/)
    }
    expect(csp).not.toContain("'unsafe-eval'")
  })

  it('rifiuta URL di libreria che spezzerebbero l\'header', () => {
    expect(() => costruisciCsp([lib("https://cdn.jsdelivr.net/npm/a@1.0.0/a.js; script-src *", 'script')])).toThrow()
  })
})

describe('caricaLibrerie', () => {
  it('legge engine/librerie-ammesse.json: URL esatti con versione fissata e SRI', () => {
    const librerie = caricaLibrerie()
    expect(librerie.length).toBeGreaterThanOrEqual(8)
    for (const l of librerie) {
      expect(l.url).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/npm\/(@[a-z0-9-]+\/)?[a-z0-9.-]+@\d+\.\d+\.\d+\//)
      expect(l.sri).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/)
      expect(['script', 'module', 'style']).toContain(l.tipo)
    }
  })

  it('rifiuta un file malformato con un messaggio che nomina il file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'librerie-'))
    const file = path.join(dir, 'l.json')
    fs.writeFileSync(file, JSON.stringify([{ nome: 'x', uso: 'y', url: 'https://cdn.jsdelivr.net/npm/x/', tipo: 'script', sri: 'sha384-a' }]))
    expect(() => caricaLibrerie(file)).toThrow(/l\.json/)
    fs.writeFileSync(file, JSON.stringify([{ nome: 'x', uso: 'y', url: 'http://cdn.jsdelivr.net/npm/x@1.0.0/x.js', tipo: 'script', sri: 'sha384-' + 'A'.repeat(64) }]))
    expect(() => caricaLibrerie(file)).toThrow()
  })
})
