import { defineConfig } from '@playwright/test'

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3100)

export default defineConfig({
  testDir: './tests/kernel/e2e',
  globalSetup: './tests/kernel/e2e/global-setup.ts',
  timeout: 30000,
  use: { baseURL: `http://localhost:${port}` },
  webServer: {
    command: `npm run build && npm run start -- -p ${port}`,
    url: `http://localhost:${port}/api/health`,
    timeout: 120000,
    reuseExistingServer: false,
    env: {
      TURSO_KERNEL_URL: 'file:./.test-tmp/e2e-kernel.db',
      // Stessi valori impostati in global-setup.ts, dove si pianta il seme di esempio.
      RAMI_DIR: './.test-tmp/rami',
      LINEAGE_DIR: './.test-tmp/lineage',
      // I test e2e non girano mai dentro un esperimento del .env.
      ESPERIMENTO: '',
      INVITE_CODE: 'e2e-invito',
      SESSION_SECRET: 'e2e-session-secret-long-enough-for-tests',
      ADMIN_TOKEN: 'e2e-admin',
      NODE_ENV: 'production',
    },
  },
})
