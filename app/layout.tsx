import './globals.css'
import type { ReactNode } from 'react'

export const metadata = { title: 'Esperimento' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="it">
      <body>
        <script src="/kernel/cliente.js" defer />
        {children}
      </body>
    </html>
  )
}
