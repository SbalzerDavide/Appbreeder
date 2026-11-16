import { test, expect, type Page } from '@playwright/test'
import { RAMO, interroga, registraEdEntra } from './registra'

// Il seme di esempio (semi/esempio, piantato da global-setup.ts) servito dal kernel:
// stato condiviso tra due persone, contatore atomico, CSP, telemetria con il testo.

function rispostaSaluti(page: Page) {
  return page.waitForResponse((r) => r.url().includes(`/api/ramo/${RAMO}/contatori/saluti`) && r.request().method() === 'GET')
}

async function valoreSaluti(res: import('@playwright/test').Response): Promise<number> {
  if (res.status() === 404) return 0
  const { documento } = await res.json()
  return Number(documento.dati.valore)
}

test('due persone condividono la bacheca e il contatore', async ({ browser }) => {
  const contestoA = await browser.newContext()
  const contestoB = await browser.newContext()
  const a = await contestoA.newPage()
  const b = await contestoB.newPage()
  try {
    await registraEdEntra(a, 'semeA')

    // A lascia una frase.
    await a.getByTestId('esempio-campo').fill('ciao dal test')
    await a.getByTestId('esempio-invia').click()
    await expect(a.getByTestId('esempio-lista')).toContainText('ciao dal test')
    await expect(a.getByTestId('esempio-campo')).toHaveValue('')

    // B entra da un altro contesto e la vede; legge il contatore attuale.
    const primaLettura = rispostaSaluti(b)
    await registraEdEntra(b, 'semeB')
    const prima = await valoreSaluti(await primaLettura)
    await expect(b.getByTestId('esempio-lista')).toContainText('ciao dal test')
    await expect(b.getByTestId('esempio-contatore')).toContainText(String(prima))

    // A saluta due volte: due incrementi atomici sul server.
    for (let i = 0; i < 2; i++) {
      const incremento = a.waitForResponse((r) => r.url().includes('/contatori/saluti/incrementa') && r.ok())
      await a.getByTestId('esempio-contatore').click()
      await incremento
    }

    // B ricarica e vede il valore aumentato di 2.
    await b.reload()
    await expect(b.getByTestId('esempio-contatore')).toHaveText(`Saluta · ${prima + 2}`)
  } finally {
    await contestoA.close()
    await contestoB.close()
  }
})

test('il ramo è servito con una Content-Security-Policy restrittiva', async ({ page }) => {
  await registraEdEntra(page, 'csp')
  const res = await page.goto(`/b/${RAMO}`)
  expect(res?.status()).toBe(200)
  const csp = res?.headers()['content-security-policy'] ?? ''
  expect(csp).toContain("default-src 'none'")
  expect(csp).toContain("connect-src 'self'")
  await expect(page.getByTestId('esempio-campo')).toBeVisible()
})

test('uno script esterno non ammesso è bloccato dalla CSP e non esegue', async ({ page }) => {
  await registraEdEntra(page, 'blocco')

  // Registra le violazioni CSP della pagina, per distinguere il blocco da un errore di rete.
  await page.evaluate(() => {
    const w = window as unknown as { violazioni: string[] }
    w.violazioni = []
    document.addEventListener('securitypolicyviolation', (e) => w.violazioni.push(`${e.violatedDirective} ${e.blockedURI}`))
  })

  await expect(page.addScriptTag({ url: 'https://example.com/x.js' })).rejects.toThrow()

  // Il tag è nel DOM, ma il browser non ha scaricato né eseguito lo script: lo vieta script-src.
  const esito = await page.evaluate(() => {
    const w = window as unknown as { esternoCaricato?: boolean }
    return { esterno: w.esternoCaricato, scriptPresente: !!document.querySelector('script[src="https://example.com/x.js"]') }
  })
  expect(esito.scriptPresente).toBe(true)
  expect(esito.esterno).toBeUndefined()
  // Chromium riporta la direttiva effettiva (script-src-elem) o quella di ripiego (script-src);
  // l'evento securitypolicyviolation è asincrono, quindi si attende.
  await expect.poll(() => page.evaluate(() => (window as unknown as { violazioni: string[] }).violazioni)).toEqual(
    expect.arrayContaining([expect.stringMatching(/^script-src(-elem)? .*example\.com/)])
  )
})

test('la telemetria registra il testo scritto nel ramo', async ({ page }) => {
  await registraEdEntra(page, 'teltesto')
  await page.getByTestId('esempio-campo').fill('ciao dal test')
  // Uscire dalla pagina svuota la coda della telemetria (pagehide).
  await page.goto('/api/health')

  await expect.poll(async () => {
    const righe = await interroga(
      "SELECT count(*) AS n FROM events WHERE type = 'input' AND branch_id = ? AND text = 'ciao dal test'",
      [RAMO],
    )
    return Number(righe[0].n)
  }, { timeout: 10000 }).toBeGreaterThan(0)
  // Il PIN non si verifica qui: prima del login /api/telemetry scarta ogni evento (nessuna
  // sessione), e l'esclusione dei campi password è coperta da tests/kernel/cliente.test.ts.
})
