import config from '@payload-config'
import { DexieProvider } from 'payload-plugin-dexie-adapter/rsc'
import type { ReactNode } from 'react'

export default function FrontendLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', margin: 0 }}>
        <DexieProvider config={config}>{children}</DexieProvider>
      </body>
    </html>
  )
}
