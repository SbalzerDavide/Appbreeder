import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/kernel/e2e',
  globalSetup: './tests/kernel/e2e/global-setup.ts',
  timeout: 30000,
  use: { baseURL: 'http://localhost:3000' },
  webServer: {
    command: 'npm run build && npm run start',
    url: 'http://localhost:3000/api/health',
    timeout: 120000,
    reuseExistingServer: false,
    env: {
      TURSO_KERNEL_URL: 'file:./.test-tmp/e2e-kernel.db',
      INVITE_CODE: 'e2e-invito',
      ADMIN_TOKEN: 'e2e-admin',
      NODE_ENV: 'production',
    },
  },
})
