import { test, expect } from '@playwright/test'
import { createClient } from '@libsql/client'

async function registerAndEnter(page: import('@playwright/test').Page) {
  const nick = 'tel' + Date.now()
  await page.goto('/?invite=e2e-invito')
  await page.getByLabel('Nickname').fill(nick)
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption('M')
  await page.getByLabel('Età').selectOption('25-34')
  await page.getByLabel('Formazione').selectOption('diploma')
  await page.getByLabel('Professione').selectOption('tecnico/IT')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  await expect(page).toHaveURL(/\/lobby/)
  await page.getByRole('button', { name: /rosso/ }).click()
  await expect(page).toHaveURL(/\/b\/rosso/)
  return nick
}

test('il seme mostra i 3 elementi e la telemetria arriva nel DB', async ({ page }) => {
  await registerAndEnter(page)

  await expect(page.getByTestId('seed-button')).toBeVisible()
  await expect(page.getByTestId('seed-input')).toBeVisible()
  await expect(page.getByTestId('seed-counter')).toBeVisible()

  await page.getByTestId('seed-button').click()
  await page.getByTestId('seed-input').fill('qualcosa')
  await expect(page.getByTestId('seed-input')).toHaveValue('qualcosa')

  // forza il flush della coda telemetria uscendo dalla pagina
  await page.goto('/api/health')
  await page.waitForTimeout(500)

  const client = createClient({ url: 'file:./.test-tmp/e2e-kernel.db' })
  const res = await client.execute(
    "SELECT type, branch_id, text, meta FROM events WHERE type IN ('click','input') ORDER BY created_at DESC LIMIT 10"
  )
  // Riga del campo del seme selezionata in modo deterministico tramite selettore:
  // buildSelector non usa data-testid, quindi per il campo del seme (senza id) registra
  // il percorso DOM 'main > input', unico nell'app (solo il seme ha un input figlio
  // diretto di <main>). fill() può produrre più eventi nello stesso batch.
  const seedRes = await client.execute(
    "SELECT text, meta FROM events WHERE type = 'input' AND selector = 'main > input'"
  )
  // Il PIN (campo password) non deve mai produrre eventi né comparire come testo.
  const pinRes = await client.execute(
    "SELECT count(*) AS n FROM events WHERE type = 'input' AND path = '/register' AND text = '1234'"
  )
  client.close()

  const types = res.rows.map((r) => r.type)
  expect(types).toContain('click')
  expect(types).toContain('input')
  // Contratto telemetria sul campo del seme: il testo digitato viene registrato
  // insieme alla sua lunghezza in meta.len.
  expect(seedRes.rows.length).toBeGreaterThan(0)
  expect(seedRes.rows.map((row) => row.text)).toContain('qualcosa')
  const lengths = seedRes.rows.map((row) => JSON.parse(row.meta as string).len)
  expect(lengths).toContain('qualcosa'.length)
  expect(Number(pinRes.rows[0].n)).toBe(0)
})
