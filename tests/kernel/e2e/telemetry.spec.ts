import { test, expect } from '@playwright/test'
import { RAMO, interroga, registraEdEntra } from './registra'

test('il seme mostra i suoi elementi e la telemetria arriva nel DB', async ({ page }) => {
  await registraEdEntra(page, 'tel', { sesso: 'M', eta: '25-34', formazione: 'diploma', professione: 'tecnico/IT' })

  await expect(page.getByTestId('esempio-campo')).toBeVisible()
  await expect(page.getByTestId('esempio-invia')).toBeVisible()
  await expect(page.getByTestId('esempio-contatore')).toBeVisible()

  await page.getByTestId('esempio-campo').click()
  await page.getByTestId('esempio-campo').fill('qualcosa')
  await expect(page.getByTestId('esempio-campo')).toHaveValue('qualcosa')

  // forza il flush della coda telemetria uscendo dalla pagina
  await page.goto('/api/health')

  // Il campo del seme ha id="campo": buildSelector lo registra come '#campo'.
  // fill() può produrre più eventi nello stesso batch.
  const campo = () => interroga(
    "SELECT text, meta FROM events WHERE type = 'input' AND branch_id = ? AND selector = '#campo' AND text = 'qualcosa'",
    [RAMO],
  )
  await expect.poll(async () => (await campo()).length, { timeout: 10000 }).toBeGreaterThan(0)
  const righe = await campo()

  const tipi = (await interroga(
    "SELECT DISTINCT type FROM events WHERE branch_id = ? AND type IN ('click','input')",
    [RAMO],
  )).map((r) => r.type)
  // Il PIN (campo password) non deve mai produrre eventi né comparire come testo.
  const pin = await interroga("SELECT count(*) AS n FROM events WHERE type = 'input' AND path = '/register' AND text = '1234'")

  expect(tipi).toContain('click')
  expect(tipi).toContain('input')
  // Contratto telemetria sul campo del seme: il testo digitato viene registrato
  // insieme alla sua lunghezza in meta.len.
  const lunghezze = righe.map((row) => JSON.parse(row.meta as string).len)
  expect(lunghezze).toContain('qualcosa'.length)
  expect(Number(pin[0].n)).toBe(0)
})
