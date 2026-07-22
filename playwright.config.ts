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
      TURSO_BRANCH_ROSSO_URL: 'file:./.test-tmp/e2e-branch-rosso.db',
      TURSO_BRANCH_VIOLA_URL: 'file:./.test-tmp/e2e-branch-viola.db',
      INVITE_CODE: 'e2e-invito',
      SESSION_SECRET: 'e2e-session-secret-long-enough-for-tests',
      ADMIN_TOKEN: 'e2e-admin',
      NODE_ENV: 'production',
    },
  },
})
