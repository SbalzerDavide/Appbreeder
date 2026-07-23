import { test, expect } from '@playwright/test'

test('lineage senza token è negata', async ({ page }) => {
  const res = await page.goto('/admin/lineage')
  expect(res?.status()).toBe(401)
})

test('lineage: ?token= imposta il cookie, redirige senza query e mostra il registro', async ({ page }) => {
  // page.goto segue il redirect: si atterra sullo stesso path con la query rimossa.
  await page.goto('/admin/lineage?token=e2e-admin')
  await expect(page).toHaveURL(/\/admin\/lineage$/)
  await expect(page.getByRole('heading', { name: /registro/i })).toBeVisible()
  await expect(page.getByText('rosso')).toBeVisible()
  await expect(page.getByText('viola')).toBeVisible()
  // due rami di genesi → due generazioni 0 con model 'seed' nel registro
  await expect(page.getByText('seed')).toHaveCount(2)

  // Le richieste successive passano con il solo cookie httpOnly, senza token in URL.
  await page.goto('/admin/lineage')
  await expect(page.getByRole('heading', { name: /registro/i })).toBeVisible()
})

test('lineage con token sbagliato resta negata', async ({ page }) => {
  const res = await page.goto('/admin/lineage?token=sbagliato')
  expect(res?.status()).toBe(401)
})
