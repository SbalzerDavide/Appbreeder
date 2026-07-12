import './globals.css'
import type { ReactNode } from 'react'
import TelemetryProvider from './TelemetryProvider'

export const metadata = { title: 'Esperimento' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="it">
      <body>
        <TelemetryProvider />
        {children}
      </body>
    </html>
  )
}
