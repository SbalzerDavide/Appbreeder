import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: { '/b/[id]': ['./rami/**/*'] },
}

export default nextConfig
