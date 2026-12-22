import { defineConfig } from 'vitest/config'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: true,
    // I test non dipendono dalla configurazione dell'esperimento: il gate lancia `npm test`
    // con l'ambiente di `ciclo:applica`, che ha letto il `.env` dello sviluppatore.
    env: { CICLO_SEGMENTI_FORK: '', ESPERIMENTO: '', ESPERIMENTI_DIR: '' },
  },
  resolve: {
    alias: {
      '@': rootDir,
    },
  },
})
