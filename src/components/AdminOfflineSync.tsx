import type { ServerComponentProps } from 'payload'

import { AdminOfflineSyncClient } from './AdminOfflineSyncClient.js'
import { DexieProvider } from './DexieProvider.js'

/**
 * Registered into `config.admin.components.header` only when `adminOffline: true`.
 * Payload passes server components registered this way a `payload` instance directly
 * (no `@payload-config` import needed, unlike a consumer's own app), so this just
 * adapts that into our usual `<DexieProvider config={...}>` + client installer.
 */
export const AdminOfflineSync = (props: ServerComponentProps) => (
  <DexieProvider config={props.payload.config}>
    <AdminOfflineSyncClient />
  </DexieProvider>
)
