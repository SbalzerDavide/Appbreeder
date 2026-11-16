import type { NextConfig } from 'next'

// Il kernel legge da disco file che il tracer non vede (percorsi calcolati a runtime):
// i semi vivi in rami/ e gli screenshot della lineage (anteprime nella lobby e /api/anteprima).
// Le chiavi sono le route normalizzate (senza gruppi tra parentesi), confrontate con picomatch.
const SCREENSHOT_LINEAGE = './lineage/**/screenshot.png'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: {
    '/b/[id]': ['./rami/**/*'],
    '/api/anteprima/[id]': [SCREENSHOT_LINEAGE],
    '/lobby': [SCREENSHOT_LINEAGE],
  },
}

export default nextConfig
