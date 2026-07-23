import { test, expect } from '@playwright/test'

async function registerAndEnterViola(page: import('@playwright/test').Page, suffix: string) {
  await page.goto('/?invite=e2e-invito')
  await page.getByLabel('Nickname').fill('fun' + suffix + Date.now())
  await page.getByLabel('PIN').fill('1234')
  await page.getByLabel('Sesso').selectOption('F')
  await page.getByLabel('Età').selectOption('18-24')
  await page.getByLabel('Formazione').selectOption('diploma')
  await page.getByLabel('Professione').selectOption('studente')
  await page.getByLabel(/acconsento/i).check()
  await page.getByRole('button', { name: /entra/i }).click()
  await expect(page).toHaveURL(/\/lobby/)
  await page.getByRole('button', { name: /viola/ }).click()
  await expect(page).toHaveURL(/\/b\/viola/)
}

async function posizioneAgo(page: import('@playwright/test').Page): Promise<string> {
  return await page.getByTestId('seed-ago').evaluate((el) => (el as HTMLElement).style.left)
}

test('la fune mostra zone e ago; la spinta si propaga a un altro utente', async ({ browser, page }) => {
  await registerAndEnterViola(page, 'a')
  await expect(page.getByTestId('seed-zona-sinistra')).toBeVisible()
  await expect(page.getByTestId('seed-zona-destra')).toBeVisible()
  await expect(page.getByTestId('seed-ago')).toBeVisible()

  const prima = await posizioneAgo(page)
  await page.getByTestId('seed-zona-destra').click()

  // la spinta è persistita: dopo un reload l'ago non è più dov'era
  await expect
    .poll(async () => {
      await page.reload()
      return await posizioneAgo(page)
    }, { timeout: 10_000 })
    .not.toBe(prima)

  // secondo utente, contesto separato: vede l'ago spostato
  const ctx = await browser.newContext()
  const page2 = await ctx.newPage()
  await registerAndEnterViola(page2, 'b')
  expect(await posizioneAgo(page2)).not.toBe(prima)
  await ctx.close()
})
